import { useCallback, useEffect, useMemo, useState } from 'react';

import { api, errorText } from '../api';
import type { AddServiceInput, InstanceView, ServiceKind, ServiceView } from '../types';

interface Props {
  /** 现有实例：服务只能挂在 TUN 实例上（只有它真的进了虚拟网）。 */
  instances: InstanceView[];
}

const KIND_META: Record<
  ServiceKind,
  { label: string; defaultPort: number; hint: string }
> = {
  http: { label: 'HTTP', defaultPort: 80, hint: '浏览器打开' },
  https: { label: 'HTTPS', defaultPort: 443, hint: '浏览器打开（自签证书会提示）' },
  rdp: { label: '远程桌面', defaultPort: 3389, hint: '调用 mstsc' },
  ssh: { label: 'SSH', defaultPort: 22, hint: '在新终端里 ssh' },
  smb: { label: '共享文件夹', defaultPort: 445, hint: '资源管理器打开 \\\\主机' },
  custom: { label: '自定义', defaultPort: 0, hint: '只复制地址，不自动打开' },
};

const KIND_ORDER: ServiceKind[] = ['http', 'https', 'rdp', 'ssh', 'smb', 'custom'];

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // WebView 里 clipboard 权限可能被拒：退回到 textarea + execCommand。
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
}

interface FormState {
  name: string;
  kind: ServiceKind;
  instanceId: string;
  host: string;
  port: string;
  username: string;
  note: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  kind: 'http',
  instanceId: '',
  host: '',
  port: '80',
  username: '',
  note: '',
};

/**
 * 服务页。
 *
 * 回答一个问题：**进网之后能访问什么**。每条服务只是一个书签 + 打开方式，
 * 不改内核参数、不占端口。实例没跑时允许保存，但卡片会明确提示「先启动实例」。
 */
