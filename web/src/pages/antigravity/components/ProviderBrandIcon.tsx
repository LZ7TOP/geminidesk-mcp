import React from 'react';
import antigravityLogoUrl from '../../../assets/antigravity-logo.png';
import geminiLogoUrl from '../../../assets/brands/google-gemini.svg';
import googleLogoUrl from '../../../assets/brands/google-color.svg';
import orchestratorLogoUrl from '../../../assets/brands/google-orchestrator.svg';
import claudeLogoUrl from '../../../assets/brands/anthropic-claude.svg';
import openaiLogoUrl from '../../../assets/brands/openai.svg';

/** 官方 Antigravity 应用图标（提取自官方应用资源，经 Vite 打包确保零 404） */
export function AntigravityLogo({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <img
      src={antigravityLogoUrl}
      alt="Antigravity"
      className={`${className} shrink-0 rounded-[5px] object-contain select-none`}
      draggable={false}
    />
  );
}

/** 官方模型厂商 Logo（Google Gemini / Orchestrator / Anthropic Claude / OpenAI / Antigravity） */
export function ProviderBrandIcon({
  provider,
  modelId,
  className = 'h-4 w-4',
}: {
  provider?: string;
  modelId?: string;
  className?: string;
}) {
  const hint = `${provider || ''} ${modelId || ''}`.toLowerCase();

  let src = antigravityLogoUrl;
  let alt = 'Antigravity';

  if (hint.includes('anthropic') || hint.includes('claude')) {
    src = claudeLogoUrl;
    alt = 'Anthropic Claude';
  } else if (
    hint.includes('openai') ||
    hint.includes('gpt') ||
    hint.includes('codex') ||
    hint.includes('o3') ||
    hint.includes('o4')
  ) {
    src = openaiLogoUrl;
    alt = 'OpenAI';
  } else if (hint.includes('orchestrator')) {
    src = orchestratorLogoUrl;
    alt = 'Google DeepMind Orchestrator';
  } else if (hint.includes('gemini')) {
    src = geminiLogoUrl;
    alt = 'Google Gemini';
  } else if (hint.includes('google')) {
    src = googleLogoUrl;
    alt = 'Google';
  }

  return (
    <img
      src={src}
      alt={alt}
      className={`${className} shrink-0 object-contain select-none ${src === antigravityLogoUrl ? 'rounded-[5px]' : ''} ${src === openaiLogoUrl ? 'prism-brand-openai' : ''}`}
      draggable={false}
    />
  );
}

/** 额度池分类图标（Gemini 模型池 / Claude & GPT 第三方模型池） */
export function QuotaGroupBrandIcon({
  groupName,
  className = 'h-3.5 w-3.5',
}: {
  groupName?: string;
  className?: string;
}) {
  const hint = (groupName || '').toLowerCase();
  if (hint.includes('claude') || hint.includes('gpt') || hint.includes('openai')) {
    return (
      <span className="inline-flex items-center -space-x-1 shrink-0">
        <img
          src={claudeLogoUrl}
          alt="Claude"
          className={`${className} object-contain select-none`}
          draggable={false}
        />
        <img
          src={openaiLogoUrl}
          alt="OpenAI"
          className={`${className} prism-brand-openai object-contain select-none`}
          draggable={false}
        />
      </span>
    );
  }
  return <ProviderBrandIcon provider="Google" modelId="gemini" className={className} />;
}
