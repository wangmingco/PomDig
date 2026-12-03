import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import DependencyDetailDialog from './components/DependencyDetailDialog';
import DependencyGraph from './components/DependencyGraph';
import SettingsDialog from './components/SettingsDialog';
import { fallbackGraph } from './data/demoFallback';
import {
  analyzeGraph,
  collectDependencySubgraph,
  describeDependency,
  formatGav,
  mergeConflictNodes,
  searchDependencyNodes,
} from './utils/layoutUtils';
import {
  GetDependencyTree,
  GetDependencyTreeFromPom,
  GetSettings,
  OpenPomFile,
  SaveSettings,
  SelectMavenRepository,
} from '../wailsjs/go/backend/App';

const DEFAULT_SETTINGS = {
  maven_repository: '',
  recursive: true,
  max_depth: 8,
  resolved_repository: '',
  repository_exists: false,
  settings_file: '',
};

const CONFLICT_MODE_KEY = 'pomdig.conflictMode';

// 默认展开全部冲突版本；用户切到合并模式后持久化到 localStorage。
function readConflictMode() {
  try {
    return window.localStorage?.getItem(CONFLICT_MODE_KEY) === 'merged' ? 'merged' : 'all';
  } catch {
    return 'all';
  }
}

function saveConflictMode(mode) {
  try {
    window.localStorage?.setItem(CONFLICT_MODE_KEY, mode);
  } catch {
    // 浏览器禁用存储时开关仍可在当前会话内使用。
  }
}

const SCOPE_ORDER = ['compile', 'runtime', 'provided', 'test', 'system'];
const SCOPE_LABELS = {
  compile: 'COMPILE',
  runtime: 'RUNTIME',
  provided: 'PROVIDED',
  test: 'TEST',
  system: 'SYSTEM',
};

function hasWailsBindings() {
  return typeof window !== 'undefined' && Boolean(window?.go?.backend?.App);
}

function errorText(error) {
  return error?.message || String(error || '未知错误');
}

function basename(path = '') {
  const parts = String(path).split(/[\\/]/);
  return parts[parts.length - 1] || String(path);
}

function normalizeGraph(payload) {
  if (Array.isArray(payload)) {
    const root = payload.find((node) => !(node.parent_id ?? node.parentId));
    return {
      nodes: payload,
      project: {
        group_id: root?.group_id ?? root?.groupId ?? '',
        artifact_id: root?.artifact_id ?? root?.artifactId ?? '',
        version: root?.version ?? '',
        name: root?.artifact_id ?? root?.artifactId ?? '',
        packaging: 'jar',
      },
      source: '内置示例 · Spring Boot 电商应用',
      sourceType: 'demo',
      warnings: [],
    };
  }

  if (!payload || !Array.isArray(payload.nodes)) return null;

  return {
    nodes: payload.nodes,
    project: payload.project ?? {},
    source: payload.source ?? '',
    sourceType: payload.source_type ?? payload.sourceType ?? 'pom',
    warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
  };
}

function normalizeSettings(payload) {
  return {
    ...DEFAULT_SETTINGS,
    ...(payload ?? {}),
    recursive: Boolean(payload?.recursive ?? DEFAULT_SETTINGS.recursive),
    max_depth: Number(payload?.max_depth) || DEFAULT_SETTINGS.max_depth,
  };
}

function IconSearch() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="7.8" cy="7.8" r="4.8" fill="none" stroke="currentColor" strokeWidth="1.35" />
      <path d="m11.4 11.4 3.6 3.6" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
    </svg>
  );
}

