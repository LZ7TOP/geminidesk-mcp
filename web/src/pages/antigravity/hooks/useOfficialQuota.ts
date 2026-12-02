import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch, callTool } from '../../../lib/api';
import type { SanitizedConfig } from '../../../types';
import { EFFORT_ORDER } from '../constants';
import type {
  ModelFamilyGroup,
  OfficialQuotaBucketWithGroup,
  OfficialQuotaGroup,
  OfficialSnapshot,
} from '../types';
import { matchQuotaGroupForProvider } from '../utils';

export function useOfficialQuota({
  onDefaultWorkspace,
  onConfigUpdated,
  notify,
}: {
  onDefaultWorkspace: (workspace: string) => void;
  onConfigUpdated?: (cfg: SanitizedConfig) => void;
  notify: (msg: string, type?: 'ok' | 'err' | 'info') => void;
}) {
  const [official, setOfficial] = useState<OfficialSnapshot | null>(null);
  const [refreshingOfficial, setRefreshingOfficial] = useState(false);
  const [switchingModel, setSwitchingModel] = useState(false);
  const [updatingCli, setUpdatingCli] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const loadOfficial = useCallback(
    async (mode: 'cached' | 'background' | 'force') => {
      if (mode === 'force' || mode === 'background') setRefreshingOfficial(true);
      try {
        const query = mode === 'cached' ? '?cached=1' : mode === 'force' ? '?refresh=1' : '';
        const snap = await apiFetch<{ ok: true } & OfficialSnapshot>(
          `/api/antigravity/official${query}`,
        );
        setOfficial(snap);
        if (snap.defaultWorkspace) {
          onDefaultWorkspace(snap.defaultWorkspace);
        }
        if (mode === 'force') {
          notify('已同步官方模型列表与实时额度', 'ok');
        }
      } catch (err) {
        if (mode === 'force') notify((err as Error).message, 'err');
      } finally {
        if (mode === 'force' || mode === 'background') setRefreshingOfficial(false);
      }
    },
    [notify, onDefaultWorkspace],
  );

  const handleSwitchModel = useCallback(
    async (modelId: string) => {
      if (!modelId || modelId === official?.activeModel) return;
      setSwitchingModel(true);
      try {
        await callTool('antigravity_switch_model', { model: modelId, saveToFile: true });
        setOfficial((prev) => {
          if (!prev) return prev;
          const nextMeta =
            prev.models?.models?.find((m) => m.id === modelId) ?? prev.activeModelMeta;
          return { ...prev, activeModel: modelId, activeModelMeta: nextMeta };
        });
        const freshCfg = await apiFetch<{ ok: true; config: SanitizedConfig }>('/api/config').catch(
          () => null,
        );
        if (freshCfg?.config && onConfigUpdated) {
          onConfigUpdated(freshCfg.config);
        }
        notify(`已切换官方模型：${modelId}`, 'ok');
      } catch (err) {
        notify((err as Error).message, 'err');
      } finally {
        setSwitchingModel(false);
      }
    },
    [official?.activeModel, onConfigUpdated, notify],
  );

  const handleUpdateCli = useCallback(async () => {
    setUpdatingCli(true);
    try {
      const res = await callTool<{
        ok: boolean;
        updated: boolean;
        versionBefore: string | null;
        versionAfter: string | null;
      }>('antigravity_update', {});
      notify(
        res.updated
          ? `CLI 已更新：${res.versionBefore} → ${res.versionAfter}`
          : `当前已是最新版本 (${res.versionAfter || res.versionBefore || 'agy'})`,
        'ok',
      );
      void loadOfficial('force');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setUpdatingCli(false);
    }
  }, [loadOfficial, notify]);

  const officialGroups = useMemo<OfficialQuotaGroup[]>(
    () => official?.quota?.groups || [],
    [official],
  );

  const officialBuckets = useMemo<OfficialQuotaBucketWithGroup[]>(() => {
    const list: OfficialQuotaBucketWithGroup[] = [];
    for (const g of officialGroups) {
      for (const b of g.buckets || []) {
        list.push({ ...b, groupName: g.name });
      }
    }
    return list;
  }, [officialGroups]);

  const modelFamilies = useMemo<ModelFamilyGroup[]>(() => {
    const list = official?.models?.models || [];
    const map = new Map<string, ModelFamilyGroup>();
    for (const m of list) {
      const key = m.family || m.label;
      const group = map.get(key) ?? {
        family: key,
        provider: m.provider,
        contextWindow: m.contextWindow,
        variants: [],
      };
      group.variants.push(m);
      map.set(key, group);
    }
    return Array.from(map.values()).map((g) => ({
      ...g,
      variants: [...g.variants].sort(
        (a, b) =>
          (EFFORT_ORDER.indexOf(a.effort) === -1 ? 99 : EFFORT_ORDER.indexOf(a.effort)) -
          (EFFORT_ORDER.indexOf(b.effort) === -1 ? 99 : EFFORT_ORDER.indexOf(b.effort)),
      ),
    }));
  }, [official]);

  const activeModelObj = useMemo(() => {
    const list = official?.models?.models || [];
    return (
      list.find((m) => m.id === official?.activeModel) ??
      official?.activeModelMeta ??
      list[0] ??
      null
    );
  }, [official]);

  const activeFamilyGroup = useMemo(() => {
    if (!activeModelObj) return modelFamilies[0] ?? null;
    return (
      modelFamilies.find((g) => g.variants.some((v) => v.id === activeModelObj.id)) ??
      modelFamilies[0] ??
      null
    );
  }, [modelFamilies, activeModelObj]);

  const activeQuotaGroup = useMemo(
    () => matchQuotaGroupForProvider(officialGroups, activeModelObj?.provider, activeModelObj?.id),
    [officialGroups, activeModelObj],
  );

  return {
    official,
    refreshingOfficial,
    switchingModel,
    updatingCli,
    nowMs,
    officialGroups,
    activeQuotaGroup,
    officialBuckets,
    modelFamilies,
    activeModelObj,
    activeFamilyGroup,
    loadOfficial,
    handleSwitchModel,
    handleUpdateCli,
  };
}
