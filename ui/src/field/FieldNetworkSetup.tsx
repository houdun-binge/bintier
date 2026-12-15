import { useEffect, useId, useRef, useState } from 'react';

import { api, errorCode, errorText } from '../api';
import { AdvancedFields } from '../components/AdvancedFields';
import { useFocusTrap } from '../lib/focus';
import { decodeShare, isShareLink, type SharePayload } from '../share';
import type {
  AdvancedFlags,
  CreateInstanceInput,
  InstanceKind,
  InstanceView,
  KernelView,
  ListenersSection,
  NetworkView,
  ServerView,
} from '../types';
import { defaultAdvanced } from '../types';
import { advancedDiffCount } from './advanced';
import { CloseGlyph, FieldMark } from './icons';

export type NetworkSetupMode = 'create' | 'join';

export interface FieldNetworkSetupProps {
  open: boolean;
  initialMode: NetworkSetupMode;
  networks: NetworkView[];
  onClose: () => void;
  onCreated: (
    view: InstanceView,
    startError: string | null,
    startCode: string | null,
  ) => void;
}

interface FormState {
  name: string;
  networkName: string;
  secret: string;
  kind: InstanceKind;
  dhcp: boolean;
  ipv4: string;
  socks5Port: string;
  kernelVersion: string;
  peers: string;
  advanced: AdvancedFlags;
}

function emptyForm(): FormState {
  return {
    name: '',
    networkName: '',
    secret: '',
    kind: 'tun',
    dhcp: true,
    ipv4: '',
    socks5Port: '1080',
    kernelVersion: '',
    peers: '',
    advanced: defaultAdvanced(),
  };
}

function normalizeKind(kind: string | undefined): InstanceKind {
  return kind === 'proxy' || kind === 'relay' || kind === 'tun' ? kind : 'tun';
}

function parseLines(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((line) => line.trim())
    .filter(Boolean);
}

const DEFAULT_LISTENERS: ListenersSection = { tcp: 11010, udp: 11010, wg: 0, ws: false };

