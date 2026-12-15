import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { api, errorText, getBridge } from '../api';
import { formatBytes } from '../format';
import { useFocusTrap } from '../lib/focus';
import type { KernelProgress, KernelView, RemoteKernelView, VerifyView } from '../types';
import { CloseGlyph, FieldMark } from './icons';

export interface FieldKernelCenterProps {
  open: boolean;
  onClose: () => void;
  notify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

type KernelAction = 'verify' | 'default' | 'uninstall' | 'download' | 'import';

interface BusyAction {
  kind: KernelAction;
  version?: string;
}

function formatDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toISOString().slice(0, 10);
}

function originLabel(origin: string): string {
  if (origin === 'bundled') return '随包';
  if (origin === 'downloaded') return '下载';
  if (origin === 'local') return '本地';
  return origin;
}

/**
 * 内核中心：多版本安装、校验、默认切换与卸载。
 *
 * 下载进度走独立事件通道；后端下载全程持锁串行，同一时刻只有一个进度流。
 */
export function FieldKernelCenter({ open, onClose, notify }: FieldKernelCenterProps) {
  const [kernels, setKernels] = useState<KernelView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [remote, setRemote] = useState<RemoteKernelView[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteErr, setRemoteErr] = useState<string | null>(null);
  const [verify, setVerify] = useState<VerifyView | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [busy, setBusy] = useState<BusyAction | null>(null);
  const [importVersion, setImportVersion] = useState('2.6.4');
  const [corePath, setCorePath] = useState('');
  const [cliPath, setCliPath] = useState('');
  const [dlProg, setDlProg] = useState<KernelProgress | null>(null);
  const [dlVersion, setDlVersion] = useState<string | null>(null);
  const [dlSpeed, setDlSpeed] = useState(0);
  const lastSample = useRef<{ at: number; downloaded: number } | null>(null);
  const dlClearTimer = useRef<number | undefined>(undefined);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, open, { onEscape: onClose, initialFocusRef: closeRef });

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setKernels(await api.kernels());
      setError(null);
    } catch (nextError) {
      setError(errorText(nextError));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshRemote = useCallback(async () => {
    setRemoteLoading(true);
    setRemoteErr(null);
    try {
      setRemote(await api.remoteKernels());
    } catch (nextError) {
      setRemoteErr(errorText(nextError));
      setRemote([]);
    } finally {
      setRemoteLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setVerify(null);
    setConfirmRemove(null);
    setDlProg(null);
    setDlSpeed(0);
    lastSample.current = null;
    if (dlClearTimer.current !== undefined) {
      window.clearTimeout(dlClearTimer.current);
      dlClearTimer.current = undefined;
    }
    void refresh();
    void refreshRemote();
  }, [open, refresh, refreshRemote]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    void (async () => {
      try {
        const bridge = await getBridge();
        if (!alive) return;
        unsubscribe = await bridge.onKernelProgress((progress) => {
          const now = Date.now();
          const previous = lastSample.current;
          if (
            progress.stage === '下载中…' &&
            previous &&
            now > previous.at &&
            progress.downloaded >= previous.downloaded
          ) {
            const instant = ((progress.downloaded - previous.downloaded) / (now - previous.at)) * 1000;
            setDlSpeed((speed) => (speed === 0 ? instant : speed * 0.6 + instant * 0.4));
          }
          if (progress.stage !== '下载中…') setDlSpeed(0);
          lastSample.current = { at: now, downloaded: progress.downloaded };
          setDlProg(progress);
          // 后端不再发事件后把进度条收掉；真实下载完成和 mock 的尾事件都走这里。
          if (dlClearTimer.current !== undefined) window.clearTimeout(dlClearTimer.current);
          dlClearTimer.current = window.setTimeout(() => {
            setDlProg(null);
            setDlSpeed(0);
            dlClearTimer.current = undefined;
          }, 2_500);
        });
      } catch {
        /* 进度条不是关键路径，订阅失败不影响下载结果 */
      }
    })();
    return () => {
      alive = false;
      unsubscribe?.();
      if (dlClearTimer.current !== undefined) {
        window.clearTimeout(dlClearTimer.current);
        dlClearTimer.current = undefined;
      }
    };
  }, [open]);

  if (!open) return null;

  const anyBusy = busy !== null;
  const isBusy = (kind: KernelAction, version?: string) =>
    busy?.kind === kind && busy.version === version;
  const defaultVersion = kernels.find((kernel) => kernel.is_default)?.version ?? '—';
  const usedCount = kernels.reduce((total, kernel) => total + (kernel.used_by?.length ?? 0), 0);

  const blocked = (kernel: KernelView): string | null => {
    if (kernel.used_by && kernel.used_by.length > 0) {
      return `被 ${kernel.used_by.length} 个实例占用（${kernel.used_by.join('、')}）`;
    }
    return null;
  };

  const verifyKernel = async (version: string) => {
    setBusy({ kind: 'verify', version });
    setVerify(null);
    try {
      setVerify(await api.verifyKernel(version));
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusy(null);
    }
  };

  const setDefault = async (version: string) => {
    setBusy({ kind: 'default', version });
    try {
      await api.setDefaultKernel(version);
      await refresh();
      notify(`已把 ${version} 设为默认内核`, 'success');
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusy(null);
    }
  };

  const uninstall = async (version: string) => {
    setConfirmRemove(null);
    setVerify(null);
    setBusy({ kind: 'uninstall', version });
    try {
      await api.uninstallKernel(version);
      await Promise.all([refresh(), refreshRemote()]);
      notify(`已卸载 ${version}`, 'success');
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusy(null);
    }
  };

  const download = async (version: string) => {
    setBusy({ kind: 'download', version });
    if (dlClearTimer.current !== undefined) {
      window.clearTimeout(dlClearTimer.current);
      dlClearTimer.current = undefined;
    }
    setDlProg(null);
    setDlVersion(version);
    setDlSpeed(0);
    lastSample.current = null;
    try {
      const kernel = await api.downloadKernel({ version });
      await Promise.all([refresh(), refreshRemote()]);
      notify(`已下载并安装 ${kernel.version}`, 'success');
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusy(null);
      setDlProg(null);
      setDlSpeed(0);
      lastSample.current = null;
    }
  };

  const doImport = async () => {
    const version = importVersion.trim();
    const core = corePath.trim();
    const cli = cliPath.trim();
    if (!version || !core || !cli) return;
    setBusy({ kind: 'import' });
    try {
      const kernel = await api.importKernel({ version, corePath: core, cliPath: cli });
      await Promise.all([refresh(), refreshRemote()]);
      notify(`已导入 ${kernel.version}`, 'success');
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusy(null);
    }
  };

  const progressPercent = dlProg
    ? Math.min(
        100,
        dlProg.total > 0 ? (dlProg.downloaded / dlProg.total) * 100 : dlProg.percent,
      )
    : 0;

  return (
    <>
      <div
        className="f3-scrim f3-scrim--sheet is-open"
        aria-hidden="true"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      />
      <div
        ref={panelRef}
        className="f3-workspace f3-kernels is-open"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="f3-workspace__head">
          <div style={{ minWidth: 0 }}>
            <div className="f3-workspace__eyebrow">
              <FieldMark size={16} className="f3-brand-mark" />
              内核
            </div>
            <h2 className="f3-workspace__title" id={titleId}>
              内核中心
            </h2>
            <p className="f3-workspace__sub">
              {kernels.length} 个版本 · 默认 {defaultVersion}
            </p>
          </div>
          <div className="f3-workspace__head-actions">
            <button
              type="button"
              className="f3-ws-btn"
              disabled={anyBusy || loading || remoteLoading}
              onClick={() => {
                void refresh();
                void refreshRemote();
              }}
            >
              {loading || remoteLoading ? '刷新中…' : '刷新'}
            </button>
            <button
              ref={closeRef}
              type="button"
              className="f3-icon-close"
              aria-label="关闭内核中心"
              onClick={onClose}
            >
              <CloseGlyph />
            </button>
          </div>
        </header>

        <div className="f3-workspace__body">
          <div className="f3-workspace__inner">
            <div className="f3-ws-stats">
              <div className="f3-ws-stat">
                <b>{kernels.length}</b>
                <span>已安装版本</span>
              </div>
              <div className="f3-ws-stat">
                <b>{defaultVersion}</b>
                <span>默认内核</span>
              </div>
              <div className="f3-ws-stat">
                <b>{remote.length}</b>
                <span>在线可下载</span>
              </div>
              <div className="f3-ws-stat">
                <b>{usedCount}</b>
                <span>实例引用</span>
              </div>
            </div>

            <section className="f3-ws-section">
              <div className="f3-ws-section__head">
                <div>
                  <h3 className="f3-ws-section__title">已安装内核</h3>
                  <div className="f3-ws-section__hint">
                    默认内核供新实例继承；实例级内核在「编辑配置」里选择。
                  </div>
                </div>
              </div>

              {error ? <div className="f3-ws-note f3-ws-note--danger">{error}</div> : null}

              {verify ? (
                <div
                  className={`f3-kernels__verify${verify.ok ? ' is-ok' : ' is-bad'}`}
                  role="status"
                >
                  <b>{verify.ok ? '校验通过' : '校验失败'}</b>
                  <span>
                    {verify.version} · core {verify.core_ok ? '一致' : '不一致'} · cli{' '}
                    {verify.cli_ok ? '一致' : '不一致'}
                  </span>
                </div>
              ) : null}

              {loading && kernels.length === 0 ? (
                <div className="f3-ws-empty">正在读取内核…</div>
              ) : kernels.length === 0 ? (
                <div className="f3-ws-empty">
                  还没有内核。便携包 kernel 目录随包提供，也可以在下面在线下载或本地导入。
                </div>
              ) : (
                <div className="f3-kernels__grid">
                  {kernels.map((kernel) => {
                    const isDefault = kernel.is_default === true;
                    const usage = blocked(kernel);
                    const canUninstall = kernel.origin !== 'bundled';
                    const uninstallTitle = isDefault
                      ? '默认内核不可卸载，先把默认切到其它版本'
                      : usage ?? '删除该版本目录（不可恢复）';
                    return (
                      <article
                        key={kernel.version}
                        className={`f3-kernel-card${isDefault ? ' is-default' : ''}`}
                      >
                        <header className="f3-kernel-card__head">
                          <div className="f3-kernel-card__title">
                            <b className="f3-mono">{kernel.version}</b>
                            <span
                              className={`f3-ws-badge${
                                kernel.is_stable ? ' f3-ws-badge--teal' : ' f3-ws-badge--warning'
                              }`}
                            >
                              {kernel.is_stable ? 'stable' : kernel.channel}
                            </span>
                            {isDefault ? (
                              <span className="f3-ws-badge f3-ws-badge--accent">默认</span>
                            ) : null}
                            {kernel.modified ? (
                              <span className="f3-ws-badge f3-ws-badge--warning">已改动</span>
                            ) : null}
                          </div>
                          <span className="f3-form-help">{formatDay(kernel.installed_at)}</span>
                        </header>

                        <div className="f3-kernel-card__meta">
                          {originLabel(kernel.origin)} · {kernel.capability_count} 能力 ·{' '}
                          {kernel.os}/{kernel.arch}
                        </div>
                        <div className="f3-kernel-card__path f3-mono" title={kernel.core_path}>
                          {kernel.core_path}
                        </div>
                        <div className="f3-kernel-card__usage">
                          {isDefault
                            ? '新实例将继承此版本'
                            : (kernel.used_by?.length ?? 0) > 0
                              ? `${kernel.used_by!.length} 个实例使用：${kernel.used_by!.join('、')}`
                              : '暂无实例使用'}
                        </div>

                        <footer className="f3-kernel-card__actions">
                          <button
                            type="button"
                            className="f3-ws-btn"
                            disabled={anyBusy}
                            onClick={() => void verifyKernel(kernel.version)}
                          >
                            {isBusy('verify', kernel.version) ? '校验中…' : '校验'}
                          </button>
                          {!isDefault ? (
                            <button
                              type="button"
                              className="f3-ws-btn"
                              disabled={anyBusy}
                              title="新建实例将默认使用这个版本"
                              onClick={() => void setDefault(kernel.version)}
                            >
                              {isBusy('default', kernel.version) ? '切换中…' : '设为默认'}
                            </button>
                          ) : null}
                          {canUninstall ? (
                            <button
                              type="button"
                              className="f3-ws-btn f3-ws-btn--danger"
                              disabled={anyBusy || usage !== null || isDefault}
                              title={uninstallTitle}
                              onClick={() => setConfirmRemove(kernel.version)}
                            >
                              {isBusy('uninstall', kernel.version) ? '卸载中…' : '卸载'}
                            </button>
                          ) : null}
                        </footer>

                        {confirmRemove === kernel.version ? (
                          <div className="f3-kernel-card__confirm">
                            <span>确定卸载 {kernel.version}？目录将被删除，不可恢复。</span>
                            <div className="f3-kernel-card__confirm-actions">
                              <button
                                type="button"
                                className="f3-ws-btn"
                                disabled={anyBusy}
                                onClick={() => setConfirmRemove(null)}
                              >
                                取消
                              </button>
                              <button
                                type="button"
                                className="f3-ws-btn f3-ws-btn--danger"
                                disabled={anyBusy}
                                onClick={() => void uninstall(kernel.version)}
                              >
                                {isBusy('uninstall', kernel.version) ? '卸载中…' : '确认卸载'}
                              </button>
                            </div>
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="f3-ws-section">
              <div className="f3-ws-section__head">
                <div>
                  <h3 className="f3-ws-section__title">在线下载</h3>
                  <div className="f3-ws-section__hint">
                    从 EasyTier Releases 拉取；已安装的版本可以重新下载覆盖。
                  </div>
                </div>
                <button
                  type="button"
                  className="f3-ws-btn"
                  disabled={remoteLoading || anyBusy}
                  onClick={() => void refreshRemote()}
                >
                  {remoteLoading ? '刷新中…' : '刷新列表'}
                </button>
              </div>

              {dlProg ? (
                <div className="f3-kernels__dl">
                  <div className="f3-kernels__dl-head">
                    <b className="f3-mono">
                      {dlVersion ?? '内核'} · {dlProg.stage}
                    </b>
                    <span className="f3-mono">
                      {dlProg.total > 0
                        ? `${formatBytes(dlProg.downloaded)} / ${formatBytes(dlProg.total)}`
                        : ''}
                      {dlSpeed > 0 ? ` · ${formatBytes(dlSpeed)}/s` : ''}
                    </span>
                  </div>
                  <div className="f3-kernels__dl-bar">
                    <div style={{ width: `${progressPercent}%` }} />
                  </div>
                  <div className="f3-kernels__dl-pct f3-mono">
                    {dlProg.percent > 0 ? `${dlProg.percent.toFixed(1)}%` : ''}
                  </div>
                </div>
              ) : null}

              {remoteErr ? (
                <div className="f3-ws-note f3-ws-note--warning">
                  <strong>{remoteErr}</strong>
                  <div style={{ marginTop: 4 }}>
                    检查网络后点「刷新列表」；也可以直接用下面的本地导入。
                  </div>
                </div>
              ) : remoteLoading && remote.length === 0 ? (
                <div className="f3-ws-empty">正在拉取 EasyTier Releases…</div>
              ) : remote.length === 0 ? (
                <div className="f3-ws-empty">暂无可用版本。</div>
              ) : (
                <div className="f3-kernels__remote">
                  {remote.map((item) => {
                    const installed = kernels.some((kernel) => kernel.version === item.version);
                    return (
                      <div key={item.version} className="f3-kernels__remote-row">
                        <div className="f3-kernels__remote-main">
                          <div className="f3-kernels__remote-title">
                            <b className="f3-mono">{item.version}</b>
                            <span
                              className={`f3-ws-badge${
                                item.channel === 'stable'
                                  ? ' f3-ws-badge--teal'
                                  : ' f3-ws-badge--warning'
                              }`}
                            >
                              {item.channel}
                            </span>
                            {installed ? <span className="f3-ws-badge">已安装</span> : null}
                            {!installed && item.channel === 'stable' ? (
                              <span className="f3-ws-badge f3-ws-badge--accent">可安装</span>
                            ) : null}
                            <span className="f3-form-help">
                              {formatDay(item.published_at)} · {formatBytes(item.asset_size)}
                            </span>
                          </div>
                          <div className="f3-kernels__remote-meta f3-mono" title={item.asset_name}>
                            {item.asset_name}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="f3-ws-btn"
                          disabled={anyBusy}
                          onClick={() => void download(item.version)}
                        >
                          {isBusy('download', item.version)
                            ? '下载中…'
                            : installed
                              ? '重新下载'
                              : '下载'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="f3-ws-section">
              <div className="f3-ws-section__head">
                <div>
                  <h3 className="f3-ws-section__title">本地导入</h3>
                  <div className="f3-ws-section__hint">
                    填 core-cli 的绝对路径；暂不提供文件选择器。
                  </div>
                </div>
              </div>

              <form
                className="f3-ws-form f3-kernels__form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void doImport();
                }}
              >
                <label className="f3-ws-field f3-ws-field--wide">
                  <span>版本号 *</span>
                  <input
                    className="f3-ws-input f3-mono"
                    value={importVersion}
                    placeholder="2.6.4"
                    onChange={(event) => setImportVersion(event.target.value)}
                    disabled={anyBusy}
                  />
                </label>
                <label className="f3-ws-field f3-ws-field--wide">
                  <span>core 可执行文件 *</span>
                  <input
                    className="f3-ws-input f3-mono"
                    value={corePath}
                    placeholder="D:\tools\easytier\easytier-core.exe"
                    onChange={(event) => setCorePath(event.target.value)}
                    disabled={anyBusy}
                  />
                </label>
                <label className="f3-ws-field f3-ws-field--wide">
                  <span>cli 可执行文件 *</span>
                  <input
                    className="f3-ws-input f3-mono"
                    value={cliPath}
                    placeholder="D:\tools\easytier\easytier-cli.exe"
                    onChange={(event) => setCliPath(event.target.value)}
                    disabled={anyBusy}
                  />
                </label>
                <div className="f3-kernels__form-actions">
                  <button
                    type="submit"
                    className="f3-primary"
                    disabled={
                      anyBusy ||
                      !importVersion.trim() ||
                      !corePath.trim() ||
                      !cliPath.trim()
                    }
                  >
                    {isBusy('import') ? '导入中…' : '导入'}
                  </button>
                </div>
              </form>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}