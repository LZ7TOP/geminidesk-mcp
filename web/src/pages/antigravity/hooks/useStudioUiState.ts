import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PRISM_SIDEBAR_STORAGE_KEY, PRISM_THEMES, PRISM_THEME_STORAGE_KEY } from '../constants';
import type { PrismThemeKey } from '../types';
import { getInitialPrismTheme } from '../utils';

export function useStudioUiState() {
  const [prismTheme, setPrismTheme] = useState<PrismThemeKey>(getInitialPrismTheme);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [leftTab, setLeftTab] = useState<'conversations' | 'history'>('conversations');
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(PRISM_SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [vialPopoverOpen, setVialPopoverOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);

  const modelPickerRef = useRef<HTMLDivElement | null>(null);
  const vialRef = useRef<HTMLDivElement | null>(null);
  const statsRef = useRef<HTMLDivElement | null>(null);
  const themeRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (modelPickerOpen && modelPickerRef.current && !modelPickerRef.current.contains(target))
        setModelPickerOpen(false);
      if (vialPopoverOpen && vialRef.current && !vialRef.current.contains(target))
        setVialPopoverOpen(false);
      if (statsOpen && statsRef.current && !statsRef.current.contains(target)) setStatsOpen(false);
      if (themeMenuOpen && themeRef.current && !themeRef.current.contains(target))
        setThemeMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModelPickerOpen(false);
        setVialPopoverOpen(false);
        setStatsOpen(false);
        setThemeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [modelPickerOpen, vialPopoverOpen, statsOpen, themeMenuOpen]);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(PRISM_SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const selectPrismTheme = useCallback((key: PrismThemeKey) => {
    setPrismTheme(key);
    setThemeMenuOpen(false);
    try {
      localStorage.setItem(PRISM_THEME_STORAGE_KEY, key);
    } catch {
      // ignore
    }
  }, []);

  const copyTurnResponse = useCallback((id: string, response: string) => {
    navigator.clipboard
      .writeText(response || '')
      .then(() => {
        setCopiedTurnId(id);
        setTimeout(() => setCopiedTurnId(null), 1600);
      })
      .catch(() => {});
  }, []);

  const isPrismDark = useMemo(
    () => PRISM_THEMES.find((t) => t.key === prismTheme)?.isDark ?? true,
    [prismTheme],
  );

  return {
    prismTheme,
    isPrismDark,
    themeMenuOpen,
    setThemeMenuOpen,
    leftTab,
    setLeftTab,
    copiedTurnId,
    copyTurnResponse,
    sidebarCollapsed,
    toggleSidebar,
    selectPrismTheme,
    modelPickerOpen,
    setModelPickerOpen,
    vialPopoverOpen,
    setVialPopoverOpen,
    statsOpen,
    setStatsOpen,
    folderPickerOpen,
    setFolderPickerOpen,
    modelPickerRef,
    vialRef,
    statsRef,
    themeRef,
  };
}
