import { useCallback, useEffect, useState } from 'react';

export type ThemeMode = 'auto' | 'light' | 'dark';

export function useTheme() {
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('color-scheme');
      return saved === 'light' || saved === 'dark' ? saved : 'auto';
    } catch {
      return 'auto';
    }
  });

  useEffect(() => {
    const meta = document.querySelector('meta[name="color-scheme"]');
    try {
      if (theme === 'auto') {
        document.documentElement.removeAttribute('data-theme');
        meta?.setAttribute('content', 'light dark');
        localStorage.removeItem('color-scheme');
      } else {
        document.documentElement.dataset.theme = theme;
        meta?.setAttribute('content', theme);
        localStorage.setItem('color-scheme', theme);
      }
    } catch {
      // storage restricted: theme still applies for this session
    }
  }, [theme]);

  const cycleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'auto' ? 'dark' : prev === 'dark' ? 'light' : 'auto'));
  }, []);

  return { theme, setTheme, cycleTheme };
}
