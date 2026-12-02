import type { PrismThemeKey } from './types';

export const PRISM_THEME_STORAGE_KEY = 'geminidesk_prism_theme';
export const PRISM_SIDEBAR_STORAGE_KEY = 'geminidesk_prism_sidebar_collapsed';

export const EFFORT_ORDER = ['Low', 'Medium', 'High', 'XHigh', 'Max', 'Argon', 'Carbon', 'Neon'];

export const PRISM_THEMES: Array<{
  key: PrismThemeKey;
  label: string;
  isDark: boolean;
  swatch: string;
}> = [
  { key: 'obsidian', label: 'Obsidian Dark', isDark: true, swatch: '#0E0E11' },
  { key: 'charcoal', label: 'Warm Charcoal', isDark: true, swatch: '#141413' },
  { key: 'crystal', label: 'Daylight Crystal', isDark: false, swatch: '#E8EEF6' },
  { key: 'alabaster', label: 'Warm Alabaster', isDark: false, swatch: '#EBE6DC' },
];
