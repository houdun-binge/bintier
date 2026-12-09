import { useEffect, useMemo, useState } from 'react';

import { api, errorText } from '../api';
import type {
  AdvancedFlags,
  CreateInstanceInput,
  InstanceKind,
  InstanceView,
  UpdateInstanceInput,
} from '../types';
import { defaultAdvanced } from '../types';
import { decodeShare, isShareLink } from '../share';
import { AdvancedFields } from './AdvancedFields';

interface Props {
  /** `null` = 新建；有值 = 编辑该实例。 */
  instance: InstanceView | null;
  onClose: () => void;
  /** 创建 / 更新成功后回调（返回值是完整的 InstanceView）。 */
  onSaved: (view: InstanceView) => void;
}

interface FormState {
  name: string;
  networkName: string;
  secret: string;
  ipv4: string;
  dhcp: boolean;
  tcp: string;
  udp: string;
  wg: string;
  ws: boolean;
  peers: string;
  proxyNetworks: string;
  advanced: AdvancedFlags;
}

function emptyForm(): FormState {
  return {
    name: '',
    networkName: '',
    secret: '',
    ipv4: '',
    // 默认 DHCP 自动分配：用户只填名字和服务器就能组网
    dhcp: true,
    tcp: '11010',
    udp: '11010',
    wg: '0',
    ws: false,
    peers: '',
    proxyNetworks: '',
    advanced: defaultAdvanced(),
  };
}

/** 按地址填写方式自动推断组网类型，不让用户二选一。 */
function deriveKind(f: FormState): InstanceKind {
  return f.dhcp || f.ipv4.trim().length > 0 ? 'tun' : 'relay';
}

function formFromInstance(v: InstanceView): FormState {
  return {
    name: v.name,
    networkName: v.network_name,
    secret: '', // 编辑时不回显密钥；留空 = 不轮换
    ipv4: v.ipv4 ?? '',
    dhcp: v.dhcp,
    tcp: String(v.listeners.tcp),
    udp: String(v.listeners.udp),
    wg: String(v.listeners.wg),
    ws: v.listeners.ws,
    peers: v.peers.map((p) => p.uri).join('\n'),
    proxyNetworks: v.proxy_networks.map((p) => p.cidr).join('\n'),
    advanced: { ...defaultAdvanced(), ...(v.advanced ?? {}) },
  };
}

function parseLines(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parsePort(s: string, fallback: number): number {
  const n = Number(s.trim());
  return Number.isInteger(n) && n >= 0 && n <= 65535 ? n : fallback;
}

/** 粘贴 `bin://` 分享链接并填入表单。 */
function ShareImport({ onApply }: { onApply: (p: ReturnType<typeof decodeShare>) => void }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="share-import">
      <div className="dim small">粘贴分享链接（bin://）快速填入</div>
      <div className="share-import-row">
        <input
          className="mono"
          placeholder="bin://… 或 bineasytier://…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="button"
          disabled={!text.trim()}
          onClick={() => {
            try {
              if (!isShareLink(text)) {
                setMsg('不是 bin:// 链接');
                return;
              }
              onApply(decodeShare(text));
              setMsg('已填入');
            } catch (e) {
              setMsg(e instanceof Error ? e.message : '解析失败');
            }
          }}
        >
          填入
        </button>
      </div>
      {msg && <div className="dim small">{msg}</div>}
    </div>
  );
}

/**
 * 新建 / 编辑实例。
 *
 * 关键约定：
 * - 密钥只进不出：编辑态留空表示「不轮换」，绝不回显；
 * - peers / 代理网段是**整体替换**（后端语义），文本框按行输入；
 * - 运行中禁止改网络标识类字段（后端会拒，这里提前禁用并提示）。
 */
