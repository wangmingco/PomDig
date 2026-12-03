import dagre from 'dagre';

// dagre 使用逻辑尺寸计算布局；MavenNode 的 CSS 宽度/高度需与此保持一致。
export const NODE_WIDTH = 280;
export const NODE_HEIGHT = 124;
export const NODE_GAP_X = 34;
export const NODE_GAP_Y = 84;

function pick(source, ...keys) {
  for (const key of keys) {
    const value = source?.[key];
    if (value !== undefined && value !== null) return value;
  }
  return '';
}

function text(value) {
  return value === undefined || value === null ? '' : String(value);
}

/**
 * 把 Go 的 snake_case 节点、Wails 生成类或前端 camelCase 节点统一成前端模型。
 */
export function normalizeDependency(raw = {}, index = 0) {
  const id = text(pick(raw, 'id', 'ID')) || `node-${index}`;
  return {
    id,
    parentId: text(pick(raw, 'parent_id', 'parentId', 'ParentID')),
    groupId: text(pick(raw, 'group_id', 'groupId', 'GroupID')),
    artifactId: text(pick(raw, 'artifact_id', 'artifactId', 'ArtifactID')),
    version: text(pick(raw, 'version', 'Version')),
    scope: (text(pick(raw, 'scope', 'Scope')) || 'compile').toLowerCase(),
    type: text(pick(raw, 'type', 'Type')) || 'jar',
    classifier: text(pick(raw, 'classifier', 'Classifier')),
    optional: pick(raw, 'optional', 'Optional') === true,
    isConflict: pick(raw, 'is_conflict', 'isConflict', 'IsConflict') === true,
  };
}

export function formatGav(node) {
  const parts = [node?.groupId, node?.artifactId, node?.version].filter(Boolean);
  return parts.length ? parts.join(':') : '未知坐标';
}

/**
 * 依赖搜索：按 GAV / groupId / artifactId / version / scope / type 做大小写不敏感匹配。
 * 命中的节点会连同它到根节点的祖先路径一起返回，避免过滤后丢失依赖上下文。
 */
export function searchDependencyNodes(rawNodes, query) {
  const nodes = (rawNodes ?? []).map((node, index) => normalizeDependency(node, index));
  const normalizedQuery = String(query ?? '').trim().toLowerCase();
  if (!normalizedQuery) {
    return {
      active: false,
      nodes,
      matchedIds: new Set(),
      matchCount: 0,
      totalCount: nodes.length,
    };
  }

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const matches = [];

  for (const node of nodes) {
    const gav = [node.groupId, node.artifactId, node.version].filter(Boolean).join(':').toLowerCase();
    const haystack = [
      gav,
      node.groupId,
      node.artifactId,
      node.version,
      node.scope,
      node.type,
      node.optional ? 'optional' : '',
    ]
      .join(' ')
      .toLowerCase();

    if (tokens.every((token) => haystack.includes(token))) {
      matches.push(node);
    }
  }

  const visibleIds = new Set();
  for (const node of matches) {
    let current = node;
    const guard = new Set();
    while (current && !guard.has(current.id)) {
      guard.add(current.id);
      visibleIds.add(current.id);
      current = current.parentId ? byId.get(current.parentId) : null;
    }
  }

  return {
    active: true,
    nodes: nodes.filter((node) => visibleIds.has(node.id)),
    matchedIds: new Set(matches.map((node) => node.id)),
    matchCount: matches.length,
    totalCount: nodes.length,
  };
}

/**
 * 点击节点时生成详情：父依赖、从根到当前节点的路径、同 G:A 的全部版本。
 * 冲突信息始终基于完整 graph 计算，不受顶栏搜索过滤影响。
 */
export function describeDependency(rawNodes, nodeId) {
  const nodes = (rawNodes ?? []).map((node, index) => normalizeDependency(node, index));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const node = byId.get(nodeId);
  if (!node) return null;

  const path = [];
  const visited = new Set();
  let current = node;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    path.push(current);
    current = current.parentId ? byId.get(current.parentId) : null;
  }
  path.reverse();

  const parent = node.parentId ? byId.get(node.parentId) ?? null : null;
  const groupKey = `${node.groupId}:${node.artifactId}`;
  const occurrences = nodes
    .filter((item) => item.groupId === node.groupId && item.artifactId === node.artifactId)
    .map((item) => ({
      ...item,
      isCurrent: item.id === node.id,
      parent: item.parentId ? byId.get(item.parentId) ?? null : null,
    }))
    .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent));

  const versions = [...new Set(occurrences.map((item) => item.version).filter(Boolean))];

  return {
    node,
    gav: formatGav(node),
    parent,
    path,
    level: path.length,
    isDirect: path.length === 2,
    isRoot: path.length === 1,
    conflict: {
      isConflict: node.isConflict || versions.length > 1,
      groupKey,
      versions,
      occurrences,
    },
  };
}