export function ServicesView({ instances }: Props) {
  const [services, setServices] = useState<ServiceView[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<ServiceView | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  /** 可达性：id -> 结果。只测实例在跑的服务——没连上时测内网地址必然失败，标「离线」是误导。 */
  const [probe, setProbe] = useState<Record<string, { ok: boolean; ms: number }>>({});
  const [saving, setSaving] = useState(false);

  const tunInstances = useMemo(() => instances.filter((i) => i.kind === 'tun'), [instances]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setServices(await api.listServices());
      setErr(null);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const targets = services
      .filter((s) => s.instance_running && !s.instance_id?.startsWith?.('__'))
      .map((s) => ({ id: s.id, host: s.host, port: s.port }))
      .filter((x) => Boolean(x.host));
    if (targets.length === 0) {
      setProbe({});
      return;
    }
    let alive = true;
    const run = () => {
      void api
        .probeEndpoints(targets)
        .then((list) => {
          if (!alive) return;
          const next: Record<string, { ok: boolean; ms: number }> = {};
          for (const r of list) next[r.id] = { ok: r.ok, ms: r.latency_ms };
          setProbe(next);
        })
        .catch(() => {
          /* 探测失败不影响列表 */
        });
    };
    run();
    const timer = window.setInterval(run, 20_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [services]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  function openNew() {
    setEditing('new');
    setForm({ ...EMPTY_FORM, instanceId: tunInstances[0]?.id ?? '' });
    setErr(null);
    setInfo(null);
  }

  function openEdit(s: ServiceView) {
    setEditing(s);
    setForm({
      name: s.name,
      kind: s.kind,
      instanceId: s.instance_id,
      host: s.host,
      port: String(s.port),
      username: s.username,
      note: s.note,
    });
    setErr(null);
    setInfo(null);
  }

  function changeKind(kind: ServiceKind) {
    setForm((f) => {
      const prevDefault = KIND_META[f.kind].defaultPort;
      const nextDefault = KIND_META[kind].defaultPort;
      const port =
        f.port === '' || Number(f.port) === prevDefault ? String(nextDefault) : f.port;
      return { ...f, kind, port };
    });
  }

  async function save() {
    setSaving(true);
    setErr(null);
    try {
      const input: AddServiceInput = {
        name: form.name.trim(),
        kind: form.kind,
        instanceId: form.instanceId,
        host: form.host.trim(),
        port: Number(form.port) || 0,
        username: form.username.trim(),
        note: form.note.trim(),
      };
      if (editing === 'new') {
        setServices(await api.addService(input));
        setInfo(`已添加「${input.name}」`);
      } else if (editing) {
        setServices(await api.updateService(editing.id, input));
        setInfo(`已更新「${input.name}」`);
      }
      setEditing(null);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  async function open(s: ServiceView) {
    setBusyId(s.id);
    setErr(null);
    try {
      setInfo(await api.openService(s.id));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusyId(null);
    }
  }

  async function copy(s: ServiceView) {
    setBusyId(s.id);
    setErr(null);
    try {
      await copyText(await api.serviceCopyText(s.id));
      setInfo(`已复制 ${s.name} 的地址`);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(s: ServiceView) {
    if (!window.confirm(`删除服务「${s.name}」？\n\n只删这条书签，不影响实例和网络。`)) return;
    setBusyId(s.id);
    setErr(null);
    try {
      setServices(await api.removeService(s.id));
      setInfo(`已删除「${s.name}」`);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusyId(null);
    }
  }

  const formValid =
    form.name.trim().length > 0 &&
    form.host.trim().length > 0 &&
    form.instanceId.length > 0 &&
    (form.kind === 'custom' || (Number(form.port) >= 1 && Number(form.port) <= 65535));

  return (
    <main className="services-page">
      <header className="settings-head">
        <div>
          <h1>服务</h1>
          <p className="dim">
            进虚拟网之后能访问的网页、桌面和终端。这里只存书签，不改内核配置。
          </p>
        </div>
        <div className="services-head-actions">
          <button className="ghost" onClick={() => void refresh()} disabled={loading}>
            刷新
          </button>
          <button onClick={openNew} disabled={tunInstances.length === 0}>
            新建服务
          </button>
        </div>
      </header>

      {tunInstances.length === 0 && (
        <div className="panel pad dim">
          还没有 TUN 实例。服务要挂在一个进入虚拟网的实例上，先去「新建实例」建一个。
        </div>
      )}

      {err && <div className="banner banner-error">{err}</div>}
      {info && <div className="banner banner-info">{info}</div>}

      {loading ? (
        <div className="panel empty">正在读取服务…</div>
      ) : services.length === 0 ? (
        <div className="panel empty services-empty">
          <h2>还没有服务</h2>
          <p className="dim">
            把常用入口存成书签：NAS 管理页、办公室远程桌面、开发机 SSH。
            <br />
            下次进网点一下就能打开，不用再记 IP。
          </p>
          <button onClick={openNew} disabled={tunInstances.length === 0}>
            新建第一个服务
          </button>
        </div>
      ) : (
        <div className="svc-grid">
          {services.map((s) => {
            const meta = KIND_META[s.kind] ?? KIND_META.custom;
            const missing = !s.instance_name;
            return (
              <article key={s.id} className={`svc-card${missing ? ' is-orphan' : ''}`}>
                <div className="svc-head">
                  <span className={`svc-kind kind-${s.kind}`}>{meta.label}</span>
                  <h3>{s.name}</h3>
                </div>
                <div className="svc-address mono" title={s.address}>
                  {s.address}
                </div>
                <div className="svc-meta">
                  {missing ? (
                    <span className="warn-text">实例已删除（仍可复制地址）</span>
                  ) : (
                    <>
                      <span className={`svc-dot${s.instance_running ? ' is-on' : ''}`} />
                      <span className="dim small">
                        经 {s.instance_name}
                        {s.instance_running ? '' : ' · 实例未运行'}
                      </span>
                      {probe[s.id] && (
                        <span className={`probe-dot ${probe[s.id].ok ? 'is-ok' : 'is-bad'}`}>
                          {probe[s.id].ok ? `${probe[s.id].ms} ms` : '不可达'}
                        </span>
                      )}
                    </>
                  )}
                </div>
                {s.note && <p className="svc-note dim small">{s.note}</p>}
                <div className="svc-actions">
                  {s.kind !== 'custom' && (
                    <button
                      className="small primary"
                      disabled={busyId === s.id || missing || !s.instance_running}
                      onClick={() => void open(s)}
                      title={
                        missing
                          ? '目标实例已删除'
                          : s.instance_running
                            ? meta.hint
                            : '目标实例未运行，先启动实例再打开'
                      }
                    >
                      打开
                    </button>
                  )}
                  <button
                    className="ghost small"
                    disabled={busyId === s.id}
                    onClick={() => void copy(s)}
                  >
                    复制
                  </button>
                  <button className="ghost small" onClick={() => openEdit(s)}>
                    编辑
                  </button>
                  <button
                    className="ghost small danger"
                    disabled={busyId === s.id}
                    onClick={() => void remove(s)}
                  >
                    删除
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
            <header className="modal-head">
              <h2>{editing === 'new' ? '新建服务' : `编辑「${editing.name}」`}</h2>
              <button className="ghost small" onClick={() => setEditing(null)} disabled={saving}>
                关闭
              </button>
            </header>
            <div className="modal-body">
              <div className="form-grid">
                <label className="field">
                  <span>名称</span>
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="例如：NAS 管理页"
                    autoFocus
                  />
                </label>
                <label className="field">
                  <span>类型</span>
                  <select
                    value={form.kind}
                    onChange={(e) => changeKind(e.target.value as ServiceKind)}
                  >
                    {KIND_ORDER.map((k) => (
                      <option key={k} value={k}>
                        {KIND_META[k].label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>通过哪个实例进网</span>
                  <select
                    value={form.instanceId}
                    onChange={(e) => setForm({ ...form, instanceId: e.target.value })}
                  >
                    {tunInstances.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}（{i.network_name}）
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>虚拟 IP / 主机名</span>
                  <input
                    value={form.host}
                    onChange={(e) => setForm({ ...form, host: e.target.value })}
                    placeholder="10.126.126.5"
                    className="mono"
                  />
                </label>
                <label className="field">
                  <span>端口</span>
                  <input
                    value={form.port}
                    onChange={(e) => setForm({ ...form, port: e.target.value })}
                    placeholder={String(KIND_META[form.kind].defaultPort)}
                    inputMode="numeric"
                    className="mono"
                  />
                </label>
                {(form.kind === 'ssh' || form.kind === 'rdp') && (
                  <label className="field">
                    <span>登录名（可选）</span>
                    <input
                      value={form.username}
                      onChange={(e) => setForm({ ...form, username: e.target.value })}
                      placeholder={form.kind === 'ssh' ? 'root' : 'Administrator'}
                      className="mono"
                    />
                  </label>
                )}
                <label className="field field-wide">
                  <span>备注（可选）</span>
                  <input
                    value={form.note}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                    placeholder="这是干什么用的、账号找谁要"
                  />
                </label>
              </div>
              <p className="dim small">{KIND_META[form.kind].hint}。</p>
              <div className="modal-foot-inline">
                <button disabled={saving || !formValid} onClick={() => void save()}>
                  {saving ? '保存中…' : '保存'}
                </button>
                <button className="ghost" onClick={() => setEditing(null)} disabled={saving}>
                  取消
                </button>
              </div>
              {err && <div className="banner banner-error modal-err">{err}</div>}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
