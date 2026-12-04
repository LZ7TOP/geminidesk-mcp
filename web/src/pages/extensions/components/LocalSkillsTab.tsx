import React, { useMemo, useState } from 'react';
import { BookOpen, Eye, FolderCog, RefreshCw, Save } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  DataTable,
  FilterBar,
  FormInput,
  IconActionButton,
  ModalDialog,
  SectionHeader,
  type DataTableColumn,
} from '../../../components/ui';
import { apiFetch } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import type { LocalSkillItem } from '../types';

interface LocalSkillsTabProps {
  skillsDirs: string[];
  skills: LocalSkillItem[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onConfigUpdated: (cfg: SanitizedConfig) => void;
  notify: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export function LocalSkillsTab({
  skillsDirs,
  skills,
  loading,
  onRefresh,
  onConfigUpdated,
  notify,
}: LocalSkillsTabProps) {
  const [keyword, setKeyword] = useState('');
  const [dirsModalOpen, setDirsModalOpen] = useState(false);
  const [dirsText, setDirsText] = useState('');
  const [savingDirs, setSavingDirs] = useState(false);
  const [previewSkill, setPreviewSkill] = useState<LocalSkillItem | null>(null);
  const [previewContent, setPreviewContent] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    if (!kw) return skills;
    return skills.filter(
      (s) =>
        s.name.toLowerCase().includes(kw) ||
        s.description.toLowerCase().includes(kw) ||
        s.sourceRoot.toLowerCase().includes(kw),
    );
  }, [skills, keyword]);

  const openDirsModal = () => {
    setDirsText(skillsDirs.join('\n'));
    setDirsModalOpen(true);
  };

  const handleSaveDirs = async () => {
    const nextDirs = dirsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    setSavingDirs(true);
    try {
      const res = await apiFetch<{ ok: boolean; config?: SanitizedConfig }>('/api/config', {
        method: 'POST',
        body: JSON.stringify({
          extensions: {
            skillsDirs: nextDirs,
          },
          saveToFile: true,
        }),
      });
      if (res.config) onConfigUpdated(res.config);
      notify('已保存本地 Skills 扫描目录', 'ok');
      setDirsModalOpen(false);
      await onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setSavingDirs(false);
    }
  };

  const handlePreview = async (skill: LocalSkillItem) => {
    setPreviewSkill(skill);
    setPreviewContent('');
    setPreviewLoading(true);
    try {
      const res = await apiFetch<{ ok: boolean; content: string }>(
        `/api/extensions/skills/read?name=${encodeURIComponent(skill.name)}&file=SKILL.md`,
      );
      setPreviewContent(res.content || '');
    } catch (err) {
      setPreviewContent(err instanceof Error ? err.message : String(err));
    } finally {
      setPreviewLoading(false);
    }
  };

  const columns: DataTableColumn<LocalSkillItem>[] = [
    {
      key: 'name',
      title: '技能名称',
      minWidth: 180,
      render: (row) => (
        <div className="flex flex-col gap-0.5">
          <span className="font-mono font-semibold text-[var(--text-main)]">{row.name}</span>
          <span className="text-[10.5px] font-mono text-[var(--text-muted)] truncate max-w-[200px]">
            {row.sourceRoot}
          </span>
        </div>
      ),
    },
    {
      key: 'description',
      title: '说明',
      minWidth: 260,
      render: (row) => (
        <div className="text-[11.5px] text-[var(--text-secondary)] line-clamp-2 max-w-[440px]">
          {row.description || '—'}
        </div>
      ),
    },
    {
      key: 'files',
      title: '文件数',
      width: 90,
      align: 'center',
      render: (row) => <Badge tone="neutral">{row.files.length}</Badge>,
    },
    {
      key: 'actions',
      title: '操作',
      fixed: 'right',
      width: 80,
      align: 'right',
      render: (row) => (
        <IconActionButton
          label="预览 SKILL.md 内容"
          tone="blue"
          onClick={() => void handlePreview(row)}
        >
          <Eye className="h-3.5 w-3.5" />
        </IconActionButton>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <FilterBar
        left={
          <FormInput
            kind="search"
            value={keyword}
            onValueChange={setKeyword}
            placeholder="搜索技能名称或描述…"
            wrapperClassName="w-64"
          />
        }
        right={
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<FolderCog className="h-3.5 w-3.5" />}
              onClick={openDirsModal}
            >
              配置扫描目录 ({skillsDirs.length})
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={loading}
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void onRefresh()}
            >
              刷新
            </Button>
          </>
        }
      />

      <Card className="overflow-hidden">
        <SectionHeader
          title="本地 Skills 知识库"
          subtitle="网页端 AI 可直接通过 skills_list 与 skills_read 工具按需检索并读取本机已安装的 SKILL.md 规范"
          icon={<BookOpen className="h-4 w-4" />}
          tone="emerald"
        />
        <DataTable
          columns={columns}
          data={filtered}
          rowKey={(r) => `${r.sourceRoot}:${r.name}`}
          emptyText="未在配置的目录中发现包含 SKILL.md 的本地技能"
        />
      </Card>

      <ModalDialog
        open={dirsModalOpen}
        onClose={() => setDirsModalOpen(false)}
        title="配置本地 Skills 扫描目录"
        subtitle="每行填写一个目录路径，支持 ~ 主目录简写"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDirsModalOpen(false)}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={savingDirs}
              icon={<Save className="h-3.5 w-3.5" />}
              onClick={() => void handleSaveDirs()}
            >
              保存目录
            </Button>
          </>
        }
      >
        <FormInput
          kind="textarea"
          rows={5}
          label="Skills 根目录列表"
          value={dirsText}
          onValueChange={setDirsText}
          placeholder="~/.agents/skills&#10;~/.claude/skills"
          mono
        />
      </ModalDialog>

      <ModalDialog
        open={Boolean(previewSkill)}
        onClose={() => setPreviewSkill(null)}
        title={previewSkill ? `技能详情：${previewSkill.name}` : ''}
        subtitle={previewSkill?.dir}
        widthClass="w-[min(92vw,820px)]"
      >
        {previewLoading ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            正在加载 SKILL.md…
          </div>
        ) : (
          <pre className="whitespace-pre-wrap break-words rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 font-mono text-[11.5px] leading-relaxed text-[var(--text-main)] max-h-[62dvh] overflow-auto">
            {previewContent}
          </pre>
        )}
      </ModalDialog>
    </div>
  );
}