/**
 * 扁平 parent_id 数据 -> dagre LR（从左到右）布局 -> React Flow nodes / edges。
 * layoutVersion 只用于强制重新布局（拖乱后点击「重新布局」）。
 */
export function layoutDependencyTree(rawNodes, layoutVersion = 0) {
  const list = (rawNodes ?? []).map((node, index) => normalizeDependency(node, index));
  if (list.length === 0) {
    return { nodes: [], edges: [] };
  }

  const nodeIds = new Set(list.map((node) => node.id));
  const graph = new dagre.graphlib.Graph({ multigraph: false });
  graph.setGraph({
    rankdir: 'LR', // 从左到右树状布局
    ranker: 'tight-tree',
    nodesep: NODE_GAP_X, // LR 下表示同层节点之间的垂直间距
    ranksep: NODE_GAP_Y, // LR 下表示父子层级之间的水平间距
    marginx: 56,
    marginy: 56,
  });
  graph.setDefaultEdgeLabel(() => ({}));

  const edges = [];
  for (const node of list) {
    graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });

    const hasParent = node.parentId && nodeIds.has(node.parentId) && node.parentId !== node.id;
    if (hasParent) {
      edges.push({
        id: `edge:${node.parentId}->${node.id}`,
        source: node.parentId,
        target: node.id,
        type: 'smoothstep',
        pathOptions: { borderRadius: 16 },
        data: {
          scope: node.scope,
          isConflict: node.isConflict,
        },
      });
      graph.setEdge(node.parentId, node.id);
    }
  }

  dagre.layout(graph);

  const nodes = list.map((node, index) => {
    const point = graph.node(node.id);
    const isRoot = !node.parentId || !nodeIds.has(node.parentId);

    return {
      id: node.id,
      type: 'maven',
      className: 'rf-node',
      // dagre 返回中心点，React Flow 需要左上角坐标。
      position: {
        x: (point?.x ?? 0) - NODE_WIDTH / 2,
        y: (point?.y ?? 0) - NODE_HEIGHT / 2,
      },
      // 显式尺寸让 React Flow 在节点 DOM 测量完成前也能正确执行 fitView。
      width: NODE_WIDTH,
      height: NODE_HEIGHT,
      data: {
        ...node,
        index,
        isRoot,
        layoutVersion,
      },
    };
  });

  return { nodes, edges };
}

/**
 * 统计节点数、层级、scope 与冲突分组，供侧栏和状态栏使用。
 */
export function analyzeGraph(rawNodes) {
  const nodes = (rawNodes ?? []).map((node, index) => normalizeDependency(node, index));
  const ids = new Set(nodes.map((node) => node.id));
  const parentMap = new Map(nodes.map((node) => [node.id, node.parentId]));
  const depthCache = new Map();
  const visiting = new Set();

  const depthOf = (id) => {
    if (depthCache.has(id)) return depthCache.get(id);
    if (visiting.has(id)) return 0; // 防御脏数据中的环
    visiting.add(id);

    const parentId = parentMap.get(id);
    const value = parentId && ids.has(parentId) ? depthOf(parentId) + 1 : 0;
    visiting.delete(id);
    depthCache.set(id, value);
    return value;
  };

  const scopes = {};
  let conflictCount = 0;

  for (const node of nodes) {
    if (node.isConflict) conflictCount += 1;
    const isRoot = !node.parentId || !ids.has(node.parentId);
    if (!isRoot && node.scope && node.scope !== 'project') {
      scopes[node.scope] = (scopes[node.scope] ?? 0) + 1;
    }
  }

  const depth = nodes.length ? Math.max(...nodes.map((node) => depthOf(node.id))) + 1 : 0;

  return {
    total: nodes.length,
    depth,
    conflicts: conflictCount,
    scopes,
    nodes,
    conflictGroups: groupConflicts(nodes),
  };
}

/**
 * 冲突按 groupId:artifactId 聚合，侧栏一次点击即可定位到冲突版本。
 */
export function groupConflicts(rawNodes) {
  const groups = new Map();

  for (const node of rawNodes ?? []) {
    if (!node.isConflict) continue;
    const normalized = node.groupId !== undefined ? node : normalizeDependency(node);
    const key = `${normalized.groupId}:${normalized.artifactId}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        groupId: normalized.groupId,
        artifactId: normalized.artifactId,
        nodes: [],
      });
    }
    groups.get(key).nodes.push(normalized);
  }

  return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
}
