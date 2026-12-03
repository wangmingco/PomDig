import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';

import MavenNode from './MavenNode';
import { layoutDependencyTree, NODE_HEIGHT, NODE_WIDTH } from '../utils/layoutUtils';

const nodeTypes = { maven: MavenNode };

function minimapColor(node) {
  if (node.data?.isConflict) return '#ff6b5e';
  if (node.data?.isRoot) return '#e8a86a';
  return '#3e6068';
}

/**
 * React Flow 画布：
 * - dagre 自动布局
 * - 缩放 / 平移 / 点阵背景 / MiniMap
 * - Hover 节点时高亮节点及其直接相连的上下游边
 */
export default function DependencyGraph({
  dependencies = [],
  layoutVersion = 0,
  focusRequest = null,
  highlightedIds = null,
  pinnedIds = null,
  pinnedNodeId = null,
  fitVersion = 0,
  onHoveredNodeChange,
  onNodeClick,
  onNodeDoubleClick,
}) {
  const initial = useMemo(
    () => layoutDependencyTree(dependencies, layoutVersion),
    [dependencies, layoutVersion],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges);
  const [hoveredId, setHoveredId] = useState(null);
  const { setCenter, getNode, getNodes, fitView } = useReactFlow();

  // 新数据 / 重新布局时替换基础节点，同时清理 Hover。
  useEffect(() => {
    setNodes(initial.nodes);
    setEdges(initial.edges);
    setHoveredId(null);
    onHoveredNodeChange?.(null);
  }, [initial, setNodes, setEdges, onHoveredNodeChange]);

  // 新数据布局后，等节点完成 DOM 测量再 fitView。
  // 仅依赖 ReactFlow 的初始 fitView 在 LR 宽图上可能按默认尺寸计算导致右侧被裁切。
  useEffect(() => {
    const timer = window.setTimeout(() => {
      fitView({ padding: 0.02, maxZoom: 1.05, duration: 0 });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [initial, fitView, fitVersion]);

  // 双击固定后，把视图平滑收拢到该节点的完整关系图谱。
  useEffect(() => {
    if (!pinnedNodeId) return undefined;
    const timer = window.setTimeout(() => {
      const targets = getNodes()
        .filter((node) => pinnedIds?.has(node.id))
        .map((node) => ({ id: node.id }));
      if (targets.length > 0) {
        fitView({ nodes: targets, padding: 0.24, maxZoom: 1.1, duration: 420 });
      }
    }, 100);
    return () => window.clearTimeout(timer);
  }, [pinnedNodeId, pinnedIds, getNodes, fitView]);

  // 窗口最大化 / 缩放后重新适配画布。
  useEffect(() => {
    let timer = 0;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        fitView({ padding: 0.02, maxZoom: 1.05, duration: 0 });
      }, 220);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, [fitView]);

  // 侧栏点击冲突项后平滑定位到对应节点。
  useEffect(() => {
    if (!focusRequest?.id) return;
    const node = getNode(focusRequest.id);
    if (!node) return;

    const width = node.measured?.width ?? NODE_WIDTH;
    const height = node.measured?.height ?? NODE_HEIGHT;
    setCenter(
      node.position.x + width / 2,
      node.position.y + height / 2,
      { zoom: 1.05, duration: 550 },
    );
  }, [focusRequest, getNode, setCenter]);

  // 当前 Hover 节点 + 直接相连的上下游节点。
  const connectedIds = useMemo(() => {
    if (!hoveredId) return null;
    const ids = new Set([hoveredId]);
    for (const edge of edges) {
      if (edge.source === hoveredId) ids.add(edge.target);
      if (edge.target === hoveredId) ids.add(edge.source);
    }
    return ids;
  }, [hoveredId, edges]);

  const highlightedSet = useMemo(() => new Set(highlightedIds ?? []), [highlightedIds]);
  const pinnedSet = useMemo(() => new Set(pinnedIds ?? []), [pinnedIds]);
  const isPinned = pinnedSet.size > 0;

  const displayNodes = useMemo(() => {
    const hasHighlight = highlightedSet.size > 0;
    if (!hoveredId && !hasHighlight && !isPinned) return nodes;

    return nodes.map((node) => {
      const classes = ['rf-node'];
      let zIndex;

      if (isPinned) {
        // 固定高亮优先：整条祖先链 + 全部后代持续点亮，其余节点淡化。
        if (pinnedSet.has(node.id)) {
          classes.push('rf-node-pinned');
          if (node.id === pinnedNodeId) classes.push('rf-node-pinned-center');
          zIndex = node.id === pinnedNodeId ? 22 : 18;
        } else {
          classes.push('rf-node-muted');
        }
      } else if (hoveredId) {
        if (node.id === hoveredId) {
          classes.push('rf-node-hover');
          zIndex = 20;
        } else if (connectedIds?.has(node.id)) {
          classes.push('rf-node-neighbor');
        } else {
          classes.push('rf-node-muted');
        }
      }

      if (hasHighlight && !isPinned) {
        if (highlightedSet.has(node.id)) {
          classes.push('rf-node-search-match');
          zIndex = Math.max(zIndex ?? 0, 15);
        } else {
          classes.push('rf-node-search-context');
        }
      }

      return {
        ...node,
        className: classes.join(' '),
        zIndex,
      };
    });
  }, [nodes, hoveredId, connectedIds, highlightedSet, isPinned, pinnedSet, pinnedNodeId]);

  const displayEdges = useMemo(() => {
    return edges.map((edge) => {
      const active = isPinned
        ? pinnedSet.has(edge.source) && pinnedSet.has(edge.target)
        : Boolean(hoveredId && (edge.source === hoveredId || edge.target === hoveredId));

      return {
        ...edge,
        className: active
          ? isPinned ? 'edge-pinned' : 'edge-active'
          : isPinned || hoveredId ? 'edge-muted' : '',
        animated: active,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 15,
          height: 15,
          color: active ? (isPinned ? '#5ec9b5' : '#f6c58f') : '#3e6068',
        },
      };
    });
  }, [edges, hoveredId, isPinned, pinnedSet]);

  const handleNodeEnter = useCallback((_, node) => {
    setHoveredId(node.id);
    onHoveredNodeChange?.(node.data ?? null);
  }, [onHoveredNodeChange]);

  const handleNodeLeave = useCallback(() => {
    setHoveredId(null);
    onHoveredNodeChange?.(null);
  }, [onHoveredNodeChange]);

  const clearHover = useCallback(() => {
    setHoveredId(null);
    onHoveredNodeChange?.(null);
  }, [onHoveredNodeChange]);

  const handleNodeDoubleClick = useCallback((event, node) => {
    event.stopPropagation();
    onNodeDoubleClick?.(event, node);
  }, [onNodeDoubleClick]);

  return (
    <ReactFlow
      key={layoutVersion}
      nodes={displayNodes}
      edges={displayEdges}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      nodeTypes={nodeTypes}
      onNodeClick={onNodeClick}
      onNodeDoubleClick={handleNodeDoubleClick}
      onNodeMouseEnter={handleNodeEnter}
      onNodeMouseLeave={handleNodeLeave}
      onPaneClick={clearHover}
      fitView
      fitViewOptions={{ padding: 0.02, maxZoom: 1.05 }}
      minZoom={0.12}
      maxZoom={1.8}
      nodesConnectable={false}
      deleteKeyCode={null}
      colorMode="dark"
    >
      <Background
        variant={BackgroundVariant.Dots}
        gap={22}
        size={1.15}
        color="rgba(139, 178, 185, 0.2)"
      />
      <Controls position="bottom-left" showInteractive={false} />
      <MiniMap
        position="bottom-right"
        pannable
        zoomable
        nodeColor={minimapColor}
        nodeStrokeColor="#0a1216"
        nodeBorderRadius={2}
        maskColor="rgba(4, 9, 12, 0.78)"
        style={{
          width: 156,
          height: 104,
          background: 'rgba(8, 16, 20, 0.92)',
          border: '1px solid rgba(124, 166, 174, 0.22)',
        }}
      />
    </ReactFlow>
  );
}
