import { useCallback, useEffect, useState } from 'react';

import { api, errorText } from '../api';
import type { KernelView, VerifyView } from '../types';

interface Props {
  onClose: () => void;
  /** 导入成功后回调，让上层刷新列表。 */
  onImported: (k: KernelView) => void;
}

/**
 * 内核管理：列表 + 本地导入 + 校验。
 *
 * 不做在线下载（Phase 4）；路径手填——Tauri 文件选择器插件未引，
 * 且内核通常来自固定目录（`~/.bintier/kernels/...`）。
 */
export function KernelDialog({ onClose, onImported }: Props) {
  const [kernels, setKernels] = useState<KernelView[]>([]);
  const [version, setVersion] = useState('2.6.4');
  const [corePath, setCorePath] = useState('');
  const [cliPath, setCliPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [verify, setVerify] = useState<VerifyView | null>(null);

  const refresh = useCallback(async () => {
    try {
      setKernels(await api.kernels());
    } catch (e) {
      setErr(errorText(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function doImport() {
    if (!version.trim() || !corePath.trim() || !cliPath.trim()) return;
    setBusy(true);
    setErr(null);
    setInfo(null);
    setVerify(null);
    try {
      const k = await api.importKernel({
        version: version.trim(),
        corePath: corePath.trim(),
        cliPath: cliPath.trim(),
      });
      setInfo(`已导入 ${k.version}（${k.capability_count} 项能力）`);
      onImported(k);
      await refresh();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function doVerify(v: string) {
    setBusy(true);
    setErr(null);
    setInfo(null);
    try {
      setVerify(await api.verifyKernel(v));
    } catch (e) {
      setErr(errorText(e));
      setVerify(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>内核管理</h2>
          <button className="ghost small" onClick={onClose} disabled={busy}>
            关闭
          </button>
        </header>

        <div className="modal-body">
          <section>
            <h3 className="modal-sub">已安装</h3>
            {kernels.length === 0 ? (
              <p className="dim">还没有内核。解压包里 kernel 目录随包提供，也可从本地导入 core.exe / cli.exe。</p>
            ) : (
              <ul className="kernel-list">
                {kernels.map((k) => (
                  <li key={k.version} className="kernel-item">
                    <div>
                      <div className="kernel-ver">
                        {k.version}
                        {k.is_stable && <span className="tag">stable</span>}
                        {k.modified && <span className="tag tag-warn">已改动</span>}
                        <span className="dim small">
                          {k.channel} · {k.origin} · {k.capability_count} 能力
                        </span>
                      </div>
                      <div className="mono dim small">{k.core_path}</div>
                    </div>
                    <button className="ghost small" disabled={busy} onClick={() => doVerify(k.version)}>
                      校验
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {verify && (
            <div className={`banner ${verify.ok ? 'banner-info' : 'banner-error'}`}>
              {verify.ok
                ? `${verify.version} 校验通过`
                : `${verify.version} 校验失败（core_ok=${verify.core_ok} cli_ok=${verify.cli_ok}）`}
            </div>
          )}

          <section>
            <h3 className="modal-sub">本地导入</h3>
            <div className="form-grid">
              <label className="field">
                <span>版本号 *</span>
                <input
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="2.6.4"
                  className="mono"
                />
              </label>
              <label className="field">
                <span>core.exe 路径 *</span>
                <input
                  value={corePath}
                  onChange={(e) => setCorePath(e.target.value)}
                  placeholder="D:\tools\easytier\core.exe"
                  className="mono"
                />
              </label>
              <label className="field">
                <span>cli.exe 路径 *</span>
                <input
                  value={cliPath}
                  onChange={(e) => setCliPath(e.target.value)}
                  placeholder="D:\tools\easytier\cli.exe"
                  className="mono"
                />
              </label>
            </div>
          </section>
        </div>

        {err && <div className="banner banner-error modal-err">{err}</div>}
        {info && <div className="banner banner-info modal-err">{info}</div>}

        <footer className="modal-foot">
          <button className="ghost" onClick={onClose} disabled={busy}>
            关闭
          </button>
          <button
            onClick={doImport}
            disabled={busy || !version.trim() || !corePath.trim() || !cliPath.trim()}
          >
            {busy ? '导入中…' : '导入'}
          </button>
        </footer>
      </div>
    </div>
  );
}
