import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';

const SCOPE_LABELS = {
  compile: 'COMPILE',
  runtime: 'RUNTIME',
  provided: 'PROVIDED',
  test: 'TEST',
  system: 'SYSTEM',
  project: 'ROOT',
};

function WarningIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path
        d="M8 2.2 14.4 13H1.6L8 2.2Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M8 6v3.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="8" cy="11.2" r="0.8" fill="currentColor" />
    </svg>
  );
}

/**
 * Maven 依赖自定义节点：GAV 坐标 + scope + 冲突高亮。
 * 尺寸必须与 layoutUtils 的 NODE_WIDTH / NODE_HEIGHT 保持一致。
 */
function MavenNode({ data, selected }) {
  const scope = data.scope || 'compile';
  const mergedCount = data.mergedVersions?.length ?? 0;
  const gav = [data.groupId, data.artifactId, data.version || '未指定']
    .filter(Boolean)
    .join(':');

  const classes = [
    'maven-node',
    `scope-${scope}`,
    data.isRoot ? 'is-root' : '',
    data.isConflict ? 'is-conflict' : '',
    selected ? 'is-selected' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={classes}
      style={{ '--node-order': Math.min(data.index ?? 0, 16) }}
      title={gav}
    >
      <Handle type="target" position={Position.Left} className="maven-handle" />
      <span className="node-accent" aria-hidden="true" />

      <div className="node-head">
        <span className="node-kicker">{data.isRoot ? 'PROJECT ROOT' : 'MAVEN ARTIFACT'}</span>
        <span className="node-head-right">
          {data.isConflict && (
            <span
              className="conflict-badge"
              title={data.isMerged ? `合并显示 ${mergedCount} 个冲突版本` : '检测到版本冲突'}
            >
              <WarningIcon />
              <span>{data.isMerged ? `合并 ×${mergedCount}` : '冲突'}</span>
            </span>
          )}
          <span className={`scope-tag scope-${scope}`}>
            {SCOPE_LABELS[scope] ?? scope.toUpperCase()}
          </span>
        </span>
      </div>

      <div className="gav" aria-label={`Maven 坐标 ${gav}`}>
        <span className="gav-label">G</span>
        <span className="gav-group" title={data.groupId || '—'}>{data.groupId || '—'}</span>
        <span className="gav-label">A</span>
        <span className="gav-artifact" title={data.artifactId || '—'}>{data.artifactId || '—'}</span>
        <span className="gav-label">V</span>
        <span className="gav-version" title={data.version || '未指定'}>{data.version || '未指定'}</span>
      </div>

      <div className="node-foot">
        <span className="node-type">
          {data.optional ? 'OPTIONAL' : (data.type || 'jar').toUpperCase()}
        </span>
        {data.isRoot && <span className="node-root-note">构建入口</span>}
        {data.isConflict && (
          <span className="conflict-hint">
            {data.isMerged ? `合并 ${mergedCount} 个版本` : '版本冲突'}
          </span>
        )}
      </div>

      <Handle type="source" position={Position.Right} className="maven-handle" />
    </div>
  );
}

export default memo(MavenNode);
