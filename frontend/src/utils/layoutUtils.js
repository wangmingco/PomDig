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
    // 合并显示模式使用的展示字段：一个节点代表同一 G:A 的多个版本。
    isMerged: pick(raw, 'is_merged', 'isMerged') === true,
    detailId: text(pick(raw, 'detail_id', 'detailId')),
    sourceIds: Array.isArray(pick(raw, 'source_ids', 'sourceIds'))
      ? pick(raw, 'source_ids', 'sourceIds')
      : [],
    mergedVersions: Array.isArray(pick(raw, 'merged_versions', 'mergedVersions'))
      ? pick(raw, 'merged_versions', 'mergedVersions')
      : [],
  };
}

export function formatGav(node) {
  const parts = [node?.groupId, node?.artifactId, node?.version].filter(Boolean);
  return parts.length ? parts.join(':') : '未知坐标';
}

/** 建立 parentId -> 子节点 id 列表，用于向下遍历依赖链。 */
function buildChildMap(nodes) {
  const children = new Map();
  for (const node of nodes) {
    if (!node.parentId || node.parentId === node.id) continue;
    if (!children.has(node.parentId)) children.set(node.parentId, []);
    children.get(node.parentId).push(node.id);
  }
  return children;
}

/**
 * 收集某个节点的完整依赖关系子图：
 * 向上回溯到根节点的祖先链 + 向下展开的全部后代节点。
 * 用于双击固定高亮与搜索结果保留关系图谱。
 */
function subgraphIds(byId, children, rootId) {
  const ids = new Set();
  if (!byId.has(rootId)) return ids;

  const visited = new Set();
  let current = byId.get(rootId);
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    ids.add(current.id);
    current = current.parentId ? byId.get(current.parentId) : null;
  }

  const queue = [rootId];
  while (queue.length > 0) {
    const id = queue.shift();
    for (const childId of children.get(id) ?? []) {
      if (ids.has(childId)) continue;
      ids.add(childId);
      queue.push(childId);
    }
  }
  return ids;
}

/** 对外暴露：返回节点 id 集合，供画布高亮完整依赖链。 */
export function collectDependencySubgraph(rawNodes, nodeId) {
  const nodes = (rawNodes ?? []).map((node, index) => normalizeDependency(node, index));
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return {
    node: byId.get(nodeId) ?? null,
    ids: subgraphIds(byId, buildChildMap(nodes), nodeId),
  };
}

const conflictKeyOf = (node) => `${node.groupId}:${node.artifactId}`;

/**
 * 冲突显示模式：
 * - all：保留全部版本节点（默认）；
 * - merged：同一 groupId:artifactId 的多个版本合并为一个节点，version 列出全部版本。
 *
 * 合并只影响画布展示，原始依赖数据不变；合并节点通过 detailId / sourceIds
 * 映射回原始节点，供详情弹框、双击固定与搜索高亮使用。
 */
export function mergeConflictNodes(rawNodes, mode = 'all') {
  const nodes = (rawNodes ?? []).map((node, index) => normalizeDependency(node, index));
  if (mode !== 'merged' || nodes.length === 0) return nodes;

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const indexOf = new Map(nodes.map((node, index) => [node.id, index]));
  const depthCache = new Map();
  const depthOf = (id, guard = new Set()) => {
    if (depthCache.has(id)) return depthCache.get(id);
    if (guard.has(id)) return 0;
    const node = byId.get(id);
    if (!node?.parentId || !byId.has(node.parentId) || node.parentId === id) return 0;
    guard.add(id);
    const value = depthOf(node.parentId, guard) + 1;
    guard.delete(id);
    depthCache.set(id, value);
    return value;
  };

  const groups = new Map();
  for (const node of nodes) {
    if (!node.groupId || !node.artifactId) continue;
    const key = conflictKeyOf(node);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  }

  const mergedByKey = new Map();
  const hiddenIds = new Set();
  for (const [key, members] of groups) {
    const versions = [...new Set(members.map((node) => node.version).filter(Boolean))];
    // 只有出现多个不同版本才是真正的版本冲突；同一版本的多条路径不需要合并。
    if (versions.length < 2) continue;
    const ordered = [...members].sort(
      (a, b) => depthOf(a.id) - depthOf(b.id) || indexOf.get(a.id) - indexOf.get(b.id),
    );
    const representative = ordered[0];
    mergedByKey.set(key, {
      ...representative,
      id: `merge:${key}`,
      parentId: '',
      version: versions.join(' / '),
      isConflict: true,
      isMerged: true,
      detailId: representative.id,
      sourceIds: members.map((node) => node.id),
      mergedVersions: versions,
    });
    for (const member of members) {
      if (member.id !== representative.id) hiddenIds.add(member.id);
    }
  }

  if (mergedByKey.size === 0) return nodes;

  // 把原始父节点映射到合并节点；若映射后指向自身，则再上溯一层，避免自环。
  const resolveParent = (parentId, selfMergedId = '') => {
    if (!parentId || !byId.has(parentId)) return '';
    const parent = byId.get(parentId);
    const merged = mergedByKey.get(conflictKeyOf(parent));
    if (merged) return merged.id === selfMergedId ? '' : merged.id;
    return parentId;
  };

  for (const merged of mergedByKey.values()) {
    const representative = byId.get(merged.detailId);
    let parentId = resolveParent(representative?.parentId, merged.id);
    if (!parentId && representative?.parentId) {
      parentId = resolveParent(byId.get(representative.parentId)?.parentId, merged.id);
    }
    merged.parentId = parentId;
  }

  const mergedBySource = new Map();
  for (const merged of mergedByKey.values()) {
    for (const id of merged.sourceIds) mergedBySource.set(id, merged);
  }

  const result = [];
  for (const node of nodes) {
    if (hiddenIds.has(node.id)) continue;
    const merged = mergedBySource.get(node.id);
    if (merged) {
      result.push(merged);
      continue;
    }
    result.push({ ...node, parentId: resolveParent(node.parentId) });
  }
  return result;
}

/**
 * 依赖搜索：按 GAV / groupId / artifactId / version / scope / type 做大小写不敏感匹配。
 * 命中节点会连同「祖先链 + 全部后代」一起返回，保证搜索出的依赖仍保持完整关系图谱。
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
  const children = buildChildMap(nodes);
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
    for (const id of subgraphIds(byId, children, node.id)) visibleIds.add(id);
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
