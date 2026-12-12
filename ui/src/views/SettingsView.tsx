import { useEffect, useState } from 'react';

import {
  api,
  checkForUpdate,
  errorCode,
  errorText,
  installUpdate,
  openReleasesPage,
  updaterEnabled,
} from '../api';
import type { DiagnosticsView, SettingsView as SettingsData, SystemView } from '../types';
import type { ThemePref } from '../theme';

interface Props {
  /** 系统视图：密钥保护状态与提权状态在设置页只读展示。 */
  system: SystemView | null;
  /** 启动时已经查到的新版本：进页面就先显示卡片，省掉再点一次「检查更新」。 */
  knownUpdate?: { version: string; notes: string; at: string } | null;
  /** 主题偏好由 App 持有，这里只负责显示与改值（顶栏按钮与设置页必须同步）。 */
  themePref: ThemePref;
  onThemeChange: (p: ThemePref) => void;
}

/** 一次检查更新的结果。`latest` 也要给时间戳：否则用户分不清是刚查的还是上次的残留。 */
type UpdateCheck =
  | { kind: 'found'; version: string; notes: string; at: string }
  | { kind: 'latest'; at: string }
  | { kind: 'installed'; version?: string; at: string }
  | { kind: 'error'; text: string; at: string };

function nowHm(): string {
  return new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

const STRENGTH_LABEL: Record<string, string> = {
  os_protected: '系统凭据保护',
  dpapi: 'Windows DPAPI',
  keyring: '系统钥匙串',
  file_0600: '仅当前用户可读',
  plaintext: '未加密（不推荐）',
};

function strengthLabel(s: string | undefined): string {
  if (!s) return '未知';
  return STRENGTH_LABEL[s] ?? s;
}

function Toggle({
  checked,
  onChange,
  title,
  desc,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  desc: string;
  disabled?: boolean;
}) {
  return (
    <label className={`setting-row${disabled ? ' is-disabled' : ''}`}>
      <div className="setting-text">
        <span className="setting-title">{title}</span>
        <span className="dim small">{desc}</span>
      </div>
      <input
        type="checkbox"
        className="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

/**
 * 设置页。
 *
 * 只放**真的会改变行为**的开关。保存是增量的：只把动过的字段发给后端，
 * 避免两个窗口同时改设置时互相覆盖。开机自启写注册表失败时（B1007），
 * 界面保留保存前的值，不做出「已经开了」的假象。
 */
export function SettingsView({ system, knownUpdate, themePref, onThemeChange }: Props) {
  const [saved, setSaved] = useState<SettingsData | null>(null);
  const [draft, setDraft] = useState<SettingsData | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [diag, setDiag] = useState<DiagnosticsView | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [updaterOn, setUpdaterOn] = useState(false);
  const [updBusy, setUpdBusy] = useState(false);
  const [upd, setUpd] = useState<UpdateCheck | null>(() =>
    knownUpdate ? { kind: 'found', version: knownUpdate.version, notes: knownUpdate.notes, at: knownUpdate.at } : null,
  );

  useEffect(() => {
    void updaterEnabled()
      .then(setUpdaterOn)
      .catch(() => setUpdaterOn(false));
  }, []);

  async function checkUpd() {
    setUpdBusy(true);
    try {
      const found = await checkForUpdate();
      setUpd(
        found
          ? { kind: 'found', version: found.version, notes: found.notes, at: nowHm() }
          : { kind: 'latest', at: nowHm() },
      );
    } catch (e) {
      setUpd({ kind: 'error', text: errorText(e), at: nowHm() });
    } finally {
      setUpdBusy(false);
    }
  }

  async function applyUpd() {
    setUpdBusy(true);
    try {
      await installUpdate();
      setUpd({ kind: 'installed', version: upd?.kind === 'found' ? upd.version : undefined, at: nowHm() });
    } catch (e) {
      setUpd({ kind: 'error', text: errorText(e), at: nowHm() });
    } finally {
      setUpdBusy(false);
    }
  }
  // 报障时最常缺的两条环境信息：WebView2 内核与 Windows NT 版本。
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  const webview = ua.match(/Edg\/([\d.]+)/)?.[1] ?? '未知';
  const winNt = ua.match(/Windows NT ([\d.]+)/)?.[1] ?? '未知';

  async function exportDiagnostics() {
    setDiagBusy(true);
    setMsg(null);
    try {
      setDiag(await api.exportDiagnostics());
    } catch (e) {
      setMsg({ kind: 'err', text: errorText(e) });
    } finally {
      setDiagBusy(false);
    }
  }

  useEffect(() => {
    let alive = true;
    void api
      .settings()
      .then((s) => {
        if (!alive) return;
        setSaved(s);
        setDraft(s);
      })
      .catch((e) => {
        if (alive) setMsg({ kind: 'err', text: errorText(e) });
      });
    return () => {
      alive = false;
    };
  }, []);

  if (!draft || !saved) {
    return (
      <div className="settings-page">
        <div className="panel empty">{msg ? msg.text : '正在读取设置…'}</div>
      </div>
    );
  }

  const dirty =
    draft.auto_start !== saved.auto_start ||
    draft.resume_on_launch !== saved.resume_on_launch ||
    draft.log_retain_days !== saved.log_retain_days;

  const set = <K extends keyof SettingsData>(k: K, v: SettingsData[K]) => {
    setDraft((d) => (d ? { ...d, [k]: v } : d));
    setMsg(null);
  };

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const next = await api.updateSettings({
        ...(draft.auto_start !== saved.auto_start ? { autoStart: draft.auto_start } : {}),
        ...(draft.resume_on_launch !== saved.resume_on_launch
          ? { resumeOnLaunch: draft.resume_on_launch }
          : {}),
        ...(draft.log_retain_days !== saved.log_retain_days
          ? { logRetainDays: draft.log_retain_days }
          : {}),
      });
      setSaved(next);
      setDraft(next);
      setMsg({ kind: 'ok', text: '设置已保存' });
    } catch (e) {
      // 开机自启写注册表失败：把开关拨回保存前的状态，别让用户以为已经生效。
      if (errorCode(e) === 'B1007') {
        setDraft((d) => (d ? { ...d, auto_start: saved.auto_start } : d));
      }
      setMsg({ kind: 'err', text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="settings-page">
      <div className="settings-head">
        <div>
          <p className="dim">这些开关会立即影响 BinTier 下一次启动或后台行为。</p>
        </div>
        <button onClick={() => void save()} disabled={!dirty || busy}>
          {busy ? '保存中…' : dirty ? '保存设置' : '已保存'}
        </button>
      </div>

      {msg && (
        <div className={`banner banner-${msg.kind === 'ok' ? 'info' : 'error'} settings-msg`}>
          {msg.text}
        </div>
      )}

      <section className="panel settings-section">
        <h2>外观</h2>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-title">明暗主题</span>
            <span className="dim small">
              只影响本机界面，不改动内核与网络行为。跟随系统时会随 Windows 的深色模式自动切换。
            </span>
          </div>
          <div className="seg theme-seg" role="group" aria-label="明暗主题">
            {(
              [
                ['system', '跟随系统'],
                ['light', '浅色'],
                ['dark', '深色'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={themePref === key}
                className={themePref === key ? 'is-on is-primary' : ''}
                onClick={() => onThemeChange(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="panel settings-section">
        <h2>启动与恢复</h2>
        <Toggle
          checked={draft.auto_start}
          onChange={(v) => set('auto_start', v)}
          title="开机时自动启动 BinTier"
          desc="登录 Windows 后自动打开；实例是否随之启动由下一项决定。"
        />
        <Toggle
          checked={draft.resume_on_launch}
          onChange={(v) => set('resume_on_launch', v)}
          title="启动 BinTier 时恢复上次运行的实例"
          desc="退出前记下正在运行的实例，下次打开时自动拉起；失败会留在列表里提示。"
        />
      </section>

      <section className="panel settings-section">
        <h2>日志</h2>
        <label className="setting-row">
          <div className="setting-text">
            <span className="setting-title">保留最近几天的内核日志</span>
            <span className="dim small">
              超过天数的 core-*.log 会在启动时清理；最少保留 1 天。
            </span>
          </div>
          <div className="setting-days">
            <input
              className="mono"
              inputMode="numeric"
              value={String(draft.log_retain_days)}
              onChange={(e) => {
                const n = Number(e.target.value.replace(/\D/g, ''));
                set('log_retain_days', Number.isFinite(n) ? Math.max(1, Math.min(365, n)) : 1);
              }}
            />
            <span className="dim small">天</span>
          </div>
        </label>
        <p className="dim small">
          只清理 BinTier 自己生成的日志；手工放进数据目录的文件不会被删除。
        </p>
      </section>

      <section className="panel settings-section">
        <h2>更新</h2>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-title">当前版本 v{draft.app_version}</span>
            <span className="dim small">同时查询 GitHub 与 Gitee 的更新清单，哪边新版用哪边。</span>
          </div>
          <div className="services-head-actions">
            {updaterOn && (
              <button className="small" disabled={updBusy} onClick={() => void checkUpd()}>
                {updBusy ? '检查中…' : '检查更新'}
              </button>
            )}
            <button className="small" onClick={() => void openReleasesPage()}>
              打开发布页
            </button>
          </div>
        </div>
        {/* 检查结果单独成块：换成一行灰字时，用户会以为按钮没反应。 */}
        {upd && (
          <div className={`upd-card upd-${upd.kind}`} role="status">
            <span className="upd-mark" aria-hidden="true">
              {upd.kind === 'found' ? '↑' : upd.kind === 'latest' ? '✓' : upd.kind === 'installed' ? '⟳' : '!'}
            </span>
            <div className="upd-body">
              <span className="upd-title">
                {upd.kind === 'found' && `发现新版本 v${upd.version}`}
                {upd.kind === 'latest' && '已是最新版本'}
                {upd.kind === 'installed' && `v${upd.version ?? ''} 已下载安装`}
                {upd.kind === 'error' && '检查更新失败'}
              </span>
              <span className="upd-sub">
                {upd.kind === 'found' && `当前 v${draft.app_version} · ${upd.at} 检查`}
                {upd.kind === 'latest' && `当前 v${draft.app_version} · ${upd.at} 检查`}
                {upd.kind === 'installed' && '关掉 BinTier 再打开，就是新版本了'}
                {upd.kind === 'error' && `${upd.text} · ${upd.at}`}
              </span>
              {upd.kind === 'found' && upd.notes && <span className="upd-notes">{upd.notes}</span>}
            </div>
            {upd.kind === 'found' && (
              <button className="primary upd-cta" disabled={updBusy} onClick={() => void applyUpd()}>
                {updBusy ? '正在下载…' : `立即更新到 v${upd.version}`}
              </button>
            )}
          </div>
        )}
      </section>

      <section className="panel settings-section">
        <h2>诊断</h2>
        <div className="setting-row">
          <div className="setting-text">
            <span className="setting-title">导出诊断包</span>
            <span className="dim small">
              配置摘要、实例状态、最近事件与日志尾部，打包成 zip；不含任何密钥。
            </span>
          </div>
          <div className="services-head-actions">
            <button className="ghost small" onClick={() => void api.openLogsDir()}>
              打开应用日志
            </button>
            <button className="ghost small" onClick={() => void api.openDiagnosticsDir()}>
              打开文件夹
            </button>
            <button className="small" disabled={diagBusy} onClick={() => void exportDiagnostics()}>
              {diagBusy ? '导出中…' : '导出诊断包'}
            </button>
          </div>
        </div>
        {diag && (
          <p className="dim small mono settings-diag-path">
            {diag.path}（{diag.files} 个文件，{(diag.bytes / 1024).toFixed(1)} KB）
          </p>
        )}
      </section>

      <section className="panel settings-section">
        <h2>环境信息</h2>
        <dl className="kv settings-kv">
          <dt>数据目录</dt>
          <dd className="mono">{draft.base_dir}</dd>
          <dt>应用版本</dt>
          <dd className="mono">v{draft.app_version}</dd>
          <dt>平台</dt>
          <dd className="mono">{draft.platform}</dd>
          <dt>Windows 版本</dt>
          <dd className="mono">NT {winNt}</dd>
          <dt>WebView2 内核</dt>
          <dd className="mono">{webview}</dd>
          <dt>默认内核</dt>
          <dd className="mono">{draft.default_kernel_version || '未设置'}</dd>
          <dt>密钥保护</dt>
          <dd>{strengthLabel(system?.secret_strength)}</dd>
          <dt>管理员权限</dt>
          <dd>{system?.elevated ? '已提权（可创建 TUN）' : '普通权限（TUN 需提权）'}</dd>
        </dl>
      </section>
    </div>
  );
}
