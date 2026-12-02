import React from 'react';

/** 官方 Antigravity 应用图标（提取自 Antigravity.app 官方资源） */
export function AntigravityLogo({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <img
      src="/antigravity-logo.png"
      alt="Antigravity"
      className={`${className} shrink-0 rounded-md object-contain select-none`}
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
  const hint = `${provider || ''} ${modelId || ''}`.toLowerCase();

  if (hint.includes('anthropic') || hint.includes('claude')) {
    return (
      <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-hidden="true">
        <path
          d="M12 2.5v4.2M12 17.3v4.2M2.5 12h4.2M17.3 12h4.2M5.28 5.28l2.97 2.97M15.75 15.75l2.97 2.97M18.72 5.28l-2.97 2.97M8.25 15.75l-2.97 2.97M8.1 3.3l1.55 3.9M14.35 16.8l1.55 3.9M3.3 15.9l3.9-1.55M16.8 9.65l3.9-1.55"
          stroke="#D97757"
          strokeWidth="2.1"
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
        <circle cx="12" cy="12" r="9" stroke="#10A37F" strokeWidth="1.9" />
        <path
          d="M12 6.5L16.76 9.25V14.75L12 17.5L7.24 14.75V9.25L12 6.5Z"
          stroke="#10A37F"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <circle cx="12" cy="12" r="2" fill="#10A37F" />
      </svg>
    );
  }

  if (hint.includes('google') || hint.includes('gemini')) {
    return (
      <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-hidden="true">
        <defs>
          <linearGradient
            id="gemini-official-grad"
            x1="2"
            y1="2"
            x2="22"
            y2="22"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#4285F4" />
            <stop offset="52%" stopColor="#9B72CB" />
            <stop offset="100%" stopColor="#D96570" />
          </linearGradient>
        </defs>
        <path
          d="M12 2C12.85 7.45 16.55 11.15 22 12C16.55 12.85 12.85 16.55 12 22C11.15 16.55 7.45 12.85 2 12C7.45 11.15 11.15 7.45 12 2Z"
          fill="url(#gemini-official-grad)"
        />
      </svg>
    );
  }

  return <AntigravityLogo className={className} />;
}
