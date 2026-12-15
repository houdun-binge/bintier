import { useEffect, useId, useRef, useState } from 'react';

import { api, errorText } from '../../api';
import { AdvancedFields } from '../../components/AdvancedFields';
import { useFocusTrap } from '../../lib/focus';
import type {
  AdvancedFlags,
  DashboardInstance,
  InstanceKind,
  InstanceView,
  KernelView,
  ListenersSection,
  ServerView,
  UpdateInstanceInput,
} from '../../types';
import { defaultAdvanced } from '../../types';
import { advancedDiffCount } from '../advanced';
import { CloseGlyph, FieldMark } from '../icons';

export interface InstanceEditDialogProps {
  open: boolean;
  instance: DashboardInstance | null;
  config: InstanceView | null;
  onClose: () => void;
  onSaved: (view: InstanceView) => void;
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
  tcp: string;
  udp: string;
  wg: string;
  ws: boolean;
  peers: string;
  proxyNetworks: string;
  advanced: AdvancedFlags;
}

function parsePort(value: string, fallback: number): number {
  const parsed = Number(value.trim());
  return Number.isInteger(parsed) && parsed >= 0 && parsed <= 65535 ? parsed : fallback;
}

function parseLines(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function formFromConfig(config: InstanceView): FormState {
  return {
    name: config.name,
    networkName: config.network_name,
    secret: '',
    kind: config.kind,
    dhcp: config.dhcp,
    ipv4: config.ipv4 ?? '',
    socks5Port: String(config.socks5_port ?? 1080),
    kernelVersion: config.kernel_version ?? '',
    tcp: String(config.listeners.tcp),
    udp: String(config.listeners.udp),
    wg: String(config.listeners.wg),
    ws: config.listeners.ws,
    peers: config.peers.map((peer) => peer.uri).join('\n'),
    proxyNetworks: config.proxy_networks.map((network) => network.cidr).join('\n'),
    advanced: { ...defaultAdvanced(), ...(config.advanced ?? {}) },
  };
}

export function InstanceEditDialog({
  open,
  instance,
  config,
  onClose,
  onSaved,
}: InstanceEditDialogProps) {
  const [form, setForm] = useState<FormState | null>(() =>
    config ? formFromConfig(config) : null,
  );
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
    if (!open || !config) return;
    setForm(formFromConfig(config));
    setError(null);
    setBusy(false);
  }, [config, open]);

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
        /* 读不到列表时保留当前内核版本这一项 */
        if (alive) setKernels([]);
      });
    return () => {
      alive = false;
    };
  }, [open]);

  if (!open || !instance || !config || !form) return null;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => (current ? { ...current, [key]: value } : current));

  const insertPeer = (addr: string) => {
    setForm((current) => {
      if (!current) return current;
      if (parseLines(current.peers).includes(addr)) return current;
      return {
        ...current,
        peers: current.peers.trim() ? `${current.peers.trimEnd()}\n${addr}` : addr,
      };
    });
  };

  const running = instance.state === 'running';
  const needAddress = (form.kind === 'tun' || form.kind === 'proxy') && !form.dhcp;
  const proxyPort = Number(form.socks5Port);
  const proxyPortOk =
    form.kind !== 'proxy' || (Number.isInteger(proxyPort) && proxyPort >= 1 && proxyPort <= 65535);
  const canSave =
    form.name.trim().length > 0 &&
    (!needAddress || form.ipv4.trim().length > 0) &&
    proxyPortOk &&
    !busy;

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    try {
      const listeners: ListenersSection = {
        tcp: parsePort(form.tcp, 11010),
        udp: parsePort(form.udp, 11010),
        wg: parsePort(form.wg, 0),
        ws: form.ws,
      };
      const patch: UpdateInstanceInput = {
        name: form.name.trim(),
        networkName: form.networkName.trim() || form.name.trim(),
        kind: form.kind,
        ipv4: needAddress ? form.ipv4.trim() : '',
        dhcp: form.kind !== 'relay' && form.dhcp,
        socks5Port: form.kind === 'proxy' ? proxyPort : 0,
        kernelVersion: form.kernelVersion.trim() || undefined,
        listeners,
        peers: parseLines(form.peers),
        proxyNetworks: parseLines(form.proxyNetworks),
        advanced: form.advanced,
      };
      if (form.secret.trim()) patch.secret = form.secret.trim();
      const updated = await api.update(config.id, patch);
      onSaved(updated);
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
              实例
            </div>
            <h2 className="f3-modal__title" id={titleId}>
              编辑「{config.name}」
            </h2>
            <p className="f3-modal__sub">改完整配置；内核与高级参数也在这一页，部分改动下次启动生效。</p>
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

        <div className="f3-setup__body">
          {running ? (
          <div className="f3-ws-note f3-ws-note--warning">
            实例运行中：名称、密钥、监听端口、内核与高级参数的改动会在下次启动生效。
          </div>
        ) : null}

        <div className="f3-ws-form f3-setup__form">
          <label className="f3-ws-field">
            <span>实例名 *</span>
            <input
              className="f3-ws-input"
              value={form.name}
              onChange={(event) => set('name', event.target.value)}
              disabled={busy}
            />
          </label>
          <label className="f3-ws-field">
            <span>网络名</span>
            <input
              className="f3-ws-input"
              value={form.networkName}
              onChange={(event) => set('networkName', event.target.value)}
              placeholder="默认与实例名相同"
              disabled={busy}
            />
          </label>
          <label className="f3-ws-field">
            <span>网络密钥</span>
            <input
              className="f3-ws-input"
              type="password"
              value={form.secret}
              onChange={(event) => set('secret', event.target.value)}
              placeholder="留空不轮换"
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
              <option value="tun">TUN 组网</option>
              <option value="proxy">无 TUN 代理</option>
              <option value="relay">仅中转</option>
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
              {form.kernelVersion ? null : <option value="">默认（随全局）</option>}
              {form.kernelVersion &&
              !kernels.some((kernel) => kernel.version === form.kernelVersion) ? (
                <option value={form.kernelVersion}>{form.kernelVersion}</option>
              ) : null}
              {kernels.map((kernel) => (
                <option key={kernel.version} value={kernel.version}>
                  {kernel.version}
                  {kernel.is_stable ? '（stable）' : `（${kernel.channel}）`}
                </option>
              ))}
            </select>
            <span className="f3-form-help">切换后下次启动生效；只列本机已安装的内核</span>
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
                disabled={busy}
              />
            </label>
          ) : null}

          <label className="f3-ws-field">
            <span>TCP 监听</span>
            <input
              className="f3-ws-input f3-mono"
              value={form.tcp}
              onChange={(event) => set('tcp', event.target.value)}
              disabled={busy}
            />
          </label>
          <label className="f3-ws-field">
            <span>UDP 监听</span>
            <input
              className="f3-ws-input f3-mono"
              value={form.udp}
              onChange={(event) => set('udp', event.target.value)}
              disabled={busy}
            />
          </label>
          <label className="f3-ws-field">
            <span>WireGuard 监听</span>
            <input
              className="f3-ws-input f3-mono"
              value={form.wg}
              onChange={(event) => set('wg', event.target.value)}
              disabled={busy}
            />
          </label>
          <div className="f3-ws-field">
            <span>WebSocket</span>
            <label className="f3-ws-check">
              <input
                type="checkbox"
                checked={form.ws}
                onChange={(event) => set('ws', event.target.checked)}
                disabled={busy}
              />
              <span>启用 WS 监听</span>
            </label>
          </div>

          <label className="f3-ws-field f3-ws-field--wide">
            <span>服务器地址（每行一个）</span>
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
              disabled={busy}
            />
          </label>
          <label className="f3-ws-field f3-ws-field--wide">
            <span>代理网段（每行一个 CIDR）</span>
            <textarea
              className="f3-ws-input f3-mono"
              rows={2}
              value={form.proxyNetworks}
              onChange={(event) => set('proxyNetworks', event.target.value)}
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
        </div>

        <div className="f3-ws-note">
          密钥留空表示不轮换；密钥不会回显。对端与代理网段是整体替换。
        </div>
        {error ? <div className="f3-modal__error">{error}</div> : null}
        </div>

        <footer className="f3-modal__foot">
          <button type="button" className="f3-ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="f3-primary"
            onClick={() => void save()}
            disabled={!canSave}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </>
  );
}