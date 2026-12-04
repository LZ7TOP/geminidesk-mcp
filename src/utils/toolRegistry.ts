import type { McpServer, ToolCallback } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z, type ZodTypeAny } from 'zod';
import type { AuditCategory, AuditLogger, AuditSource } from './audit.js';
import { runtimeLogger } from './logger.js';
import { formatErrorResult } from './security.js';

export interface ToolParamDescriptor {
  name: string;
  type: string;
  required: boolean;
  description?: string;
  defaultValue?: unknown;
  enumValues?: string[];
}

export interface ToolDescriptor {
  name: string;
  title: string;
  description: string;
  category:
    | 'filesystem'
    | 'terminal'
    | 'services'
    | 'git'
    | 'mysql'
    | 'apps'
    | 'antigravity'
    | 'network'
    | 'clipboard'
    | 'docker'
    | 'browser'
    | 'extensions'
    | 'system';
  auditCategory: AuditCategory;
  params: ToolParamDescriptor[];
}

type RawShape = Record<string, ZodTypeAny>;

interface RegisteredToolEntry {
  descriptor: ToolDescriptor;
  schema: z.ZodObject<RawShape>;
  handler: (args: Record<string, unknown>) => Promise<CallToolResult>;
}

function unwrapZodType(schema: ZodTypeAny): {
  inner: ZodTypeAny;
  required: boolean;
  defaultValue?: unknown;
  description?: string;
} {
  let current: ZodTypeAny = schema;
  let required = true;
  let defaultValue: unknown;
  let description: string | undefined = current.description;

  while (true) {
    if (!description && current.description) {
      description = current.description;
    }
    const def = current._def as {
      typeName?: string;
      innerType?: ZodTypeAny;
      defaultValue?: () => unknown;
    };
    if (def.typeName === 'ZodOptional') {
      required = false;
      current = def.innerType!;
    } else if (def.typeName === 'ZodDefault') {
      required = false;
      defaultValue = def.defaultValue ? def.defaultValue() : undefined;
      current = def.innerType!;
    } else {
      break;
    }
  }

  return { inner: current, required, defaultValue, description };
}

function describeZodShape(shape: RawShape): ToolParamDescriptor[] {
  return Object.entries(shape).map(([name, fieldSchema]) => {
    const { inner, required, defaultValue, description } = unwrapZodType(fieldSchema);
    const def = inner._def as { typeName?: string; values?: string[] };

    let type = 'string';
    let enumValues: string[] | undefined;

    switch (def.typeName) {
      case 'ZodBoolean':
        type = 'boolean';
        break;
      case 'ZodNumber':
        type = 'number';
        break;
      case 'ZodArray':
        type = 'array';
        break;
      case 'ZodRecord':
      case 'ZodObject':
        type = 'object';
        break;
      case 'ZodEnum':
        type = 'enum';
        enumValues = def.values;
        break;
      default:
        type = 'string';
    }

    return {
      name,
      type,
      required,
      description,
      defaultValue,
      enumValues,
    };
  });
}

export type ToolExecutionGuard = (
  source: AuditSource,
  toolName: string,
  auditCategory: AuditCategory,
) => string | null;

export class ToolRegistry {
  private readonly tools = new Map<string, RegisteredToolEntry>();
  private guard: ToolExecutionGuard | null = null;

  constructor(private readonly audit: AuditLogger) {}

  setExecutionGuard(guard: ToolExecutionGuard | null): void {
    this.guard = guard;
  }

  register<Shape extends RawShape>(
    server: McpServer,
    meta: {
      name: string;
      title: string;
      description: string;
      category: ToolDescriptor['category'];
      auditCategory: AuditCategory;
      inputSchema: Shape;
    },
    cb: (args: z.infer<z.ZodObject<Shape>>) => Promise<CallToolResult>,
  ): void {
    const zodObject = z.object(meta.inputSchema);

    const executeAndAudit = async (
      rawArgs: Record<string, unknown>,
      source: AuditSource,
    ): Promise<CallToolResult> => {
      const startedAt = Date.now();
      try {
        if (this.guard) {
          const rejection = this.guard(source, meta.name, meta.auditCategory);
          if (rejection) {
            throw new Error(rejection);
          }
        }
        const parsed = zodObject.parse(rawArgs);
        const result = await cb(parsed);
        const isErr = Boolean(result.isError);
        const errText = isErr ? result.content.find((c) => c.type === 'text')?.text : undefined;

        const durationMs = Date.now() - startedAt;
        this.audit.record({
          source,
          category: meta.auditCategory,
          module: meta.category,
          action: meta.name,
          args: rawArgs,
          success: !isErr,
          durationMs,
          error: errText,
        });
        if (isErr) {
          runtimeLogger.warn(
            meta.category,
            `${source}:${meta.name} [${meta.auditCategory}] 失败 (${durationMs}ms): ${errText ?? 'unknown'}`,
          );
        } else if (source === 'mcp' || meta.auditCategory !== 'read') {
          runtimeLogger.info(
            meta.category,
            `${source}:${meta.name} [${meta.auditCategory}] 完成 (${durationMs}ms)`,
          );
        }
        return result;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const durationMs = Date.now() - startedAt;
        this.audit.record({
          source,
          category: meta.auditCategory,
          module: meta.category,
          action: meta.name,
          args: rawArgs,
          success: false,
          durationMs,
          error: message,
        });
        runtimeLogger.error(
          meta.category,
          `${source}:${meta.name} [${meta.auditCategory}] 异常 (${durationMs}ms): ${message}`,
        );
        return formatErrorResult(error);
      }
    };

    this.tools.set(meta.name, {
      descriptor: {
        name: meta.name,
        title: meta.title,
        description: meta.description,
        category: meta.category,
        auditCategory: meta.auditCategory,
        params: describeZodShape(meta.inputSchema),
      },
      schema: zodObject as unknown as z.ZodObject<RawShape>,
      handler: (args) => executeAndAudit(args, 'ui'),
    });

    server.registerTool(
      meta.name,
      {
        title: meta.title,
        description: meta.description,
        inputSchema: meta.inputSchema,
      },
      ((args: unknown) =>
        executeAndAudit((args ?? {}) as Record<string, unknown>, 'mcp')) as ToolCallback<Shape>,
    );
  }

  listDescriptors(): ToolDescriptor[] {
    return Array.from(this.tools.values()).map((t) => t.descriptor);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  async invokeFromUi(name: string, args: Record<string, unknown>): Promise<CallToolResult> {
    const entry = this.tools.get(name);
    if (!entry) {
      throw new Error(`Unknown tool "${name}".`);
    }
    return entry.handler(args);
  }
}