function IconRefresh() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <path d="M14.5 7.2A6 6 0 1 0 15 11" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M15 3.6v4.2h-4.2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconLayout() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <rect x="2.2" y="2.2" width="5.2" height="4.4" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <rect x="10.6" y="2.2" width="5.2" height="4.4" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <rect x="6.4" y="11.4" width="5.2" height="4.4" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M7.4 6.6v2.3h3.2V6.6M9 8.9v2.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconSettings() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path
        d="M9 2.2v1.4M9 14.4v1.4M2.2 9h1.4M14.4 9h1.4M4.2 4.2l1 1M12.8 12.8l1 1M13.8 4.2l-1 1M5.2 12.8l-1 1"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      <circle cx="9" cy="9" r="5.3" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function IconFolder() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <path d="M2.2 5.2c0-.8.6-1.4 1.4-1.4h3l1.5 1.6h5.3c.8 0 1.4.6 1.4 1.4v6c0 .8-.6 1.4-1.4 1.4H3.6c-.8 0-1.4-.6-1.4-1.4V5.2Z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M2.4 7.2h13.2" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="10" cy="10" r="7.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="m6.8 10.2 2.1 2.1 4.4-4.7" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function IconClose() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

function IconPanel() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <rect x="2.2" y="2.6" width="13.6" height="12.8" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M6.6 2.8v12.4" stroke="currentColor" strokeWidth="1.3" />
      <path d="M4.1 6.2h.1M4.1 9h.1M4.1 11.8h.1" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

