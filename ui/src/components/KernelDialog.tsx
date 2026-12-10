import { useCallback, useEffect, useState } from 'react';

import { api, errorText } from '../api';
import type { KernelView, RemoteKernelView, VerifyView } from '../types';

interface Props {
  onClose: () => void;
  /** 导入/下载成功后回调，让上层刷新列表。 */
  onImported: (k: KernelView) => void;
}

function fmtSize(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${n} B`;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toISOString().slice(0, 10);
}

/**
 * 内核管理：已安装列表 + 在线下载 + 本地导入 + 校验。
 *
 * 在线下载走 GitHub Releases（`list_remote_kernels` / `download_kernel`），
 * 端用 `curl.exe` + 系统代理探测；已装同版本会覆盖重装（当修复用）。
 * 切换实例使用的内核版本在「编辑实例」里改，不在这里。
 */
export function KernelDialog({ onClose, onImported }: Props) {
  const [kernels, setKernels] = useState<KernelView[]>([]);
  const [remote, setRemote] = useState<RemoteKernelView[]>([]);
  const [remoteErr, setRemoteErr] = useState<string | null>(null);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [version, setVersion] = useState('2.6.4');
  const [corePath, setCorePath] = useState('');
  const [cliPath, setCliPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [busyVersion, setBusyVersion] = useState<string | null>(null);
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

  const refreshRemote = useCallback(async () => {
    setRemoteLoading(true);
    setRemoteErr(null);
    try {
      setRemote(await api.remoteKernels());
    } catch (e) {
      setRemoteErr(errorText(e));
      setRemote([]);
    } finally {
      setRemoteLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    void refreshRemote();
  }, [refresh, refreshRemote]);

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
      await refreshRemote();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function doDownload(v: string) {
    setBusy(true);
    setBusyVersion(v);
    setErr(null);
    setInfo(null);
    setVerify(null);
    try {
      const k = await api.downloadKernel({ version: v });
      setInfo(`已下载并安装 ${k.version}（${k.capability_count} 项能力）`);
      onImported(k);
      await refresh();
      await refreshRemote();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
      setBusyVersion(null);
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
              <p className="dim">
                还没有内核。便携包 kernel 目录随包提供；也可以在下方在线下载，或本地导入。
              </p>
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
            <div className="modal-sub-row">
              <h3 className="modal-sub">在线下载</h3>
              <button className="ghost small" onClick={() => void refreshRemote()} disabled={remoteLoading}>
                {remoteLoading ? '刷新中…' : '刷新列表'}
              </button>
            </div>
            {remoteErr ? (
              <div className="banner banner-error">
                {remoteErr}
                <div className="dim small">
                  查网络后点「刷新列表」；也可以直接用下方本地导入。
                </div>
              </div>
            ) : remoteLoading && remote.length === 0 ? (
              <p className="dim">正在拉取 EasyTier Releases…</p>
            ) : remote.length === 0 ? (
              <p className="dim">暂无可用版本。</p>
            ) : (
              <ul className="kernel-list">
                {remote.map((r) => (
                  <li key={r.version} className="kernel-item">
                    <div>
                      <div className="kernel-ver">
                        {r.version}
                        {r.channel === 'stable' ? (
                          <span className="tag">stable</span>
                        ) : (
                          <span className="tag tag-warn">{r.channel}</span>
                        )}
                        {r.installed && <span className="tag">已安装</span>}
                        <span className="dim small">
                          {fmtDate(r.published_at)} · {fmtSize(r.asset_size)}
                        </span>
                      </div>
                      <div className="mono dim small">{r.asset_name}</div>
                    </div>
                    <button
                      className={r.installed ? 'ghost small' : 'small'}
                      disabled={busy}
                      onClick={() => doDownload(r.version)}
                    >
                      {busyVersion === r.version ? '下载中…' : r.installed ? '重新下载' : '下载'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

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
            <div className="modal-foot-inline">
              <button
                onClick={doImport}
                disabled={busy || !version.trim() || !corePath.trim() || !cliPath.trim()}
              >
                {busy ? '导入中…' : '导入'}
              </button>
            </div>
          </section>
        </div>

        {err && <div className="banner banner-error modal-err">{err}</div>}
        {info && <div className="banner banner-info modal-err">{info}</div>}

        <footer className="modal-foot">
          <button className="ghost" onClick={onClose} disabled={busy}>
            关闭
          </button>
        </footer>
      </div>
    </div>
  );
}