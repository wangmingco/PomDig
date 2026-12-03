import { useEffect, useState } from 'react';

/**
 * Maven 本地仓库与传递依赖设置。
 * 递归解析只读取本地仓库中已经缓存的 POM，不会联网下载。
 */
export default function SettingsDialog({
  open,
  settings,
  saving,
  browserPreview,
  onClose,
  onSave,
  onPickRepository,
}) {
  const [form, setForm] = useState(settings);

  useEffect(() => {
    if (open) setForm(settings);
  }, [open, settings]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const update = (patch) => setForm((previous) => ({ ...previous, ...patch }));
  const handlePickRepository = async () => {
    const path = await onPickRepository();
    if (path) update({ maven_repository: path });
  };
  const repository = form.maven_repository?.trim() || settings.resolved_repository || '';
  const repositoryKnown = Boolean(settings.resolved_repository);
  const repositoryExists = settings.repository_exists;

  return (
    <div className="modal-layer" role="presentation" onMouseDown={onClose}>
      <section
        className="settings-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="settings-head">
          <div>
            <span className="eyebrow">ANALYSIS SETTINGS</span>
            <h2 id="settings-title">依赖分析设置</h2>
          </div>
          <button type="button" className="settings-close" onClick={onClose} aria-label="关闭设置">
            ×
          </button>
        </header>

        <div className="settings-body">
          <div className="settings-field">
            <div className="settings-label-row">
              <label htmlFor="maven-repository">Maven 本地仓库</label>
              <span className={`settings-status ${repositoryExists ? 'is-ok' : 'is-warn'}`}>
                {repositoryKnown ? (repositoryExists ? '已找到' : '目录不存在') : '未探测到'}
              </span>
            </div>
            <div className="settings-path-row">
              <input
                id="maven-repository"
                className="settings-input"
                type="text"
                spellCheck="false"
                value={form.maven_repository ?? ''}
                placeholder="留空自动探测：%USERPROFILE%\\.m2\\repository"
                onChange={(event) => update({ maven_repository: event.target.value })}
              />
              <button
                type="button"
                className="btn settings-browse"
                onClick={() => void handlePickRepository()}
                disabled={browserPreview || saving}
              >
                浏览…
              </button>
            </div>
            <div className="settings-hint">
              实际使用：<code>{repository || '未配置'}</code>
            </div>
            <div className="settings-hint">
              留空时依次尝试 <code>POMDIG_MAVEN_REPO</code>、<code>M2_REPO</code>、
              <code>~/.m2/settings.xml</code> 与 <code>~/.m2/repository</code>。
            </div>
          </div>

          <div className="settings-field settings-switch-row">
            <div>
              <label htmlFor="recursive-analysis">递归解析传递依赖</label>
              <div className="settings-hint">
                开启后会读取本地仓库中依赖的 POM，并继续展开 compile / runtime 依赖。
              </div>
            </div>
            <label className="switch" htmlFor="recursive-analysis">
              <input
                id="recursive-analysis"
                type="checkbox"
                checked={Boolean(form.recursive)}
                onChange={(event) => update({ recursive: event.target.checked })}
              />
              <span className="switch-track" aria-hidden="true">
                <span className="switch-thumb" />
              </span>
            </label>
          </div>

          <div className="settings-field settings-depth-row">
            <div>
              <label htmlFor="max-depth">最大层级</label>
              <div className="settings-hint">
                限制传递依赖展开深度，避免超大工程生成过多节点。
              </div>
            </div>
            <input
              id="max-depth"
              className="settings-input settings-depth-input"
              type="number"
              min="1"
              max="12"
              value={form.max_depth ?? 8}
              onChange={(event) => {
                const value = Number(event.target.value);
                update({ max_depth: Number.isFinite(value) ? value : 8 });
              }}
            />
          </div>

          <div className="settings-note">
            递归分析不会执行 Maven，也不会联网下载缺失的 POM；本地仓库缺少的文件会列在
            左侧 <strong>PARSER NOTES</strong> 中。
          </div>

          {browserPreview && (
            <div className="settings-note is-warn">
              浏览器预览模式无法保存设置，请在 Wails 窗口中运行 PomDig。
            </div>
          )}
        </div>

        <footer className="settings-actions">
          <button type="button" className="btn" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onSave(form)}
            disabled={saving || browserPreview}
          >
            {saving ? '保存中…' : '保存并重新分析'}
          </button>
        </footer>
      </section>
    </div>
  );
}
