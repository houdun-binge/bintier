import { useCallback, useEffect, useRef, useState } from 'react';

import { api, errorText, getBridge } from '../api';
import type { KernelProgress, KernelView, RemoteKernelView, VerifyView } from '../types';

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
 * 内核中心：多内核版本管理的独立可视化入口。
 *
 * 从弹窗升级成视图的原因：装了 2 个以上版本后，「哪个在用、哪个是默认、
 * 哪个能删」需要一眼看全，弹窗的窄列表装不下这些上下文。
 *
 * 每张版本卡回答三个问题：
 * - 这是什么：版本号 + 频道 + 来源 + 安装时间 + 能力指纹
 * - 谁在用：默认内核标记 + 占用实例数（卸载守卫的前台展示）
 * - 能做什么：校验 / 设为默认 / 卸载，占用或默认时按钮置灰并说明原因
 */
export function KernelCenterView() {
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
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  /** 当前下载进度（事件流推送）。`null` = 没有下载在进行。 */
  const [dlProg, setDlProg] = useState<KernelProgress | null>(null);
  /** 上一次进度采样（算实时速度用）：时间戳 + 已下载字节。 */
  const lastSample = useRef<{ at: number; downloaded: number } | null>(null);
  const [dlSpeed, setDlSpeed] = useState(0);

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

  // 订阅下载进度事件。后端下载全程持锁串行，同一时刻只有一个进度在流。
  useEffect(() => {
    let un: (() => void) | undefined;
    let alive = true;
    void (async () => {
      const bridge = await getBridge();
      if (!alive) return;
      un = await bridge.onKernelProgress((p) => {
        // 速度自己算：相邻回调的字节差 / 时间差（curl -# 不输出速度）。
        const now = Date.now();
        const prev = lastSample.current;
        if (p.stage === '下载中…' && prev && now > prev.at && p.downloaded >= prev.downloaded) {
          const instant = ((p.downloaded - prev.downloaded) / (now - prev.at)) * 1000;
          // 指数平滑，别让单次抖动把数字甩来甩去。
          setDlSpeed((s) => (s === 0 ? instant : s * 0.6 + instant * 0.4));
        }
        if (p.stage !== '下载中…') setDlSpeed(0);
        lastSample.current = { at: now, downloaded: p.downloaded };
        setDlProg(p);
      });
    })();
    return () => {
      alive = false;
      un?.();
    };
  }, []);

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
    setDlProg(null);
    try {
      const k = await api.downloadKernel({ version: v });
      setInfo(`已下载并安装 ${k.version}（${k.capability_count} 项能力）`);
      await refresh();
      await refreshRemote();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
      setBusyVersion(null);
      setDlProg(null);
    }
  }

  async function doVerify(v: string) {
    setBusy(true);
    setBusyVersion(v);
    setErr(null);
    setInfo(null);
    try {
      setVerify(await api.verifyKernel(v));
    } catch (e) {
      setErr(errorText(e));
      setVerify(null);
    } finally {
      setBusy(false);
      setBusyVersion(null);
    }
  }

  async function doSetDefault(v: string) {
    setBusy(true);
    setBusyVersion(v);
    setErr(null);
    setInfo(null);
    try {
      await api.setDefaultKernel(v);
      setInfo(`已把 ${v} 设为默认内核，新建实例将使用它`);
      await refresh();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
      setBusyVersion(null);
    }
  }

  async function doUninstall(v: string) {
    setBusy(true);
    setBusyVersion(v);
    setErr(null);
    setInfo(null);
    setConfirmRemove(null);
    try {
      await api.uninstallKernel(v);
      setInfo(`已卸载 ${v}`);
      await refresh();
      await refreshRemote();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
      setBusyVersion(null);
    }
  }

  const blocked = (k: KernelView): string | null => {
    if (k.used_by && k.used_by.length > 0) {
      return `被 ${k.used_by.length} 个实例占用（${k.used_by.join('、')}）`;
    }
    return null;
  };

  return (
    <main className="dash kernel-center">
      {err && <div className="banner banner-error">{err}</div>}
      {info && <div className="banner banner-info">{info}</div>}
      {verify && (
        <div className={`banner ${verify.ok ? 'banner-info' : 'banner-error'}`}>
          {verify.ok
            ? `${verify.version} 校验通过（core/cli 摘要与清单一致）`
            : `${verify.version} 校验失败（core_ok=${verify.core_ok} cli_ok=${verify.cli_ok}）`}
        </div>
      )}

      <div className="dash-cols">
        <div className="dash-scroll">
          <header className="dash-head">
            <h2>已安装内核</h2>
            <span className="dim small">{kernels.length} 个版本</span>
            <div className="flex-1" />
            <span className="dim small">实例在「编辑实例 → 内核版本」里选择；默认内核供新实例继承</span>
          </header>

          {kernels.length === 0 ? (
            <div className="panel pad dim">
              还没有内核。便携包 kernel 目录随包提供；也可以在下方在线下载或本地导入。
            </div>
          ) : (
            <section className="kcard-grid">
              {kernels.map((k) => {
                const block = blocked(k);
                const isDefault = k.is_default === true;
                return (
                  <article key={k.version} className={`kcard ${isDefault ? 'is-default' : ''}`}>
                    <header className="kcard-head">
                      <span className="kcard-ver mono">{k.version}</span>
                      {k.is_stable ? (
                        <span className="tag">stable</span>
                      ) : (
                        <span className="tag tag-warn">{k.channel}</span>
                      )}
                      {isDefault && <span className="tag tag-ok">默认</span>}
                      {k.modified && <span className="tag tag-warn">已改动</span>}
                      <div className="flex-1" />
                      <span className="dim small">{fmtDate(k.installed_at)} 安装</span>
                    </header>

                    <div className="kcard-meta mono dim small">
                      {k.origin} · {k.capability_count} 能力 · {k.os}/{k.arch}
                    </div>
                    <div className="kcard-path mono dim small" title={k.core_path}>
                      {k.core_path}
                    </div>

                    <div className="kcard-usage">
                      {isDefault ? (
                        <span className="dim small">新实例将继承此版本</span>
                      ) : (k.used_by?.length ?? 0) > 0 ? (
                        <span className="dim small">
                          {k.used_by!.length} 个实例使用：{k.used_by!.join('、')}
                        </span>
                      ) : (
                        <span className="dim small">暂无实例使用</span>
                      )}
                    </div>

                    <footer className="kcard-actions">
                      <button
                        className="ghost small"
                        disabled={busy}
                        onClick={() => void doVerify(k.version)}
                      >
                        {busyVersion === k.version ? '校验中…' : '校验'}
                      </button>
                      {!isDefault && (
                        <button
                          className="ghost small"
                          disabled={busy}
                          onClick={() => void doSetDefault(k.version)}
                          title="新建实例将默认使用这个版本"
                        >
                          设为默认
                        </button>
                      )}
                      {k.origin !== 'bundled' && (
                        <button
                          className="ghost small"
                          disabled={busy || block !== null || isDefault}
                          title={
                            isDefault
                              ? '默认内核不可卸载，先把默认切到其它版本'
                              : block
                                ? block
                                : '删除该版本目录（不可恢复）'
                          }
                          onClick={() => setConfirmRemove(k.version)}
                        >
                          卸载
                        </button>
                      )}
                    </footer>

                    {confirmRemove === k.version && (
                      <div className="kcard-confirm">
                        <span>确定卸载 {k.version}？目录将被删除，不可恢复。</span>
                        <div className="flex-1" />
                        <button className="ghost small" onClick={() => setConfirmRemove(null)}>
                          取消
                        </button>
                        <button
                          className="danger small"
                          disabled={busy}
                          onClick={() => void doUninstall(k.version)}
                        >
                          {busyVersion === k.version ? '卸载中…' : '确认卸载'}
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          )}

          <section className="panel pad kernel-sec">
            <div className="modal-sub-row">
              <h3 className="modal-sub">在线下载</h3>
              <button
                className="ghost small"
                onClick={() => void refreshRemote()}
                disabled={remoteLoading}
              >
                {remoteLoading ? '刷新中…' : '刷新列表'}
              </button>
            </div>
            {dlProg && (
              <div className="dl-progress">
                <div className="dl-progress-row">
                  <span className="mono">
                    {busyVersion ?? ''} · {dlProg.stage}
                  </span>
                  <span className="mono dim small">
                    {dlProg.total > 0 ? `${fmtSize(dlProg.downloaded)} / ${fmtSize(dlProg.total)}` : ''}
                    {dlSpeed > 0 ? ` · ${fmtSize(dlSpeed)}/s` : ''}
                  </span>
                </div>
                <div className="dl-bar">
                  <div
                    className="dl-bar-fill"
                    style={{
                      width: `${Math.min(
                        100,
                        dlProg.total > 0
                          ? (dlProg.downloaded / dlProg.total) * 100
                          : dlProg.percent,
                      )}%`,
                    }}
                  />
                </div>
                <div className="dl-progress-pct mono dim small">
                  {dlProg.percent > 0 ? `${dlProg.percent.toFixed(1)}%` : ''}
                </div>
              </div>
            )}
            {remoteErr ? (
              <div className="banner banner-error">
                {remoteErr}
                <div className="dim small">查网络后点「刷新列表」；也可以直接用下方本地导入。</div>
              </div>
            ) : remoteLoading && remote.length === 0 ? (
              <p className="dim">正在拉取 EasyTier Releases…</p>
            ) : remote.length === 0 ? (
              <p className="dim">暂无可用版本。</p>
            ) : (
              <ul className="kernel-list">
                {remote.map((r) => {
                  const installed = kernels.some((k) => k.version === r.version);
                  const newer = !installed && r.channel === 'stable';
                  return (
                    <li key={r.version} className="kernel-item">
                      <div>
                        <div className="kernel-ver">
                          {r.version}
                          {r.channel === 'stable' ? (
                            <span className="tag">stable</span>
                          ) : (
                            <span className="tag tag-warn">{r.channel}</span>
                          )}
                          {installed && <span className="tag">已安装</span>}
                          {newer && <span className="tag tag-ok">可安装</span>}
                          <span className="dim small">
                            {fmtDate(r.published_at)} · {fmtSize(r.asset_size)}
                          </span>
                        </div>
                        <div className="mono dim small">{r.asset_name}</div>
                      </div>
                      <button
                        className={installed ? 'ghost small' : 'small'}
                        disabled={busy}
                        onClick={() => void doDownload(r.version)}
                      >
                        {busyVersion === r.version ? '下载中…' : installed ? '重新下载' : '下载'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="panel pad kernel-sec">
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
      </div>
    </main>
  );
}
