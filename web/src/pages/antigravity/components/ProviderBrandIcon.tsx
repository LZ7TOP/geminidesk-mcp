import React, { useId } from 'react';
import antigravityLogoUrl from '../../../assets/antigravity-logo.png';

/** 官方 Antigravity 应用图标（提取自 Antigravity.app 官方资源，经 Vite 打包确保零 404） */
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

/** 官方模型厂商图标（Google Gemini / Anthropic Claude / OpenAI / Antigravity） */
export function ProviderBrandIcon({
  provider,
  modelId,
  className = 'h-4 w-4',
}: {
  provider?: string;
  modelId?: string;
  className?: string;
}) {
  const gradId = useId();
  const hint = `${provider || ''} ${modelId || ''}`.toLowerCase();

  if (hint.includes('anthropic') || hint.includes('claude')) {
    return (
      <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-hidden="true">
        <path
          d="M12 2.2v4.6M12 17.2v4.6M2.2 12h4.6M17.2 12h4.6M5.07 5.07l3.25 3.25M15.68 15.68l3.25 3.25M18.93 5.07l-3.25 3.25M8.32 15.68l-3.25 3.25M8.2 3.15l1.65 4.05M14.15 16.8l1.65 4.05M3.15 15.8l4.05-1.65M16.8 9.85l4.05-1.65"
          stroke="#D97757"
          strokeWidth="2.15"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (
    hint.includes('openai') ||
    hint.includes('gpt') ||
    hint.includes('o3') ||
    hint.includes('o4')
  ) {
    return (
      <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="9.2" stroke="#10A37F" strokeWidth="1.85" />
        <path
          d="M12 6.3L16.94 9.15V14.85L12 17.7L7.06 14.85V9.15L12 6.3Z"
          stroke="#10A37F"
          strokeWidth="1.75"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="12" r="2.1" fill="#10A37F" />
      </svg>
    );
  }

  if (hint.includes('google') || hint.includes('gemini')) {
    return (
      <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={gradId} x1="2" y1="2" x2="22" y2="22" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="52%" stopColor="#9B72CB" />
            <stop offset="100%" stopColor="#D96570" />
          </linearGradient>
        </defs>
        <path
          d="M12 1.8C12.92 7.5 16.5 11.08 22.2 12C16.5 12.92 12.92 16.5 12 22.2C11.08 16.5 7.5 12.92 1.8 12C7.5 11.08 11.08 7.5 12 1.8Z"
          fill={`url(#${gradId})`}
        />
      </svg>
    );
  }

  return <AntigravityLogo className={className} />;
}