// 冲突显示模式图标：多版本展开 / 合并为单个节点。
function IconConflictMode() {
  return (
    <svg viewBox="0 0 18 18" aria-hidden="true">
      <rect x="2.2" y="3.3" width="5.4" height="4.4" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <rect x="2.2" y="10.3" width="5.4" height="4.4" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M7.6 5.5h3.1M7.6 12.5h3.1M10.7 5.5v7" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      <rect x="10.7" y="7.6" width="5.1" height="4.8" rx="1" fill="none" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

export default function App() {
  const [graph, setGraph] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [focusRequest, setFocusRequest] = useState(null);
  const [hoveredNode, setHoveredNode] = useState(null);
  const [selectedDependencyId, setSelectedDependencyId] = useState(null);
  const [pinnedNodeId, setPinnedNodeId] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [fitVersion, setFitVersion] = useState(0);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [conflictMode, setConflictMode] = useState(readConflictMode);
  const searchInputRef = useRef(null);
  const clickTimerRef = useRef(null);

  const wailsReady = hasWailsBindings();
  // 原始图始终保留全部版本；开关只决定画布上是否把冲突版本合并为一个节点。
  const nodes = useMemo(
    () => mergeConflictNodes(graph?.nodes, conflictMode),
    [graph, conflictMode],
  );
  const search = useMemo(() => searchDependencyNodes(nodes, searchQuery), [nodes, searchQuery]);
  const pinned = useMemo(
    () => (pinnedNodeId ? collectDependencySubgraph(nodes, pinnedNodeId) : null),
    [nodes, pinnedNodeId],
  );
  // 固定高亮优先于搜索：展示完整依赖图，只淡化与固定节点无关的部分。
  const pinnedIds = pinned && pinned.ids.size > 0 ? pinned.ids : null;
  const pinnedNode = pinned?.node ?? null;
  const visibleNodes = pinnedIds ? nodes : search.active ? search.nodes : nodes;
  const stats = useMemo(() => analyzeGraph(visibleNodes), [visibleNodes]);
  const selectedDependency = useMemo(() => {
    if (!selectedDependencyId) return null;
    // 合并节点用 detailId 映射回原始节点，详情弹框仍展示完整图中的全部版本。
    const visible = nodes.find((node) => node.id === selectedDependencyId);
    const detailId = visible?.detailId || selectedDependencyId;
    const detail = describeDependency(graph?.nodes, detailId);
    if (!detail || !visible?.isMerged) return detail;
    const mergedNode = {
      ...detail.node,
      version: visible.version,
      isMerged: true,
      mergedVersions: visible.mergedVersions,
    };
    return { ...detail, node: mergedNode, gav: formatGav(mergedNode) };
  }, [graph, nodes, selectedDependencyId]);

  const scopeEntries = useMemo(() => {
    const entries = Object.entries(stats.scopes);
    return entries.sort(([a], [b]) => {
      const indexA = SCOPE_ORDER.indexOf(a);
      const indexB = SCOPE_ORDER.indexOf(b);
      return (indexA === -1 ? 99 : indexA) - (indexB === -1 ? 99 : indexB);
    });
  }, [stats.scopes]);

  const maxScopeCount = useMemo(
    () => Math.max(1, ...scopeEntries.map(([, count]) => count)),
    [scopeEntries],
  );

  const project = graph?.project ?? {};
  const projectGroup = project.group_id ?? project.groupId ?? '';
  const projectArtifact = project.artifact_id ?? project.artifactId ?? '';
  const projectVersion = project.version ?? '';
  const projectGav = [projectGroup, projectArtifact, projectVersion].filter(Boolean).join(':') || '—';
  const isPom = graph?.sourceType === 'pom';
  const sourceLabel = isPom ? basename(graph?.source) : 'Spring Boot 电商应用';

  const applyGraph = useCallback((next) => {
    window.clearTimeout(clickTimerRef.current);
    setGraph(next);
    setLayoutVersion((version) => version + 1);
    setFocusRequest(null);
    setHoveredNode(null);
    setSelectedDependencyId(null);
    setPinnedNodeId(null);
    setSearchQuery('');
  }, []);

  const loadDemo = useCallback(async () => {
    setLoading(true);
    setError('');
    setNotice('');

    try {
      if (!hasWailsBindings()) {
        throw new Error('__browser_preview__');
      }
      const payload = await GetDependencyTree();
      const next = normalizeGraph(payload);
      if (!next) throw new Error('后端返回的依赖数据格式不正确');
      applyGraph(next);
    } catch (err) {
      if (err?.message === '__browser_preview__' || !hasWailsBindings()) {
        // 纯浏览器预览：Wails 的 window.go 不存在，用本地数据渲染同一套 UI。
        applyGraph(fallbackGraph);
        setNotice('浏览器预览模式：正在使用本地示例数据；在 Wails 窗口中运行会调用 Go 后端。');
      } else {
        setError(`加载示例依赖失败：${errorText(err)}`);
      }
    } finally {
      setLoading(false);
    }
  }, [applyGraph]);

  const openPom = useCallback(async () => {
    if (!hasWailsBindings()) {
      setError('文件选择需要 Wails 环境。请使用 `wails dev` 或构建后的 PomDig.exe 运行。');
      return;
    }

    setLoading(true);
    setError('');
    setNotice('');

    try {
      const payload = await OpenPomFile();
      if (!payload) return; // 用户取消选择，保持当前画布

      const next = normalizeGraph(payload);
      if (!next) throw new Error('后端返回的依赖数据格式不正确');
      applyGraph(next);
    } catch (err) {
      setError(`解析 pom.xml 失败：${errorText(err)}`);
    } finally {
      setLoading(false);
    }
  }, [applyGraph]);

  const relayout = useCallback(() => {
    if (!graph) return;
    setFocusRequest(null);
    setHoveredNode(null);
    setLayoutVersion((version) => version + 1);
    setNotice('已重新执行 dagre 从左到右布局。');
  }, [graph]);

  const focusConflict = useCallback((group) => {
    const target = group?.nodes?.[0];
    if (!target) return;
    setFocusRequest((previous) => ({
      id: target.id,
      nonce: (previous?.nonce ?? 0) + 1,
    }));
  }, []);

  // 单击延迟一小段时间再弹框，避免弹框遮住画布导致后续双击无法触发。
  const openDependencyDetail = useCallback((_, node) => {
    if (!node?.id) return;
    window.clearTimeout(clickTimerRef.current);
    clickTimerRef.current = window.setTimeout(() => {
      setSelectedDependencyId(node.id);
    }, 240);
  }, []);

  const closeDependencyDetail = useCallback(() => {
    setSelectedDependencyId(null);
  }, []);

  // 双击固定/取消固定：固定该节点到根的祖先链及其全部后代构成的完整关系图谱。
  const pinDependency = useCallback((_, node) => {
    if (!node?.id) return;
    window.clearTimeout(clickTimerRef.current);
    setPinnedNodeId((previous) => (previous === node.id ? null : node.id));
    setSearchQuery('');
    setHoveredNode(null);
  }, []);

  const clearPinned = useCallback(() => setPinnedNodeId(null), []);

  // 切换模式会改变节点 ID，清掉依赖旧 ID 的固定/详情/定位状态。
  const toggleConflictMode = useCallback(() => {
    setConflictMode((previous) => {
      const next = previous === 'merged' ? 'all' : 'merged';
      saveConflictMode(next);
      return next;
    });
    setPinnedNodeId(null);
    setSelectedDependencyId(null);
    setFocusRequest(null);
    setHoveredNode(null);
    window.clearTimeout(clickTimerRef.current);
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarCollapsed((previous) => !previous);
    setFitVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    void loadDemo();
  }, [loadDemo]);

  useEffect(() => () => window.clearTimeout(clickTimerRef.current), []);

  // 读取持久化设置；浏览器预览没有 Wails 绑定，保留默认值。
  useEffect(() => {
    if (!hasWailsBindings()) return undefined;
    let cancelled = false;
    GetSettings()
      .then((payload) => {
        if (!cancelled) setSettings(normalizeSettings(payload));
      })
      .catch(() => {
        // 设置读取失败不阻断示例/依赖图加载，用户仍可再次保存覆盖。
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const pickRepository = useCallback(async () => {
    if (!hasWailsBindings()) return '';
    try {
      return await SelectMavenRepository();
    } catch (err) {
      setError(`选择本地仓库失败：${errorText(err)}`);
      return '';
    }
  }, []);

  const handleSaveSettings = useCallback(async (next) => {
    if (!hasWailsBindings()) {
      setError('保存设置需要 Wails 环境，请使用 `wails dev` 或构建后的 PomDig.exe 运行。');
      return;
    }

    setSettingsSaving(true);
    setError('');
    try {
      const saved = normalizeSettings(await SaveSettings({
        maven_repository: next.maven_repository ?? '',
        recursive: Boolean(next.recursive),
        max_depth: Number(next.max_depth) || DEFAULT_SETTINGS.max_depth,
      }));
      setSettings(saved);
      setSettingsOpen(false);

      if (graph?.sourceType === 'pom' && graph.source) {
        setLoading(true);
        setNotice('设置已保存，正在按新配置重新解析当前 pom.xml…');
        try {
          const payload = await GetDependencyTreeFromPom(graph.source);
          const analyzed = normalizeGraph(payload);
          if (!analyzed) throw new Error('后端返回的依赖数据格式不正确');
          applyGraph(analyzed);
          setNotice('设置已保存，已按新配置重新解析当前 pom.xml。');
        } catch (err) {
          setError(`重新解析当前 pom.xml 失败：${errorText(err)}`);
        } finally {
          setLoading(false);
        }
      } else {
        setNotice('设置已保存，下次打开 pom.xml 时生效。');
      }
    } catch (err) {
      setError(`保存设置失败：${errorText(err)}`);
    } finally {
      setSettingsSaving(false);
    }
  }, [applyGraph, graph]);

  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 5200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // Ctrl/Cmd + F 聚焦搜索框，Esc 清空搜索。
  useEffect(() => {
    const onKeyDown = (event) => {
      if (settingsOpen || selectedDependencyId) return;

      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }
      if (event.key === 'Escape') {
        if (pinnedNodeId) {
          setPinnedNodeId(null);
          return;
        }
        if (searchQuery) {
          setSearchQuery('');
          searchInputRef.current?.blur();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [searchQuery, settingsOpen, selectedDependencyId, pinnedNodeId]);

  // Ctrl/Cmd + O 打开 pom.xml。
  useEffect(() => {
    const onKeyDown = (event) => {
      if (settingsOpen || selectedDependencyId) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'o') {
        event.preventDefault();
        void openPom();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openPom, settingsOpen, selectedDependencyId]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-block">
          <div className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 40 40">
              <path d="M20 8v8M20 16l-9 8M20 16l9 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              <rect x="15.4" y="3.4" width="9.2" height="9.2" rx="2" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <rect x="4.8" y="26" width="8.2" height="8.2" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <rect x="27" y="26" width="8.2" height="8.2" rx="1.8" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="20" cy="16" r="1.8" fill="currentColor" />
            </svg>
          </div>
          <div className="brand-text">
            <span className="brand-name">POM<span>DIG</span></span>
            <span className="brand-sub">MAVEN DEPENDENCY EXCAVATOR</span>
          </div>
        </div>

        <div className="topbar-readout">
          <span className="readout-label">SOURCE</span>
          <span className={`source-badge ${isPom ? 'is-pom' : ''}`}>{isPom ? 'POM' : 'DEMO'}</span>
          <span className="readout-path" title={graph?.source ?? ''}>{sourceLabel}</span>
          <span className="readout-gav" title={projectGav}>{projectGav}</span>
        </div>

        <div className="topbar-actions">
          <div
            className={`topbar-search ${search.active ? 'is-active' : ''}`}
            role="search"
          >
            <IconSearch />
            <input
              ref={searchInputRef}
              className="search-input"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="搜索 GAV / 模块名…"
              aria-label="搜索依赖数据"
              autoComplete="off"
              spellCheck="false"
            />
            {search.active && (
              <span
                className="search-hit-count"
                title={`${search.matchCount} 个命中 / 共 ${search.totalCount} 个节点`}
              >
                {search.matchCount}/{search.totalCount}
              </span>
            )}
            {searchQuery && (
              <button
                type="button"
                className="search-clear"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="清除搜索"
                title="清除搜索（Esc）"
              >
                <IconClose />
              </button>
            )}
          </div>
          <button
            type="button"
            className={`btn btn-ghost btn-conflict-mode ${conflictMode === 'merged' ? 'is-merged' : ''}`}
            onClick={toggleConflictMode}
            aria-pressed={conflictMode === 'merged'}
            aria-label="切换冲突版本显示方式"
            title={
              conflictMode === 'all'
                ? '当前显示全部冲突版本，点击合并为单个节点'
                : '当前合并显示冲突，点击展开全部版本'
            }
          >
            <IconConflictMode />
            <span>{conflictMode === 'all' ? '冲突 · 全部' : '冲突 · 合并'}</span>
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => void loadDemo()} disabled={loading} title="加载内置示例数据">
            <IconRefresh />
            <span>示例数据</span>
          </button>
          <button type="button" className="btn btn-ghost" onClick={relayout} disabled={!graph || loading} title="重新执行 dagre 布局">
            <IconLayout />
            <span>重新布局</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void openPom()} disabled={loading} title="打开 pom.xml（Ctrl+O）">
            <IconFolder />
            <span>打开 pom.xml</span>
          </button>
          <button
            type="button"
            className="btn btn-icon"
            onClick={() => setSettingsOpen(true)}
            disabled={loading}
            title="Maven 本地仓库与递归分析设置"
            aria-label="依赖分析设置"
          >
            <IconSettings />
          </button>
        </div>
      </header>

      <main className={`workspace ${sidebarCollapsed ? 'is-sidebar-collapsed' : ''}`}>
        <aside className={`sidebar ${sidebarCollapsed ? 'is-collapsed' : ''}`}>
          {sidebarCollapsed ? (
            <button
              type="button"
              className="sidebar-rail"
              onClick={toggleSidebar}
              title="展开分析面板"
              aria-label="展开分析面板"
            >
              <IconPanel />
              <span>ANALYSIS</span>
            </button>
          ) : (
            <>
              <div className="sidebar-head">
                <span className="eyebrow">ANALYSIS PANEL</span>
                <button
                  type="button"
                  className="sidebar-collapse"
                  onClick={toggleSidebar}
                  title="折叠分析面板"
                  aria-label="折叠分析面板"
                >
                  <IconPanel />
                </button>
              </div>
              <section className="side-block source-block">
            <div className="block-head">
              <span className="eyebrow">PROJECT</span>
              <span className={`source-chip ${isPom ? 'is-pom' : ''}`}>{isPom ? 'POM.XML' : 'DEMO'}</span>
            </div>
            <h1 className="project-name">{projectArtifact || '未加载项目'}</h1>
            <div className="project-coord" title={projectGav}>{projectGav}</div>
            <div className="source-path" title={graph?.source ?? ''}>{graph?.source || '—'}</div>
          </section>

          <section className="metric-grid" aria-label="依赖统计">
            <div className="metric">
              <span className="metric-value">{stats.total}</span>
              <span className="metric-label">ARTIFACTS</span>
            </div>
            <div className="metric">
              <span className="metric-value">{stats.depth}</span>
              <span className="metric-label">LEVELS</span>
            </div>
            <div className={`metric ${stats.conflicts > 0 ? 'is-danger' : ''}`}>
              <span className="metric-value">{stats.conflicts}</span>
              <span className="metric-label">CONFLICTS</span>
            </div>
          </section>

          <section className="side-block">
            <div className="block-head">
              <span className="eyebrow">SCOPE MATRIX</span>
              <span className="block-count">{scopeEntries.length}</span>
            </div>
            <div className="scope-list">
              {scopeEntries.length === 0 && <div className="scope-empty">等待依赖数据…</div>}
              {scopeEntries.map(([scope, count]) => (
                <div className="scope-row" key={scope}>
                  <span className={`scope-dot scope-${scope}`} />
                  <span className="scope-name">{SCOPE_LABELS[scope] ?? scope.toUpperCase()}</span>
                  <span className="scope-bar">
                    <span
                      className={`scope-bar-fill scope-${scope}`}
                      style={{ width: `${Math.max(8, (count / maxScopeCount) * 100)}%` }}
                    />
                  </span>
                  <span className="scope-count">{count}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="side-block conflict-block">
            <div className="block-head">
              <span className="eyebrow">CONFLICT RADAR</span>
              <span className={`block-count ${stats.conflicts > 0 ? 'is-danger' : ''}`}>{stats.conflicts}</span>
            </div>

            {stats.conflictGroups.length === 0 ? (
              <div className="conflict-empty">
                <IconCheck />
                <div>
                  <strong>未发现版本冲突</strong>
                  <span>同一 G:A 的版本保持一致</span>
                </div>
              </div>
            ) : (
              <div className="conflict-list">
                {stats.conflictGroups.map((group) => (
                  <button
                    type="button"
                    className="conflict-item"
                    key={group.key}
                    onClick={() => focusConflict(group)}
                    title={`${group.key}\n${group.nodes.map((node) => node.version).join(' / ')}`}
                  >
                    <span className="conflict-group">{group.groupId}</span>
                    <span className="conflict-artifact">{group.artifactId}</span>
                    <span className="conflict-versions">
                      {group.nodes.map((node) => node.version).join(' / ')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {graph?.warnings?.length > 0 && (
            <section className="side-block warning-block">
              <div className="block-head">
                <span className="eyebrow">PARSER NOTES</span>
                <span className="block-count">{graph.warnings.length}</span>
              </div>
              <ul className="warning-list">
                {graph.warnings.slice(0, 4).map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
              {graph.warnings.length > 4 && (
                <div className="warning-more">还有 {graph.warnings.length - 4} 条提示未显示</div>
              )}
            </section>
          )}

              <div className="sidebar-foot">
                <span><kbd>CLICK</kbd> 查看依赖详情与冲突</span>
                <span><kbd>DOUBLE</kbd> 固定完整依赖图谱</span>
                <span><kbd>HOVER</kbd> 追踪直接依赖路径</span>
                <span><kbd>MODE</kbd> 冲突版本 全部 / 合并</span>
                <span><kbd>DRAG</kbd> 调整节点 · <kbd>SCROLL</kbd> 缩放</span>
                <span><kbd>CTRL</kbd>+<kbd>O</kbd> 打开 pom.xml</span>
              </div>
            </>
          )}
        </aside>

        <section className="canvas-panel">
          <div className="canvas-head">
            <span className="canvas-kicker">DEPENDENCY TOPOLOGY</span>
            <span className="canvas-meta">
LEFT-TO-RIGHT · {stats.total} NODES · {stats.depth} LEVELS
{conflictMode === 'merged' ? ' · CONFLICTS MERGED' : ' · CONFLICTS ALL'}
{isPom && settings.recursive ? ' · RECURSIVE' : ''}
{search.active && !pinnedIds ? ` · SEARCH ${search.matchCount}/${search.totalCount}` : ''}
{pinnedIds ? ' · PINNED' : ''}
            </span>
            {pinnedNode && (
              <button
                type="button"
                className="canvas-pin-badge"
                onClick={clearPinned}
                title="点击解除固定高亮（Esc）"
              >
                <span className="pin-dot" aria-hidden="true" />
                PINNED · {pinnedNode.artifactId || pinnedNode.groupId}
                <span className="pin-clear" aria-hidden="true">×</span>
              </button>
            )}
          </div>

          <div className="graph-wrap">
            <DependencyGraph
              dependencies={visibleNodes}
              layoutVersion={layoutVersion}
              focusRequest={focusRequest}
              highlightedIds={search.active && !pinnedIds ? search.matchedIds : null}
              pinnedIds={pinnedIds}
              pinnedNodeId={pinnedNodeId}
              fitVersion={fitVersion}
              onHoveredNodeChange={setHoveredNode}
              onNodeClick={openDependencyDetail}
              onNodeDoubleClick={pinDependency}
            />
          </div>

          {loading && (
            <div className="loading-layer" role="status" aria-live="polite">
              <div className="loader-box">
                <div className="loader-diamond" />
                <span className="loader-text">PARSING DEPENDENCY GRAPH</span>
                <span className="loader-sub">正在扫描 Maven 坐标与版本冲突…</span>
              </div>
            </div>
          )}

          {!loading && graph && stats.total === 0 && (
            <div className="empty-layer">
              <span className="empty-mark">0</span>
              <strong>{search.active ? '没有匹配的依赖节点' : '没有可绘制的依赖节点'}</strong>
              <span>
                {search.active
                  ? `未找到包含“${searchQuery.trim()}”的坐标或模块名，试试 artifactId、groupId 或 scope。`
                  : '请确认 pom.xml 中存在 <dependencies>，或加载内置示例。'}
              </span>
            </div>
          )}

          {error && (
            <div className="toast toast-error" role="alert">
              <span className="toast-tag">ERROR</span>
              <span className="toast-text">{error}</span>
              <button type="button" className="toast-close" onClick={() => setError('')} aria-label="关闭错误提示">
                <IconClose />
              </button>
            </div>
          )}

          {!error && notice && (
            <div className="toast toast-info" role="status">
              <span className="toast-tag">INFO</span>
              <span className="toast-text">{notice}</span>
              <button type="button" className="toast-close" onClick={() => setNotice('')} aria-label="关闭提示">
                <IconClose />
              </button>
            </div>
          )}
        </section>
      </main>

      <footer className="statusbar">
        <span className={`status-light ${error ? 'is-error' : loading ? 'is-busy' : 'is-ok'}`} />
        <span className="status-word">{error ? 'ERROR' : loading ? 'SCANNING' : 'READY'}</span>
        <span className="status-divider">/</span>
        <span>{isPom ? 'POM.XML' : 'DEMO GRAPH'}</span>
        <span className="status-divider">/</span>
        <span>{stats.total} NODES</span>
        <span className="status-divider">/</span>
        <span className={stats.conflicts > 0 ? 'status-conflict' : ''}>{stats.conflicts} CONFLICTS</span>
        {pinnedNode && (
          <>
            <span className="status-divider">/</span>
            <span className="status-pinned" title="双击同一节点或按 Esc 解除固定">
              PINNED {pinnedNode.artifactId || pinnedNode.groupId}
            </span>
          </>
        )}
        {hoveredNode && (
          <>
            <span className="status-divider">/</span>
            <span className="status-hover" title={formatGav(hoveredNode)}>TRACE {formatGav(hoveredNode)}</span>
          </>
        )}
        <span className="status-spacer" />
        <span className="status-tech">{wailsReady ? 'WAILS IPC' : 'WEB PREVIEW'} · DAGRE LR · REACT FLOW 12</span>
      </footer>

      <DependencyDetailDialog
        open={Boolean(selectedDependency)}
        detail={selectedDependency}
        onClose={closeDependencyDetail}
      />

      <SettingsDialog
        open={settingsOpen}
        settings={settings}
        saving={settingsSaving}
        browserPreview={!wailsReady}
        onClose={() => setSettingsOpen(false)}
        onSave={handleSaveSettings}
        onPickRepository={pickRepository}
      />
    </div>
  );
}
