import { useEffect, useId, useRef, useState } from 'react';

import {
  api,
  checkForUpdate,
  errorCode,
  errorText,
  installUpdate,
  openReleasesPage,
  updaterEnabled,
} from '../api';
import { copyText } from '../lib/clipboard';
import { useFocusTrap } from '../lib/focus';
import type {
  DashboardInstance,
  DiagnosticsView,
  KernelView,
  NetworkView,
  ServerView,
  SettingsView,
  SystemView,
  UpdateSettingsInput,
} from '../types';
import type { ThemeController } from '../theme';
import { CloseGlyph, FieldMark } from './icons';

type Section = 'general' | 'network' | 'kernel' | 'servers' | 'appearance' | 'about';

const SECTIONS: { id: Section; label: string }[] = [
  { id: 'general', label: '通用' },
  { id: 'network', label: '网络' },
  { id: 'kernel', label: '内核' },
  { id: 'servers', label: '地址簿' },
  { id: 'appearance', label: '外观' },
  { id: 'about', label: '关于' },
];

type UpdateCheck =
  | { kind: 'found'; version: string; notes: string; at: string }
  | { kind: 'latest'; at: string }
  | { kind: 'installed'; version?: string; at: string }
  | { kind: 'error'; text: string; at: string };

function nowHm(): string {
  return new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

const SECRET_STRENGTH_LABEL: Record<string, string> = {
  os_protected: '系统凭据保护',
  dpapi: 'Windows DPAPI',
  keyring: '系统钥匙串',
  file_0600: '仅当前用户可读',
  plaintext: '未加密（不推荐）',
};

function secretStrengthLabel(value: string | undefined): string {
  if (!value) return '未知';
  return SECRET_STRENGTH_LABEL[value] ?? value;
}

export interface FieldSettingsProps {
  open: boolean;
  onClose: () => void;
  network: NetworkView | null;
  instances: DashboardInstance[];
  primary: DashboardInstance | null;
  theme: ThemeController;
  onOpenWorkspace: () => void;
  onOpenKernelCenter: () => void;
  onQuit: () => void;
  onLegacy: () => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function FieldSettings({
  open,
  onClose,
  network,
  instances,
  primary,
  theme,
  onOpenWorkspace,
  onOpenKernelCenter,
  onQuit,
  onLegacy,
  onNotify,
}: FieldSettingsProps) {
  const [section, setSection] = useState<Section>('general');
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [draft, setDraft] = useState<SettingsView | null>(null);
  const [system, setSystem] = useState<SystemView | null>(null);
  const [kernels, setKernels] = useState<KernelView[]>([]);
  const [servers, setServers] = useState<ServerView[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveBusy, setSaveBusy] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [diag, setDiag] = useState<DiagnosticsView | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [updaterOn, setUpdaterOn] = useState(false);
  const [updBusy, setUpdBusy] = useState(false);
  const [upd, setUpd] = useState<UpdateCheck | null>(null);
  /** 服务器节点：undefined 隐藏表单，null 新增，string 编辑对应 id。 */
  const [serverEditing, setServerEditing] = useState<string | null | undefined>(undefined);
  const [serverName, setServerName] = useState('');
  const [serverAddr, setServerAddr] = useState('');
  const [serverNote, setServerNote] = useState('');
  const [serverBusy, setServerBusy] = useState(false);
  const [serverRemoving, setServerRemoving] = useState<string | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  /** 地址簿可达性：id -> 结果；没探测到的不显示状态。 */
  const [probe, setProbe] = useState<Record<string, { ok: boolean; ms: number }>>({});
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const serverNameRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, open, { onEscape: onClose, initialFocusRef: closeRef });

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setLoading(true);
    setError(null);
    setServerEditing(undefined);
    setServerError(null);
    void Promise.all([api.settings(), api.systemInfo(), api.kernels(), api.listServers()])
      .then(([nextSettings, nextSystem, nextKernels, nextServers]) => {
        if (!alive) return;
        setSettings(nextSettings);
        setDraft(nextSettings);
        setSystem(nextSystem);
        setKernels(nextKernels);
        setServers(nextServers);
        setSaveMsg(null);
        setDiag(null);
      })
      .catch((nextError) => {
        if (alive) setError(errorText(nextError));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void updaterEnabled()
      .then((enabled) => {
        if (alive) setUpdaterOn(enabled);
      })
      .catch(() => {
        if (alive) setUpdaterOn(false);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  // 只对 tcp:// 地址做建连探测；其它协议不显示状态，避免制造「离线」假象。
  useEffect(() => {
    if (!open || section !== 'servers' || servers.length === 0) return;
    let alive = true;
    const targets = servers
      .map((server) => {
        const match = /^tcp:\/\/([^:/]+):(\d+)/.exec(server.addr.trim());
        return match ? { id: server.id, host: match[1], port: Number(match[2]) } : null;
      })
      .filter((target): target is { id: string; host: string; port: number } => target !== null);
    if (targets.length === 0) return;
    const run = () => {
      void api
        .probeEndpoints(targets)
        .then((list) => {
          if (!alive) return;
          const next: Record<string, { ok: boolean; ms: number }> = {};
          for (const item of list) next[item.id] = { ok: item.ok, ms: item.latency_ms };
          setProbe(next);
        })
        .catch(() => {
          /* 探测失败不影响地址簿本身 */
        });
    };
    run();
    const timer = window.setInterval(run, 20_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [open, section, servers]);

  if (!open) return null;

  const running = instances.filter((instance) => instance.state === 'running').length;
  const version = system?.app_version ?? settings?.app_version ?? '—';
  const dirty = Boolean(
    draft &&
      settings &&
      (draft.auto_start !== settings.auto_start ||
        draft.resume_on_launch !== settings.resume_on_launch ||
        draft.log_retain_days !== settings.log_retain_days),
  );
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const webview = ua.match(/Edg\/([\d.]+)/)?.[1] ?? '未知';
  const winNt = ua.match(/Windows NT ([\d.]+)/)?.[1] ?? '未知';

  const copyAddress = async (value: string) => {
    const ok = await copyText(value);
    onNotify(ok ? '地址已复制' : '复制失败，请手动选择', ok ? 'success' : 'error');
  };

  const setDraftField = <K extends keyof SettingsView>(key: K, value: SettingsView[K]) => {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
    setSaveMsg(null);
  };

  const saveSettings = async () => {
    if (!draft || !settings || !dirty) return;
    setSaveBusy(true);
    setSaveMsg(null);
    try {
      const input: UpdateSettingsInput = {};
      if (draft.auto_start !== settings.auto_start) input.autoStart = draft.auto_start;
      if (draft.resume_on_launch !== settings.resume_on_launch) {
        input.resumeOnLaunch = draft.resume_on_launch;
      }
      if (draft.log_retain_days !== settings.log_retain_days) {
        input.logRetainDays = draft.log_retain_days;
      }
      const next = await api.updateSettings(input);
      setSettings(next);
      setDraft(next);
      setSaveMsg({ kind: 'ok', text: '设置已保存' });
      onNotify('设置已保存', 'success');
    } catch (nextError) {
      // 开机自启写注册表失败时，把开关拨回保存前的状态，别让用户以为已经生效。
      if (errorCode(nextError) === 'B1007') {
        setDraft((current) =>
          current ? { ...current, auto_start: settings.auto_start } : current,
        );
      }
      setSaveMsg({ kind: 'err', text: errorText(nextError) });
    } finally {
      setSaveBusy(false);
    }
  };

  const checkUpd = async () => {
    setUpdBusy(true);
    try {
      const found = await checkForUpdate();
      setUpd(
        found
          ? { kind: 'found', version: found.version, notes: found.notes, at: nowHm() }
          : { kind: 'latest', at: nowHm() },
      );
    } catch (nextError) {
      setUpd({ kind: 'error', text: errorText(nextError), at: nowHm() });
    } finally {
      setUpdBusy(false);
    }
  };

  const applyUpd = async () => {
    setUpdBusy(true);
    try {
      await installUpdate();
      setUpd({
        kind: 'installed',
        version: upd?.kind === 'found' ? upd.version : undefined,
        at: nowHm(),
      });
    } catch (nextError) {
      setUpd({ kind: 'error', text: errorText(nextError), at: nowHm() });
    } finally {
      setUpdBusy(false);
    }
  };

  const exportDiagnostics = async () => {
    setDiagBusy(true);
    try {
      setDiag(await api.exportDiagnostics());
      onNotify('诊断包已导出', 'success');
    } catch (nextError) {
      onNotify(errorText(nextError), 'error');
    } finally {
      setDiagBusy(false);
    }
  };

  const openFolder = async (which: 'logs' | 'diagnostics') => {
    try {
      await (which === 'logs' ? api.openLogsDir() : api.openDiagnosticsDir());
    } catch (nextError) {
      onNotify(errorText(nextError), 'error');
    }
  };

  const startAddServer = () => {
    setServerEditing(null);
    setServerName('');
    setServerAddr('');
    setServerNote('');
    setServerError(null);
    window.setTimeout(() => serverNameRef.current?.focus(), 0);
  };

  const startEditServer = (server: ServerView) => {
    setServerEditing(server.id);
    setServerName(server.name);
    setServerAddr(server.addr);
    setServerNote(server.note);
    setServerError(null);
    window.setTimeout(() => serverNameRef.current?.focus(), 0);
  };

  const cancelServerForm = () => {
    if (serverBusy) return;
    setServerEditing(undefined);
    setServerName('');
    setServerAddr('');
    setServerNote('');
    setServerError(null);
  };

  const saveServer = async () => {
    if (serverEditing === undefined || serverBusy) return;
    const name = serverName.trim();
    const addr = serverAddr.trim();
    const note = serverNote.trim();
    if (!name || !addr) return;
    setServerBusy(true);
    setServerError(null);
    try {
      const input = { name, addr, note };
      let next = servers;
      if (serverEditing === null) {
        next = await api.addServer(input);
        onNotify(`已添加「${name}」`, 'success');
      } else {
        next = await api.updateServer(serverEditing, input);
        onNotify(`已更新「${name}」`, 'success');
      }
      setServers(next);
      setServerEditing(undefined);
      setServerName('');
      setServerAddr('');
      setServerNote('');
    } catch (nextError) {
      setServerError(errorText(nextError));
    } finally {
      setServerBusy(false);
    }
  };

  const removeServer = async (server: ServerView) => {
    if (serverRemoving !== null) return;
    if (
      !window.confirm(
        `删除服务器「${server.name}」？\n\n已填进实例里的地址不受影响。`,
      )
    ) {
      return;
    }
    setServerRemoving(server.id);
    setServerError(null);
    try {
      setServers(await api.removeServer(server.id));
      if (serverEditing === server.id) setServerEditing(undefined);
      onNotify(`已删除「${server.name}」`, 'info');
    } catch (nextError) {
      setServerError(errorText(nextError));
    } finally {
      setServerRemoving(null);
    }
  };

  const renderContent = () => {
    if (loading && !settings && !system) {
      return <p className="f3-settings__empty">正在读取本机设置…</p>;
    }
    if (error) {
      return <p className="f3-settings__empty f3-danger">{error}</p>;
    }
    if (section === 'general') {
      return (
        <>
          <div className="f3-settings__head">
            <div>
              <h2 className="f3-settings__title" id={titleId}>
                通用
              </h2>
              <p className="f3-settings__sub">启动、日志、更新与诊断。</p>
            </div>
            <button
              ref={closeRef}
              type="button"
              className="f3-icon-close"
              aria-label="关闭设置"
              onClick={onClose}
            >
              <CloseGlyph />
            </button>
          </div>

          <section className="f3-settings__group">
            <h3 className="f3-settings__group-title">启动与恢复</h3>
            <label className="f3-form-row f3-toggle-row">
              <div>
                <div className="f3-form-label">开机时自动启动 BinTier</div>
                <div className="f3-form-help">登录 Windows 后自动打开。</div>
              </div>
              <input
                type="checkbox"
                className="f3-switch"
                checked={draft?.auto_start ?? false}
                disabled={!draft || saveBusy}
                onChange={(event) => setDraftField('auto_start', event.target.checked)}
              />
            </label>
            <label className="f3-form-row f3-toggle-row">
              <div>
                <div className="f3-form-label">启动时恢复上次运行的实例</div>
                <div className="f3-form-help">
                  退出前记下正在运行的实例，下次打开时自动拉起；失败会留在列表里提示。
                </div>
              </div>
              <input
                type="checkbox"
                className="f3-switch"
                checked={draft?.resume_on_launch ?? false}
                disabled={!draft || saveBusy}
                onChange={(event) => setDraftField('resume_on_launch', event.target.checked)}
              />
            </label>
          </section>

          <section className="f3-settings__group">
            <h3 className="f3-settings__group-title">日志</h3>
            <div className="f3-form-row">
              <div>
                <div className="f3-form-label">保留最近几天的内核日志</div>
                <div className="f3-form-help">
                  超过天数的 core-*.log 会在启动时清理；最少保留 1 天。
                </div>
              </div>
              <div className="f3-days">
                <input
                  className="f3-text-input f3-days-input"
                  inputMode="numeric"
                  value={draft ? String(draft.log_retain_days) : ''}
                  disabled={!draft || saveBusy}
                  onChange={(event) => {
                    const parsed = Number(event.target.value.replace(/\D/g, ''));
                    setDraftField(
                      'log_retain_days',
                      Number.isFinite(parsed) ? Math.max(1, Math.min(365, parsed)) : 1,
                    );
                  }}
                />
                <span className="f3-form-help">天</span>
              </div>
            </div>
            <p className="f3-note">
              只清理 BinTier 自己生成的日志；手工放进数据目录的文件不会被删除。
            </p>
          </section>

          <div className="f3-settings__actions">
            <button
              type="button"
              className="f3-primary"
              disabled={!dirty || saveBusy}
              onClick={() => void saveSettings()}
            >
              {saveBusy ? '保存中…' : dirty ? '保存设置' : '已保存'}
            </button>
            {saveMsg ? (
              <span
                className={`f3-settings__msg${saveMsg.kind === 'err' ? ' is-error' : ''}`}
                role="status"
              >
                {saveMsg.text}
              </span>
            ) : null}
          </div>

          <section className="f3-settings__group">
            <h3 className="f3-settings__group-title">更新</h3>
            <div className="f3-form-row">
              <div>
                <div className="f3-form-label">当前版本 v{version}</div>
                <div className="f3-form-help">
                  同时查询 GitHub 与 Gitee 的更新清单，哪边新版用哪边。
                </div>
              </div>
              <div className="f3-settings__actions f3-settings__actions--inline">
                {updaterOn ? (
                  <button
                    type="button"
                    className="f3-secondary"
                    disabled={updBusy}
                    onClick={() => void checkUpd()}
                  >
                    {updBusy ? '检查中…' : '检查更新'}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="f3-ghost"
                  onClick={() => {
                    void openReleasesPage().catch((nextError: unknown) =>
                      onNotify(errorText(nextError), 'error'),
                    );
                  }}
                >
                  打开发布页
                </button>
              </div>
            </div>
            {upd ? (
              <div className={`f3-update-card is-${upd.kind}`} role="status">
                <div className="f3-update-card__main">
                  <b>
                    {upd.kind === 'found' && `发现新版本 v${upd.version}`}
                    {upd.kind === 'latest' && '已是最新版本'}
                    {upd.kind === 'installed' && `v${upd.version ?? ''} 已下载安装`}
                    {upd.kind === 'error' && '检查更新失败'}
                  </b>
                  <span>
                    {upd.kind === 'found' && `当前 v${version} · ${upd.at} 检查`}
                    {upd.kind === 'latest' && `当前 v${version} · ${upd.at} 检查`}
                    {upd.kind === 'installed' && '关掉 BinTier 再打开，就是新版本了'}
                    {upd.kind === 'error' && `${upd.text} · ${upd.at}`}
                  </span>
                  {upd.kind === 'found' && upd.notes ? (
                    <p className="f3-update-card__notes">{upd.notes}</p>
                  ) : null}
                </div>
                {upd.kind === 'found' ? (
                  <button
                    type="button"
                    className="f3-primary"
                    disabled={updBusy}
                    onClick={() => void applyUpd()}
                  >
                    {updBusy ? '正在下载…' : `立即更新到 v${upd.version}`}
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>

          <section className="f3-settings__group">
            <h3 className="f3-settings__group-title">诊断</h3>
            <div className="f3-form-row">
              <div>
                <div className="f3-form-label">导出诊断包</div>
                <div className="f3-form-help">
                  配置摘要、实例状态、最近事件与日志尾部，打包成 zip；不含任何密钥。
                </div>
              </div>
              <div className="f3-settings__actions f3-settings__actions--inline">
                <button
                  type="button"
                  className="f3-ghost"
                  onClick={() => void openFolder('logs')}
                >
                  打开应用日志
                </button>
                <button
                  type="button"
                  className="f3-ghost"
                  onClick={() => void openFolder('diagnostics')}
                >
                  打开诊断目录
                </button>
                <button
                  type="button"
                  className="f3-secondary"
                  disabled={diagBusy}
                  onClick={() => void exportDiagnostics()}
                >
                  {diagBusy ? '导出中…' : '导出诊断包'}
                </button>
              </div>
            </div>
            {diag ? (
              <p className="f3-note f3-mono">
                {diag.path}（{diag.files} 个文件，{(diag.bytes / 1024).toFixed(1)} KB）
              </p>
            ) : null}
          </section>
        </>
      );
    }
    if (section === 'network') {
      return (
        <>
          <div className="f3-settings__head">
            <div>
              <h2 className="f3-settings__title" id={titleId}>
                网络
              </h2>
              <p className="f3-settings__sub">当前网络现场与本地实例。</p>
            </div>
            <button ref={closeRef} type="button" className="f3-icon-close" aria-label="关闭设置" onClick={onClose}>
              <CloseGlyph />
            </button>
          </div>
          <div className="f3-form-row">
            <div>
              <div className="f3-form-label">当前网络</div>
              <div className="f3-form-help">现场中心显示的这张网络。</div>
            </div>
            <b>{network?.name ?? '—'}</b>
          </div>
          <div className="f3-form-row">
            <div>
              <div className="f3-form-label">实例</div>
              <div className="f3-form-help">本地实例运行状态。</div>
            </div>
            <b>
              {running}/{instances.length} 运行
            </b>
          </div>
          <div className="f3-form-row">
            <div>
              <div className="f3-form-label">虚拟地址</div>
              <div className="f3-form-help">主实例拿到的地址；没有则为网段。</div>
            </div>
            <b className="f3-mono">{primary?.ipv4 ?? network?.cidr ?? '—'}</b>
          </div>
          <div className="f3-form-row">
            <div>
              <div className="f3-form-label">网络备注</div>
              <div className="f3-form-help">档案里的备注；在「网络工作台 → 概览」编辑。</div>
            </div>
            <span className="f3-form-help">{network?.note || '—'}</span>
          </div>
          {!network ? (
            <p className="f3-note">还没有网络。先回到现场创建或加入一张网络。</p>
          ) : null}
          <div className="f3-settings__actions">
            <button
              type="button"
              className="f3-secondary"
              onClick={onOpenWorkspace}
              disabled={!network}
              title={!network ? '还没有网络' : undefined}
            >
              打开网络工作台
            </button>
            <button type="button" className="f3-ghost" onClick={onLegacy}>
              打开旧版网络管理
            </button>
          </div>
          {network ? (
            <p className="f3-note">成员、服务、安全、路由与日志都在网络工作台里管理。</p>
          ) : null}
        </>
      );
    }
    if (section === 'kernel') {
      return (
        <>
          <div className="f3-settings__head">
            <div>
              <h2 className="f3-settings__title" id={titleId}>
                内核
              </h2>
              <p className="f3-settings__sub">随包内核与已安装版本；下载、校验与切换默认在内核中心。</p>
            </div>
            <button ref={closeRef} type="button" className="f3-icon-close" aria-label="关闭设置" onClick={onClose}>
              <CloseGlyph />
            </button>
          </div>
          {kernels.length === 0 ? (
            <p className="f3-settings__empty">还没有可用内核。</p>
          ) : (
            kernels.map((kernel) => (
              <div key={kernel.version} className="f3-kernel-row">
                <div>
                  <div className="f3-list-name f3-mono">{kernel.version}</div>
                  <div className="f3-list-meta">
                    {kernel.channel}
                    {kernel.is_default ? ' · 默认' : ''}
                    {kernel.used_by?.length ? ` · 被 ${kernel.used_by.join('、')} 使用` : ''}
                  </div>
                </div>
                <span className="f3-list-meta f3-mono">{kernel.arch}</span>
              </div>
            ))
          )}
          <div className="f3-settings__actions">
            <button type="button" className="f3-secondary" onClick={onOpenKernelCenter}>
              打开内核中心
            </button>
            <button type="button" className="f3-ghost" onClick={onLegacy}>
              旧版内核中心
            </button>
          </div>
        </>
      );
    }
    if (section === 'servers') {
      const formVisible = serverEditing !== undefined;
      return (
        <>
          <div className="f3-settings__head">
            <div>
              <h2 className="f3-settings__title" id={titleId}>
                地址簿
              </h2>
              <p className="f3-settings__sub">对端服务器节点；新建/编辑实例时可直接插入。</p>
            </div>
            <button ref={closeRef} type="button" className="f3-icon-close" aria-label="关闭设置" onClick={onClose}>
              <CloseGlyph />
            </button>
          </div>

          <div className="f3-settings__actions f3-settings__actions--inline f3-servers__toolbar">
            <button
              type="button"
              className="f3-secondary"
              onClick={startAddServer}
              disabled={formVisible}
            >
              添加服务器
            </button>
            <span className="f3-form-help">{servers.length} 个节点</span>
          </div>

          {formVisible ? (
            <form
              className="f3-ws-editor f3-servers__editor"
              onSubmit={(event) => {
                event.preventDefault();
                void saveServer();
              }}
            >
              <div className="f3-ws-editor__head">
                <h4 className="f3-ws-editor__title">
                  {serverEditing === null ? '添加服务器' : '编辑服务器'}
                </h4>
              </div>
              <div className="f3-ws-form">
                <label className="f3-ws-field">
                  <span>名称 *</span>
                  <input
                    ref={serverNameRef}
                    className="f3-ws-input"
                    value={serverName}
                    placeholder="例如：公共节点 / 家里 NAS"
                    onChange={(event) => setServerName(event.target.value)}
                    disabled={serverBusy}
                  />
                </label>
                <label className="f3-ws-field">
                  <span>地址 *</span>
                  <input
                    className="f3-ws-input f3-mono"
                    value={serverAddr}
                    placeholder="tcp://host:port"
                    onChange={(event) => setServerAddr(event.target.value)}
                    disabled={serverBusy}
                  />
                </label>
                <label className="f3-ws-field f3-ws-field--wide">
                  <span>备注（可选）</span>
                  <input
                    className="f3-ws-input"
                    value={serverNote}
                    placeholder="这台服务器是什么、归谁管"
                    onChange={(event) => setServerNote(event.target.value)}
                    disabled={serverBusy}
                  />
                </label>
              </div>
              {serverError ? <div className="f3-modal__error">{serverError}</div> : null}
              <div className="f3-ws-editor__foot">
                <button
                  type="submit"
                  className="f3-primary"
                  disabled={serverBusy || !serverName.trim() || !serverAddr.trim()}
                >
                  {serverBusy ? '保存中…' : '保存'}
                </button>
                <button
                  type="button"
                  className="f3-ghost"
                  onClick={cancelServerForm}
                  disabled={serverBusy}
                >
                  取消
                </button>
              </div>
            </form>
          ) : null}

          {servers.length === 0 && !formVisible ? (
            <p className="f3-settings__empty">地址簿还是空的。点「添加服务器」加入第一个。</p>
          ) : servers.length > 0 ? (
            <div className="f3-servers__list">
              {servers.map((server) => (
                <div key={server.id} className="f3-server-row f3-servers__row">
                  <div className="f3-servers__main">
                    <div className="f3-servers__name">
                      <span className="f3-list-name">{server.name}</span>
                      {probe[server.id] ? (
                        <span
                          className={`f3-ws-badge${
                            probe[server.id].ok
                              ? ' f3-ws-badge--teal'
                              : ' f3-ws-badge--danger'
                          }`}
                        >
                          {probe[server.id].ok
                            ? `${Math.round(probe[server.id].ms)} ms`
                            : '不可达'}
                        </span>
                      ) : null}
                    </div>
                    <div className="f3-list-meta f3-mono">{server.addr}</div>
                    {server.note ? <div className="f3-list-meta">{server.note}</div> : null}
                  </div>
                  <div className="f3-servers__actions">
                    <button
                      type="button"
                      className="f3-ghost"
                      onClick={() => void copyAddress(server.addr)}
                    >
                      复制
                    </button>
                    <button
                      type="button"
                      className="f3-ghost"
                      disabled={serverBusy || serverRemoving === server.id}
                      onClick={() => startEditServer(server)}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      className="f3-ghost f3-danger"
                      disabled={serverRemoving !== null}
                      onClick={() => void removeServer(server)}
                    >
                      {serverRemoving === server.id ? '删除中…' : '删除'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}

          {!formVisible && serverError ? (
            <div className="f3-modal__error">{serverError}</div>
          ) : null}
        </>
      );
    }
    if (section === 'appearance') {
      return (
        <>
          <div className="f3-settings__head">
            <div>
              <h2 className="f3-settings__title" id={titleId}>
                外观
              </h2>
              <p className="f3-settings__sub">日间是雾绿纸白，深夜是石板灰与珊瑚。</p>
            </div>
            <button ref={closeRef} type="button" className="f3-icon-close" aria-label="关闭设置" onClick={onClose}>
              <CloseGlyph />
            </button>
          </div>
          <div className="f3-theme-cards">
            <button
              type="button"
              className={`f3-theme-card${theme.pref === 'light' ? ' is-active' : ''}`}
              onClick={() => theme.setPref('light')}
            >
              <span className="f3-theme-preview is-light" />
              <b>日间</b>
              <span>雾绿与纸白</span>
            </button>
            <button
              type="button"
              className={`f3-theme-card${theme.pref === 'dark' ? ' is-active' : ''}`}
              onClick={() => theme.setPref('dark')}
            >
              <span className="f3-theme-preview is-dark" />
              <b>深夜</b>
              <span>石板与珊瑚</span>
            </button>
          </div>
          <label className="f3-check">
            <input
              type="checkbox"
              checked={theme.pref === 'system'}
              onChange={(event) => theme.setPref(event.target.checked ? 'system' : 'light')}
            />
            <span>跟随系统自动切换（当前实际为{theme.resolved === 'dark' ? '深夜' : '日间'}）</span>
          </label>
          <p className="f3-note">主题偏好会写入 localStorage，重启后保留。</p>
        </>
      );
    }
    return (
      <>
        <div className="f3-settings__head">
          <div>
            <h2 className="f3-settings__title" id={titleId}>
              关于
            </h2>
            <p className="f3-settings__sub">版本与运行环境。</p>
          </div>
          <button ref={closeRef} type="button" className="f3-icon-close" aria-label="关闭设置" onClick={onClose}>
            <CloseGlyph />
          </button>
        </div>
        <div className="f3-form-row">
          <div>
            <div className="f3-form-label">BinTier</div>
            <div className="f3-form-help">网络现场 · 默认界面</div>
          </div>
          <b className="f3-mono">{version}</b>
        </div>
        <div className="f3-form-row">
          <div>
            <div className="f3-form-label">平台</div>
            <div className="f3-form-help">当前运行环境。</div>
          </div>
          <b>{system?.platform ?? settings?.platform ?? '—'}</b>
        </div>
        <div className="f3-form-row">
          <div>
            <div className="f3-form-label">Windows 版本</div>
            <div className="f3-form-help">用来排查 WebView2 与系统 API 差异。</div>
          </div>
          <b className="f3-mono">NT {winNt}</b>
        </div>
        <div className="f3-form-row">
          <div>
            <div className="f3-form-label">WebView2 内核</div>
            <div className="f3-form-help">界面渲染依赖的浏览器内核。</div>
          </div>
          <b className="f3-mono">{webview}</b>
        </div>
        <div className="f3-form-row">
          <div>
            <div className="f3-form-label">数据目录</div>
            <div className="f3-form-help">实例与日志的本地位置。</div>
          </div>
          <b className="f3-mono">{settings?.base_dir ?? '—'}</b>
        </div>
        <div className="f3-form-row">
          <div>
            <div className="f3-form-label">默认内核</div>
            <div className="f3-form-help">新建实例继承的版本。</div>
          </div>
          <b className="f3-mono">{settings?.default_kernel_version ?? '—'}</b>
        </div>
        <div className="f3-form-row">
          <div>
            <div className="f3-form-label">密钥保护</div>
            <div className="f3-form-help">网络密钥在本机的存放方式。</div>
          </div>
          <b>{secretStrengthLabel(system?.secret_strength)}</b>
        </div>
        <div className="f3-form-row">
          <div>
            <div className="f3-form-label">管理员权限</div>
            <div className="f3-form-help">TUN 组网需要；代理/中转不需要。</div>
          </div>
          <b>{system?.elevated ? '已提权（可创建 TUN）' : '普通权限（TUN 需提权）'}</b>
        </div>
        <div className="f3-settings__actions">
          <button
            type="button"
            className="f3-secondary f3-close-ask__quit"
            onClick={onQuit}
          >
            退出 BinTier…
          </button>
        </div>
        <p className="f3-note">
          退出前会逐个停止正在运行的实例。只关窗口则最小化到托盘，实例继续运行。
        </p>
      </>
    );
  };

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
        className="f3-settings is-open"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <aside className="f3-settings__nav">
          <div className="f3-settings__brand">
            <FieldMark size={22} className="f3-brand-mark" />
            BinTier
          </div>
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`f3-settings__navbtn${section === item.id ? ' is-active' : ''}`}
              onClick={() => setSection(item.id)}
            >
              {item.label}
            </button>
          ))}
          <div className="f3-settings__foot">网络现场 · 默认界面</div>
        </aside>
        <div className="f3-settings__content">{renderContent()}</div>
      </div>
    </>
  );
}