export function FieldNetworkSetup({
  open,
  initialMode,
  networks,
  onClose,
  onCreated,
}: FieldNetworkSetupProps) {
  const [mode, setMode] = useState<NetworkSetupMode>(initialMode);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [parsed, setParsed] = useState<SharePayload | null>(null);
  const [linkText, setLinkText] = useState('');
  const [networkTouched, setNetworkTouched] = useState(false);
  const [startAfter, setStartAfter] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [servers, setServers] = useState<ServerView[]>([]);
  const [kernels, setKernels] = useState<KernelView[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, open, {
    onEscape: busy ? undefined : onClose,
    initialFocusRef: closeRef,
  });

  useEffect(() => {
    if (!open) return;
    setMode(initialMode);
    setForm(emptyForm());
    setParsed(null);
    setLinkText('');
    setNetworkTouched(false);
    setStartAfter(true);
    setBusy(false);
    setError(null);
  }, [initialMode, open]);

  useEffect(() => {
    if (networkTouched) return;
    setForm((current) =>
      current.networkName === current.name ? current : { ...current, networkName: current.name },
    );
  }, [form.name, networkTouched]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void api
      .listServers()
      .then((list) => {
        if (alive) setServers(list);
      })
      .catch(() => {
        /* 地址簿读取失败时仍然可以手填服务器地址 */
        if (alive) setServers([]);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    void api
      .kernels()
      .then((list) => {
        if (alive) setKernels(list);
      })
      .catch(() => {
        /* 读不到内核列表时保留下拉里的「默认」选项 */
        if (alive) setKernels([]);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  if (!open) return null;

  const switchMode = (next: NetworkSetupMode) => {
    if (next === mode) return;
    setMode(next);
    setForm(emptyForm());
    setParsed(null);
    setLinkText('');
    setNetworkTouched(false);
    setError(null);
  };

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const insertPeer = (addr: string) => {
    setForm((current) => {
      if (parseLines(current.peers).includes(addr)) return current;
      return {
        ...current,
        peers: current.peers.trim() ? `${current.peers.trimEnd()}\n${addr}` : addr,
      };
    });
  };

  const parseLink = () => {
    setError(null);
    try {
      if (!isShareLink(linkText)) throw new Error('不是 bin:// 或 bineasytier:// 链接');
      const payload = decodeShare(linkText);
      setParsed(payload);
      setForm({
        ...emptyForm(),
        name: payload.name ?? '',
        networkName: payload.network_name ?? payload.name ?? '',
        secret: payload.secret ?? '',
        kind: normalizeKind(payload.kind),
        dhcp: payload.dhcp ?? true,
        ipv4: payload.ipv4 ?? '',
        peers: (payload.peers ?? []).join('\n'),
      });
      setNetworkTouched(true);
    } catch (nextError) {
      setParsed(null);
      setError(nextError instanceof Error ? nextError.message : errorText(nextError));
    }
  };

  const needAddress = (form.kind === 'tun' || form.kind === 'proxy') && !form.dhcp;
  const proxyPort = Number(form.socks5Port);
  const proxyPortOk =
    form.kind !== 'proxy' || (Number.isInteger(proxyPort) && proxyPort >= 1 && proxyPort <= 65535);
  const canSubmit =
    form.name.trim().length > 0 &&
    form.secret.trim().length > 0 &&
    (!needAddress || form.ipv4.trim().length > 0) &&
    proxyPortOk &&
    !busy;

  const targetNetworkName = form.networkName.trim() || form.name.trim();
  const duplicateNetwork =
    mode === 'create' &&
    targetNetworkName.length > 0 &&
    networks.some((network) => network.name === targetNetworkName);

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const input: CreateInstanceInput = {
        name: form.name.trim(),
        networkName: form.networkName.trim() || form.name.trim(),
        secret: form.secret.trim(),
        kind: form.kind,
        ipv4: needAddress ? form.ipv4.trim() : undefined,
        dhcp: form.kind !== 'relay' && form.dhcp,
        socks5Port: form.kind === 'proxy' ? proxyPort : 0,
        kernelVersion: form.kernelVersion.trim() || undefined,
        listeners: parsed?.listeners ?? DEFAULT_LISTENERS,
        peers: parseLines(form.peers),
        proxyNetworks: parsed?.proxy_networks ?? [],
        advanced: form.advanced,
      };
      const view = await api.create(input);
      let startError: string | null = null;
      let startCode: string | null = null;
      if (startAfter) {
        try {
          await api.start(view.id);
        } catch (nextError) {
          startError = errorText(nextError);
          startCode = errorCode(nextError);
        }
      }
      onCreated(view, startError, startCode);
      onClose();
    } catch (nextError) {
      setError(errorText(nextError));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        className="f3-modal-scrim is-open"
        aria-hidden="true"
        onMouseDown={(event) => {
          if (!busy && event.target === event.currentTarget) onClose();
        }}
      />
      <div
        ref={panelRef}
        className="f3-modal f3-setup is-open"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="f3-modal__head">
          <div>
            <div className="f3-workspace__eyebrow">
              <FieldMark size={16} className="f3-brand-mark" />
              网络
            </div>
            <h2 className="f3-modal__title" id={titleId}>
              连接一张网络
            </h2>
            <p className="f3-modal__sub">
              创建新网络当第一台节点，或粘贴邀请链接加入朋友已有的网络。
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="f3-icon-close"
            aria-label="关闭"
            onClick={onClose}
            disabled={busy}
          >
            <CloseGlyph />
          </button>
        </header>

        <div className="f3-setup__tabs" role="tablist" aria-label="新建或加入网络">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'create'}
            className={`f3-setup__tab${mode === 'create' ? ' is-active' : ''}`}
            onClick={() => switchMode('create')}
            disabled={busy}
          >
            创建新网络
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'join'}
            className={`f3-setup__tab${mode === 'join' ? ' is-active' : ''}`}
            onClick={() => switchMode('join')}
            disabled={busy}
          >
            加入已有网络
          </button>
        </div>

        <div className="f3-setup__body">
          {mode === 'join' ? (
          <>
            <div className="f3-setup__link">
              <input
                className="f3-ws-input f3-mono"
                value={linkText}
                onChange={(event) => setLinkText(event.target.value)}
                placeholder="bin://… 或 bineasytier://…"
                aria-label="邀请链接"
                disabled={busy}
              />
              <button
                type="button"
                className="f3-ws-btn"
                onClick={parseLink}
                disabled={!linkText.trim() || busy}
              >
                解析链接
              </button>
            </div>
            {parsed ? (
              <div className="f3-ws-note">
                已解析「{parsed.network_name || parsed.name}」。
                {parsed.secret
                  ? ' 链接包含密钥，已填入下方密码框。'
                  : ' 链接不含密钥，请在下方补上对方给你的密钥。'}
              </div>
            ) : (
              <div className="f3-ws-note">
                链接由对方在「分享 / 邀请」里生成。粘贴并解析后，名称、服务器和监听会自动填入。
              </div>
            )}
          </>
        ) : null}

        <div className="f3-ws-form f3-setup__form">
          <label className="f3-ws-field">
            <span>实例名 *</span>
            <input
              className="f3-ws-input"
              value={form.name}
              onChange={(event) => set('name', event.target.value)}
              placeholder="home-lan"
              disabled={busy}
            />
          </label>
          <label className="f3-ws-field">
            <span>网络名</span>
            <input
              className="f3-ws-input"
              value={form.networkName}
              onChange={(event) => {
                setNetworkTouched(true);
                set('networkName', event.target.value);
              }}
              placeholder="默认与实例名相同"
              disabled={busy}
            />
          </label>
          <label className="f3-ws-field">
            <span>网络密钥 *</span>
            <input
              className="f3-ws-input"
              type="password"
              value={form.secret}
              onChange={(event) => set('secret', event.target.value)}
              placeholder="与其它节点约定同一个字符串"
              autoComplete="new-password"
              disabled={busy}
            />
          </label>
          <label className="f3-ws-field">
            <span>组网模式</span>
            <select
              className="f3-ws-input"
              value={form.kind}
              onChange={(event) => set('kind', event.target.value as InstanceKind)}
              disabled={busy}
            >
              <option value="tun">TUN 组网（需要管理员）</option>
              <option value="proxy">无 TUN 代理（免提权）</option>
              <option value="relay">仅中转（免提权）</option>
            </select>
          </label>
          <label className="f3-ws-field">
            <span>内核版本</span>
            <select
              className="f3-ws-input"
              value={form.kernelVersion}
              onChange={(event) => set('kernelVersion', event.target.value)}
              disabled={busy}
            >
              <option value="">默认（随全局）</option>
              {kernels.map((kernel) => (
                <option key={kernel.version} value={kernel.version}>
                  {kernel.version}
                  {kernel.is_stable ? '（stable）' : `（${kernel.channel}）`}
                </option>
              ))}
            </select>
            <span className="f3-form-help">只列本机已安装的内核</span>
          </label>

          {form.kind !== 'relay' ? (
            <div className="f3-ws-field">
              <span>虚拟地址</span>
              <label className="f3-ws-check">
                <input
                  type="checkbox"
                  checked={form.dhcp}
                  onChange={(event) => set('dhcp', event.target.checked)}
                  disabled={busy}
                />
                <span>自动分配（DHCP）</span>
              </label>
            </div>
          ) : (
            <div className="f3-ws-field">
              <span>虚拟地址</span>
              <div className="f3-ws-section__hint">仅中转模式不创建虚拟网卡</div>
            </div>
          )}

          {needAddress ? (
            <label className="f3-ws-field">
              <span>静态 IPv4 *</span>
              <input
                className="f3-ws-input f3-mono"
                value={form.ipv4}
                onChange={(event) => set('ipv4', event.target.value)}
                placeholder="10.144.144.2"
                disabled={busy}
              />
            </label>
          ) : null}

          {form.kind === 'proxy' ? (
            <label className="f3-ws-field">
              <span>SOCKS5 端口</span>
              <input
                className="f3-ws-input f3-mono"
                inputMode="numeric"
                value={form.socks5Port}
                onChange={(event) => set('socks5Port', event.target.value.replace(/\D/g, ''))}
                placeholder="1080"
                disabled={busy}
              />
            </label>
          ) : null}

          <label className="f3-ws-field f3-ws-field--wide">
            <span>服务器地址（可选，每行一个）</span>
            <select
              className="f3-ws-input f3-setup__server-pick"
              value=""
              aria-label="从地址簿插入服务器"
              onChange={(event) => {
                if (event.target.value) insertPeer(event.target.value);
              }}
              disabled={busy || servers.length === 0}
            >
              <option value="">
                {servers.length > 0 ? '从地址簿插入…' : '地址簿为空'}
              </option>
              {servers.map((server) => (
                <option key={server.id} value={server.addr}>
                  {server.name} · {server.addr}
                </option>
              ))}
            </select>
            <textarea
              className="f3-ws-input f3-mono"
              rows={2}
              value={form.peers}
              onChange={(event) => set('peers', event.target.value)}
              placeholder={'tcp://your-server.example:11010\ntcp://10.0.0.1:11010'}
              disabled={busy}
            />
          </label>

          <details className="f3-adv f3-ws-field--wide">
            <summary>
              <b>高级参数</b>
              <span>
                {advancedDiffCount(form.advanced) > 0
                  ? `已改 ${advancedDiffCount(form.advanced)} 项`
                  : '默认配置'}
              </span>
            </summary>
            <fieldset className="f3-adv__body" disabled={busy}>
              <AdvancedFields
                value={form.advanced}
                onChange={(advanced) => set('advanced', advanced)}
              />
            </fieldset>
          </details>

          <label className="f3-ws-check f3-ws-field--wide">
            <input
              type="checkbox"
              checked={startAfter}
              onChange={(event) => setStartAfter(event.target.checked)}
              disabled={busy}
            />
            <span>创建后立即启动</span>
          </label>
        </div>

        {form.kind === 'tun' ? (
          <div className="f3-ws-note f3-ws-note--warning">
            TUN 模式会创建虚拟网卡，需要管理员权限。当前未提权时请改选「无 TUN 代理」或「仅中转」。
          </div>
        ) : null}
        {duplicateNetwork ? (
          <div className="f3-ws-note f3-ws-note--warning">
            网络「{targetNetworkName}」已经存在。同名 + 同密钥才会互通；想加入已有网络请用「加入已有网络」链接。
          </div>
        ) : null}
        {error ? <div className="f3-modal__error">{error}</div> : null}
        </div>

        <footer className="f3-modal__foot">
          <button type="button" className="f3-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="f3-primary"
            onClick={() => void submit()}
            disabled={!canSubmit}
          >
            {busy
              ? '处理中…'
              : startAfter
                ? mode === 'create'
                  ? '创建并启动'
                  : '加入并启动'
                : mode === 'create'
                  ? '创建网络'
                  : '加入网络'}
          </button>
        </footer>
      </div>
    </>
  );
}