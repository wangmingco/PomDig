import { useEffect } from 'react';

const SCOPE_LABELS = {
  compile: 'COMPILE',
  runtime: 'RUNTIME',
  provided: 'PROVIDED',
  test: 'TEST',
  system: 'SYSTEM',
  project: 'ROOT',
};

function scopeLabel(scope) {
  return SCOPE_LABELS[scope] ?? String(scope || 'compile').toUpperCase();
}

function gavOf(node) {
  return [node?.groupId, node?.artifactId, node?.version].filter(Boolean).join(':') || '未知坐标';
}

/**
 * 依赖详情弹框：展示 GAV、scope/type、父依赖、从根到当前节点的路径，
 * 以及同一 groupId:artifactId 在完整依赖图中的全部版本与出现位置。
 */
export default function DependencyDetailDialog({ open, detail, onClose }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open || !detail) return null;

  const { node, gav, parent, path, level, isDirect, isRoot, conflict } = detail;
  const title = node.artifactId || node.groupId || '未知依赖';
  const currentVersion = node.version || '未指定';
  const versionsText = conflict.versions.length ? conflict.versions.join(' / ') : '未指定';
  const typeText = node.classifier ? `${node.type || 'jar'}:${node.classifier}` : node.type || 'jar';
  // 有些节点由后端标记为冲突，但图中只出现一个版本（如依赖调解后旧版本覆盖期望版本）。
  const flaggedOnly = conflict.isConflict && conflict.versions.length <= 1;

  return (
    <div className="modal-layer" role="presentation" onMouseDown={onClose}>
      <section
        className="settings-dialog dependency-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="dependency-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="settings-head dependency-head">
          <div className="dependency-heading">
            <span className="eyebrow">DEPENDENCY INSPECTOR</span>
            <h2 id="dependency-title">{title}</h2>
            <div className="dependency-coord" title={gav}>{gav}</div>
          </div>
          <button type="button" className="settings-close" onClick={onClose} aria-label="关闭依赖详情">
            ×
          </button>
        </header>

        <div className="settings-body dependency-body">
          {node.isMerged && (
            <p className="dependency-merge-note">
              当前画布节点由 {node.mergedVersions.length} 个冲突版本合并而成；下方展示原始依赖图中的全部版本与出现位置。
            </p>
          )}
          <div className={`dependency-conflict-banner ${conflict.isConflict ? 'is-conflict' : 'is-clear'}`}>
            <span className="dependency-conflict-mark" aria-hidden="true">
              {conflict.isConflict ? '!' : '✓'}
            </span>
            <div>
              <strong>
                {flaggedOnly ? '标记为版本冲突' : conflict.isConflict ? '发现版本冲突' : '未发现版本冲突'}
              </strong>
              <span>
                {flaggedOnly
                  ? `该节点被标记为冲突，但图中只出现 1 个版本：${currentVersion}（通常是依赖调解或旧版本覆盖的提示）。`
                  : conflict.isConflict
                    ? `同一 groupId:artifactId 在图中出现 ${conflict.versions.length} 个版本：${versionsText}`
                    : `同一 groupId:artifactId 在图中只有一个版本：${currentVersion}`}
              </span>
            </div>
          </div>

          <dl className="dependency-facts">
            <div>
              <dt>GROUP ID</dt>
              <dd>{node.groupId || '—'}</dd>
            </div>
            <div>
              <dt>ARTIFACT ID</dt>
              <dd>{node.artifactId || '—'}</dd>
            </div>
            <div>
              <dt>VERSION</dt>
              <dd className={node.isConflict ? 'is-conflict-text' : ''}>{currentVersion}</dd>
            </div>
            <div>
              <dt>SCOPE</dt>
              <dd>
                <span className={`scope-tag scope-${node.scope}`}>{scopeLabel(node.scope)}</span>
              </dd>
            </div>
            <div>
              <dt>TYPE</dt>
              <dd>{typeText}</dd>
            </div>
            <div>
              <dt>OPTIONAL</dt>
              <dd>{node.optional ? '是' : '否'}</dd>
            </div>
            <div>
              <dt>POSITION</dt>
              <dd>{isRoot ? 'ROOT' : isDirect ? 'DIRECT' : `LEVEL ${level}`}</dd>
            </div>
            <div className="dependency-fact-wide">
              <dt>父依赖</dt>
              <dd title={parent ? gavOf(parent) : ''}>
                {parent ? `${parent.artifactId || '未知模块'}:${parent.version || '未指定'}` : '无（项目根节点）'}
              </dd>
            </div>
          </dl>

          <section className="dependency-section">
            <div className="dependency-section-head">
              <span className="eyebrow">RESOLUTION PATH</span>
              <span>{isRoot ? 'ROOT NODE' : `${path.length} LEVELS`}</span>
            </div>
            <ol className="dependency-path">
              {path.map((item, index) => (
                <li key={item.id} className={item.id === node.id ? 'is-current' : ''}>
                  <span className="dependency-path-step">{index + 1}</span>
                  <span className="dependency-path-artifact" title={gavOf(item)}>
                    {item.artifactId || '未知模块'}
                  </span>
                  <code>{item.version || '未指定'}</code>
                </li>
              ))}
            </ol>
            <p className="dependency-section-note">
              {isRoot
                ? '当前节点是依赖图的根节点。'
                : isDirect
                  ? '当前节点是项目的直接依赖。'
                  : `当前节点是第 ${level} 层的传递依赖。`}
            </p>
          </section>

          <section className="dependency-section">
            <div className="dependency-section-head">
              <span className="eyebrow">CONFLICT DETAILS</span>
              <span>{conflict.occurrences.length} OCCURRENCES</span>
            </div>

            {conflict.isConflict ? (
              <>
                <p className="dependency-section-note">
                  {flaggedOnly
                    ? '图中该坐标只出现一个版本，但仍被标记为冲突；以下列出图中全部出现位置供核对：'
                    : '同一 groupId:artifactId 被不同依赖路径引入了多个版本，以下列出图中全部出现位置：'}
                </p>
                <ul className="dependency-conflict-list">
                  {conflict.occurrences.map((item) => (
                    <li key={item.id} className={item.isCurrent ? 'is-current' : ''}>
                      <span className="dependency-conflict-version">{item.version || '未指定'}</span>
                      <span className={`scope-tag scope-${item.scope}`}>{scopeLabel(item.scope)}</span>
                      <span className="dependency-conflict-meta">
                        {item.type || 'jar'} · {item.parent ? `父级 ${item.parent.artifactId}` : '根节点'}
                      </span>
                      {item.isCurrent && <span className="dependency-current-badge">当前节点</span>}
                    </li>
                  ))}
                </ul>
                <p className="dependency-section-note">
                  Maven 最终采用哪个版本取决于依赖调解（通常为最近路径优先），此图只展示实际出现的坐标。
                </p>
              </>
            ) : (
              <div className="dependency-clear-note">
                <strong>该坐标在图中只有一个版本</strong>
                <span>不会产生版本冲突。当前版本：{currentVersion}。</span>
              </div>
            )}
          </section>
        </div>

        <footer className="settings-actions">
          <button type="button" className="btn" onClick={onClose}>
            关闭
          </button>
        </footer>
      </section>
    </div>
  );
}
