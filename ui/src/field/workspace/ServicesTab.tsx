import { useCallback, useEffect, useMemo, useState } from 'react';

import { api, errorText } from '../../api';
import { copyText } from '../../lib/clipboard';
import type {
  AddServiceInput,
  DashboardInstance,
  ServiceKind,
  ServiceView,
} from '../../types';
import { SERVICE_KINDS, SERVICE_META, type WorkspaceNotify } from './shared';

export interface FieldServicesTabProps {
  instances: DashboardInstance[];
  notify: WorkspaceNotify;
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

export function FieldServicesTab({ instances, notify }: FieldServicesTabProps) {
  const [services, setServices] = useState<ServiceView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<ServiceView | 'new' | null>(null);
  const [form, setForm] = useState<FormState>({
    name: '',
    kind: 'http',
    instanceId: '',
    host: '',
    port: '80',
    username: '',
    note: '',
  });
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const tunInstances = useMemo(
    () => instances.filter((instance) => instance.kind === 'tun'),
    [instances],
  );
  const networkInstanceIds = useMemo(
    () => new Set(instances.map((instance) => instance.id)),
    [instances],
  );
  const visible = useMemo(
    () => services.filter((service) => networkInstanceIds.has(service.instance_id)),
    [networkInstanceIds, services],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setServices(await api.listServices());
      setError(null);
    } catch (nextError) {
      setError(errorText(nextError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openNew = () => {
    const fallback = tunInstances[0]?.id ?? '';
    setEditing('new');
    setForm({
      name: '',
      kind: 'http',
      instanceId: fallback,
      host: '',
      port: String(SERVICE_META.http.defaultPort),
      username: '',
      note: '',
    });
    setError(null);
  };

  const openEdit = (service: ServiceView) => {
    setEditing(service);
    setForm({
      name: service.name,
      kind: service.kind,
      instanceId: service.instance_id,
      host: service.host,
      port: String(service.port),
      username: service.username,
      note: service.note,
    });
    setError(null);
  };

  const changeKind = (kind: ServiceKind) => {
    setForm((current) => {
      const previousDefault = SERVICE_META[current.kind].defaultPort;
      const nextDefault = SERVICE_META[kind].defaultPort;
      const port =
        current.port === '' || Number(current.port) === previousDefault
          ? String(nextDefault)
          : current.port;
      return { ...current, kind, port };
    });
  };

  const save = async () => {
    const port = Number(form.port) || 0;
    const valid =
      form.name.trim().length > 0 &&
      form.host.trim().length > 0 &&
      form.instanceId.length > 0 &&
      (form.kind === 'custom' || (port >= 1 && port <= 65535));
    if (!valid) return;
    setSaving(true);
    setError(null);
    try {
      const input: AddServiceInput = {
        name: form.name.trim(),
        kind: form.kind,
        instanceId: form.instanceId,
        host: form.host.trim(),
        port,
        username: form.username.trim(),
        note: form.note.trim(),
      };
      if (editing === 'new') {
        setServices(await api.addService(input));
        notify(`已添加服务「${input.name}」`, 'success');
      } else if (editing) {
        setServices(await api.updateService(editing.id, input));
        notify(`已更新「${input.name}」`, 'success');
      }
      setEditing(null);
    } catch (nextError) {
      const text = errorText(nextError);
      setError(text);
      notify(text, 'error');
    } finally {
      setSaving(false);
    }
  };

  const openService = async (service: ServiceView) => {
    setBusyId(service.id);
    setError(null);
    try {
      notify(await api.openService(service.id), 'info');
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const copyAddress = async (service: ServiceView) => {
    setBusyId(service.id);
    try {
      const text = await api.serviceCopyText(service.id);
      const ok = await copyText(text);
      notify(ok ? `已复制 ${service.address}` : '复制失败，请手动选择', ok ? 'success' : 'error');
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (service: ServiceView) => {
    if (!window.confirm(`删除服务「${service.name}」？\n\n只删这条书签，不影响实例和网络。`)) {
      return;
    }
    setBusyId(service.id);
    try {
      setServices(await api.removeService(service.id));
      notify(`已删除「${service.name}」`, 'info');
      if (editing !== 'new' && editing?.id === service.id) setEditing(null);
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const formValid =
    form.name.trim().length > 0 &&
    form.host.trim().length > 0 &&
    form.instanceId.length > 0 &&
    (form.kind === 'custom' ||
      (Number(form.port) >= 1 && Number(form.port) <= 65535));

  return (
    <div>
      <div className="f3-ws-toolbar">
        <div>
          <h3 className="f3-ws-section__title">服务书签</h3>
          <div className="f3-ws-section__hint">
            {loading ? '正在读取服务…' : `${visible.length} 个地址`} · 进网之后能访问什么
          </div>
        </div>
        <div className="f3-ws-toolbar__group">
          <button type="button" className="f3-ws-btn" onClick={() => void load()} disabled={loading}>
            刷新
          </button>
          <button
            type="button"
            className="f3-ws-btn f3-ws-btn--primary"
            onClick={openNew}
            disabled={tunInstances.length === 0}
            title={tunInstances.length === 0 ? '当前网络没有 TUN 实例' : '添加服务'}
          >
            添加服务
          </button>
        </div>
      </div>

      <div className="f3-ws-note">
        这里只存书签，不改内核配置。实例没运行时仍可保存，但「打开」会失败；
        先启动实例，再访问内网地址。
      </div>

      {error ? <div className="f3-ws-note f3-ws-note--danger">{error}</div> : null}

      {editing ? (
        <section className="f3-ws-editor">
          <div className="f3-ws-editor__head">
            <h4 className="f3-ws-editor__title">
              {editing === 'new' ? '添加服务' : `编辑「${editing.name}」`}
            </h4>
            <button
              type="button"
              className="f3-ws-btn"
              onClick={() => setEditing(null)}
              disabled={saving}
            >
              收起
            </button>
          </div>
          <div className="f3-ws-form">
            <label className="f3-ws-field">
              <span>名称</span>
              <input
                className="f3-ws-input"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="例如：NAS 管理页"
              />
            </label>
            <label className="f3-ws-field">
              <span>类型</span>
              <select
                className="f3-ws-input"
                value={form.kind}
                onChange={(event) => changeKind(event.target.value as ServiceKind)}
              >
                {SERVICE_KINDS.map((kind) => (
                  <option key={kind} value={kind}>
                    {SERVICE_META[kind].label} — {SERVICE_META[kind].hint}
                  </option>
                ))}
              </select>
            </label>
            <label className="f3-ws-field">
              <span>通过哪个实例</span>
              <select
                className="f3-ws-input"
                value={form.instanceId}
                onChange={(event) => setForm({ ...form, instanceId: event.target.value })}
              >
                {tunInstances.length === 0 ? <option value="">没有 TUN 实例</option> : null}
                {tunInstances.map((instance) => (
                  <option key={instance.id} value={instance.id}>
                    {instance.name}（{instance.network_name}）
                  </option>
                ))}
              </select>
            </label>
            <label className="f3-ws-field">
              <span>端口</span>
              <input
                className="f3-ws-input"
                inputMode="numeric"
                value={form.port}
                onChange={(event) => setForm({ ...form, port: event.target.value })}
                placeholder={String(SERVICE_META[form.kind].defaultPort || '')}
              />
            </label>
            <label className="f3-ws-field">
              <span>主机 / 虚拟地址</span>
              <input
                className="f3-ws-input"
                value={form.host}
                onChange={(event) => setForm({ ...form, host: event.target.value })}
                placeholder="10.126.126.2"
              />
            </label>
            <label className="f3-ws-field">
              <span>用户名（可选）</span>
              <input
                className="f3-ws-input"
                value={form.username}
                onChange={(event) => setForm({ ...form, username: event.target.value })}
                placeholder="登录时用"
              />
            </label>
            <label className="f3-ws-field f3-ws-field--wide">
              <span>备注（可选）</span>
              <input
                className="f3-ws-input"
                value={form.note}
                onChange={(event) => setForm({ ...form, note: event.target.value })}
                placeholder="用途、账号提示"
              />
            </label>
          </div>
          <div className="f3-ws-editor__foot">
            <button
              type="button"
              className="f3-ws-btn f3-ws-btn--primary"
              onClick={() => void save()}
              disabled={saving || !formValid}
            >
              {saving ? '保存中…' : '保存'}
            </button>
            <button
              type="button"
              className="f3-ws-btn"
              onClick={() => setEditing(null)}
              disabled={saving}
            >
              取消
            </button>
          </div>
        </section>
      ) : null}

      {tunInstances.length === 0 ? (
        <div className="f3-ws-note f3-ws-note--warning">
          当前网络没有 TUN 实例。先到旧版新建一个 TUN 实例，服务才有可访问的虚拟网。
        </div>
      ) : null}

      {loading ? (
        <div className="f3-ws-empty">正在读取服务…</div>
      ) : visible.length === 0 ? (
        <div className="f3-ws-empty">还没有服务。把常用网页、桌面和终端记成书签。</div>
      ) : (
        <div className="f3-ws-list">
          {visible.map((service) => {
            const meta = SERVICE_META[service.kind];
            const busy = busyId === service.id;
            return (
              <div key={service.id} className="f3-ws-row">
                <div className="f3-ws-row__main">
                  <div className="f3-ws-row__name">
                    {service.name}
                    <span className="f3-ws-badge f3-ws-badge--teal">{meta.label}</span>
                    <span
                      className={`f3-ws-badge${
                        service.instance_running ? '' : ' f3-ws-badge--warning'
                      }`}
                    >
                      {service.instance_running ? '实例运行中' : '实例未运行'}
                    </span>
                  </div>
                  <div className="f3-ws-row__meta">
                    <span className="f3-mono">{service.address}</span>
                    <span>{service.instance_name}</span>
                    {service.username ? <span>{service.username}</span> : null}
                    {service.note ? <span>{service.note}</span> : null}
                  </div>
                </div>
                <div className="f3-ws-row__meta">
                  {service.instance_running ? '地址可达' : '启动实例后可访问'}
                </div>
                <div className="f3-ws-row__actions">
                  <button
                    type="button"
                    className="f3-ws-btn"
                    onClick={() => void openService(service)}
                    disabled={busy || service.kind === 'custom'}
                    title={service.kind === 'custom' ? '自定义服务只复制地址' : meta.hint}
                  >
                    打开
                  </button>
                  <button
                    type="button"
                    className="f3-ws-btn"
                    onClick={() => void copyAddress(service)}
                    disabled={busy}
                  >
                    复制
                  </button>
                  <button type="button" className="f3-ws-btn" onClick={() => openEdit(service)}>
                    编辑
                  </button>
                  <button
                    type="button"
                    className="f3-ws-btn f3-ws-btn--danger"
                    onClick={() => void remove(service)}
                    disabled={busy}
                  >
                    删除
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}