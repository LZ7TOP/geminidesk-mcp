import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Blocks, BookOpen, Link2, Monitor, Wrench } from 'lucide-react';
import { SegmentedTabs, StatCard } from '../../components/ui';
import { apiFetch } from '../../lib/api';
import { LocalMcpTab } from './components/LocalMcpTab';
import { UpstreamMcpTab } from './components/UpstreamMcpTab';
import { LocalSkillsTab } from './components/LocalSkillsTab';
import type { ExtensionsOverview, ExtensionsPageProps, ExtensionsTab } from './types';

export function ExtensionsPage({ onConfigUpdated, onToolsChanged, notify }: ExtensionsPageProps) {
  const [tab, setTab] = useState<ExtensionsTab>('local');
  const [loading, setLoading] = useState(false);
  const [overview, setOverview] = useState<ExtensionsOverview>({
    enabled: true,
    skillsDirs: ['~/.agents/skills', '~/.claude/skills'],
    localClients: [],
    localServers: [],
    upstreamServers: [],
    skills: [],
  });

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<ExtensionsOverview & { ok: boolean }>('/api/extensions/overview');
      setOverview({
        enabled: data.enabled,
        skillsDirs: data.skillsDirs || [],
        localClients: data.localClients || [],
        localServers: data.localServers || [],
        upstreamServers: data.upstreamServers || [],
        skills: data.skills || [],
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : String(err), 'err');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const stats = useMemo(() => {
    const linkedCount = overview.upstreamServers.filter((s) => s.enabled).length;
    const connectedCount = overview.upstreamServers.filter((s) => s.connected).length;
    const syncedTools = overview.upstreamServers.reduce((acc, s) => acc + s.toolCount, 0);
    return {
      localCount: overview.localServers.length,
      linkedCount,
      connectedCount,
      syncedTools,
      skillsCount: overview.skills.length,
    };
  }, [overview]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="本机发现 MCP"
          value={stats.localCount}
          icon={<Monitor className="h-4 w-4" />}
          tone="blue"
          hint={`已扫描 ${overview.localClients.length} 个客户端`}
        />
        <StatCard
          label="已关联聚合 MCP"
          value={`${stats.connectedCount} / ${stats.linkedCount}`}
          icon={<Link2 className="h-4 w-4" />}
          tone="indigo"
          hint="已连接 / 已启用"
        />
        <StatCard
          label="已聚合扩展工具"
          value={stats.syncedTools}
          icon={<Wrench className="h-4 w-4" />}
          tone="purple"
          hint="网页端可直接调用"
        />
        <StatCard
          label="本地 Skills 技能"
          value={stats.skillsCount}
          icon={<BookOpen className="h-4 w-4" />}
          tone="emerald"
          hint={`共 ${overview.skillsDirs.length} 个扫描目录`}
        />
      </div>

      <SegmentedTabs
        value={tab}
        onChange={setTab}
        items={[
          { value: 'local', label: '电脑本地 MCP', badge: overview.localServers.length },
          { value: 'upstream', label: '聚合网关 MCP', badge: overview.upstreamServers.length },
          { value: 'skills', label: '本地 Skills 中心', badge: overview.skills.length },
        ]}
      />

      {tab === 'local' && (
        <LocalMcpTab
          clients={overview.localClients}
          servers={overview.localServers}
          loading={loading}
          onRefresh={loadOverview}
          onConfigUpdated={onConfigUpdated}
          onToolsChanged={onToolsChanged}
          notify={notify}
        />
      )}

      {tab === 'upstream' && (
        <UpstreamMcpTab
          servers={overview.upstreamServers}
          loading={loading}
          onRefresh={loadOverview}
          onConfigUpdated={onConfigUpdated}
          onToolsChanged={onToolsChanged}
          notify={notify}
        />
      )}

      {tab === 'skills' && (
        <LocalSkillsTab
          skillsDirs={overview.skillsDirs}
          skills={overview.skills}
          loading={loading}
          onRefresh={loadOverview}
          onConfigUpdated={onConfigUpdated}
          notify={notify}
        />
      )}
    </div>
  );
}