export function InstanceDialog({ instance, onClose, onSaved }: Props) {
  const editing = instance !== null;
  const running = instance?.status.state === 'running';
  const [form, setForm] = useState<FormState>(() =>
    instance ? formFromInstance(instance) : emptyForm(),
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [touchedName, setTouchedName] = useState(false);
  const [advOpen, setAdvOpen] = useState(false);

  // 新建时 networkName 默认跟随 name，直到用户手动改过。
  useEffect(() => {
    if (!editing && !touchedName) {
      setForm((f) => ({ ...f, networkName: f.name }));
    }
  }, [form.name, editing, touchedName]);

  const nameOk = form.name.trim().length > 0;
  const secretOk = editing || form.secret.trim().length > 0;
  const canSave = nameOk && secretOk && !busy;

  const peersPreview = useMemo(() => parseLines(form.peers), [form.peers]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  async function submit() {
    if (!canSave) return;
    setBusy(true);
    setErr(null);
    try {
      const listeners = {
        tcp: parsePort(form.tcp, 11010),
        udp: parsePort(form.udp, 11010),
        wg: parsePort(form.wg, 0),
        ws: form.ws,
      };
      const peers = parseLines(form.peers);
      const proxyNetworks = parseLines(form.proxyNetworks);
      const kind = deriveKind(form);
      const advanced = form.advanced;

      if (editing && instance) {
        const patch: UpdateInstanceInput = {
          name: form.name.trim(),
          networkName: form.networkName.trim() || form.name.trim(),
          kind,
          // relay 必须清空 ipv4；tun + DHCP 也不写死地址
          ipv4: kind === 'tun' && !form.dhcp ? form.ipv4.trim() : '',
          dhcp: kind === 'tun' && form.dhcp,
          listeners,
          peers,
          proxyNetworks,
          advanced,
        };
        const secret = form.secret.trim();
        if (secret) patch.secret = secret;
        onSaved(await api.update(instance.id, patch));
      } else {
        const input: CreateInstanceInput = {
          name: form.name.trim(),
          networkName: form.networkName.trim() || form.name.trim(),
          secret: form.secret.trim(),
          kind,
          ipv4: kind === 'tun' && !form.dhcp ? form.ipv4.trim() || undefined : undefined,
          dhcp: kind === 'tun' && form.dhcp,
          listeners,
          peers,
          proxyNetworks,
          advanced,
        };
        onSaved(await api.create(input));
      }
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>{editing ? `编辑 ${instance!.name}` : '新建实例'}</h2>
          <button className="ghost small" onClick={onClose} disabled={busy}>
            关闭
          </button>
        </header>

        {running && (
          <div className="banner banner-info" style={{ margin: '0 16px' }}>
            实例运行中：网络标识（名称 / 密钥 / 监听端口）改动会在下次启动生效。
          </div>
        )}

        <div className="modal-body">
          {!editing && (
            <ShareImport
              onApply={(p) => {
                setForm((f) => ({
                  ...f,
                  name: p.name || f.name,
                  networkName: p.network_name || p.name || f.networkName,
                  secret: p.secret ?? f.secret,
                  ipv4: p.ipv4 ?? '',
                  dhcp: p.dhcp ?? true,
                  tcp: String(p.listeners?.tcp ?? 11010),
                  udp: String(p.listeners?.udp ?? 11010),
                  wg: String(p.listeners?.wg ?? 0),
                  ws: !!p.listeners?.ws,
                  peers: (p.peers ?? []).join('\n'),
                  proxyNetworks: (p.proxy_networks ?? []).join('\n'),
                }));
                setTouchedName(true);
              }}
            />
          )}

          <div className="form-grid">
            <label className="field">
              <span>名称 *</span>
              <input
                value={form.name}
                onChange={(e) => {
                  setTouchedName(true);
                  set('name', e.target.value);
                }}
                placeholder="home-lan"
                autoFocus
              />
            </label>

            <label className="field">
              <span>network_name</span>
              <input
                value={form.networkName}
                onChange={(e) => {
                  setTouchedName(true);
                  set('networkName', e.target.value);
                }}
                placeholder="默认与名称相同"
              />
            </label>

            <label className="field">
              <span>密钥 {editing ? '（留空不轮换）' : '*'}</span>
              <input
                type="password"
                value={form.secret}
                onChange={(e) => set('secret', e.target.value)}
                placeholder={editing ? '不修改' : '网络密钥'}
                autoComplete="new-password"
              />
            </label>

            <label className="field">
              <span>虚拟地址</span>
              <div className="seg">
                <button
                  type="button"
                  className={form.dhcp ? 'is-on' : 'ghost'}
                  onClick={() => set('dhcp', true)}
                >
                  自动分配（DHCP）
                </button>
                <button
                  type="button"
                  className={!form.dhcp ? 'is-on' : 'ghost'}
                  onClick={() => set('dhcp', false)}
                >
                  手动指定
                </button>
              </div>
            </label>

            {!form.dhcp && (
              <label className="field">
                <span>静态 IPv4</span>
                <input
                  value={form.ipv4}
                  onChange={(e) => set('ipv4', e.target.value)}
                  placeholder="10.144.144.2（留空 = 仅中转，不建虚拟网卡）"
                  className="mono"
                />
              </label>
            )}

            <label className="field">
              <span>组网类型</span>
              <div className="field-static">
                {deriveKind(form) === 'tun' ? 'TUN 组网（自动）' : '仅中转（自动）'}
                <span className="dim small">
                  {deriveKind(form) === 'tun'
                    ? '按虚拟地址自动选定，无需手动切换'
                    : '未分配虚拟地址时只做转发，不创建网卡'}
                </span>
              </div>
            </label>

            <label className="field field-check">
              <input
                type="checkbox"
                checked={form.advanced.latency_first}
                onChange={(e) =>
                  set('advanced', { ...form.advanced, latency_first: e.target.checked })
                }
              />
              <span>低延迟优先</span>
            </label>
            <label className="field field-check">
              <input
                type="checkbox"
                checked={form.advanced.private_mode}
                onChange={(e) =>
                  set('advanced', { ...form.advanced, private_mode: e.target.checked })
                }
              />
              <span>私有模式</span>
            </label>

            <label className="field">
              <span>TCP 监听</span>
              <input value={form.tcp} onChange={(e) => set('tcp', e.target.value)} className="mono" />
            </label>
            <label className="field">
              <span>UDP 监听</span>
              <input value={form.udp} onChange={(e) => set('udp', e.target.value)} className="mono" />
            </label>
            <label className="field">
              <span>WireGuard（0=关）</span>
              <input value={form.wg} onChange={(e) => set('wg', e.target.value)} className="mono" />
            </label>
            <label className="field field-check">
              <input type="checkbox" checked={form.ws} onChange={(e) => set('ws', e.target.checked)} />
              <span>WebSocket 监听</span>
            </label>
          </div>

          <label className="field">
            <span>服务器地址（每行一个）</span>
            <textarea
              rows={3}
              value={form.peers}
              onChange={(e) => set('peers', e.target.value)}
              placeholder={'tcp://your-server.example:11010\ntcp://10.0.0.1:11010'}
              className="mono"
            />
            <span className="dim small">
              {peersPreview.length > 0
                ? `将连接 ${peersPreview.length} 个服务器`
                : '填 EasyTier 服务器或中转节点，可留空'}
            </span>
          </label>

          <label className="field">
            <span>代理网段（每行一个 CIDR）</span>
            <textarea
              rows={2}
              value={form.proxyNetworks}
              onChange={(e) => set('proxyNetworks', e.target.value)}
              placeholder="192.168.1.0/24"
              className="mono"
            />
          </label>

          <div className="adv-toggle-row">
            <button type="button" className="ghost" onClick={() => setAdvOpen((v) => !v)}>
              {advOpen ? '收起高级设置 ↑' : '更多高级设置 ↓'}
            </button>
            <span className="dim small">传输 / P2P / 性能 / 网络服务 / 安全</span>
          </div>
          {advOpen && (
            <AdvancedFields
              value={form.advanced}
              onChange={(next) => set('advanced', next)}
            />
          )}
        </div>

        {err && <div className="banner banner-error modal-err">{err}</div>}

        <footer className="modal-foot">
          <button className="ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <button onClick={submit} disabled={!canSave}>
            {busy ? '保存中…' : editing ? '保存修改' : '创建'}
          </button>
        </footer>
      </div>
    </div>
  );
}
