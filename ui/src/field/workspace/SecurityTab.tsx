import { useCallback, useEffect, useState } from 'react';

import { api, errorText } from '../../api';
import type {
  AclAction,
  AclDirection,
  AclProtocol,
  AclRuleView,
  SystemView,
  UpsertAclRuleInput,
} from '../../types';
import {
  ACTION_LABEL,
  DIRECTION_LABEL,
  PROTOCOL_LABEL,
  type WorkspaceNotify,
} from './shared';

export interface FieldSecurityTabProps {
  notify: WorkspaceNotify;
}

interface FormState {
  name: string;
  enabled: boolean;
  action: AclAction;
  direction: AclDirection;
  protocol: AclProtocol;
  port: string;
  remoteCidr: string;
  note: string;
}

const EMPTY_FORM: FormState = {
  name: '',
  enabled: true,
  action: 'allow',
  direction: 'in',
  protocol: 'tcp',
  port: '',
  remoteCidr: '10.126.126.0/24',
  note: '',
};

export function FieldSecurityTab({ notify }: FieldSecurityTabProps) {
  const [rules, setRules] = useState<AclRuleView[]>([]);
  const [system, setSystem] = useState<SystemView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<AclRuleView | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [script, setScript] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [nextRules, nextSystem] = await Promise.all([api.aclRules(), api.systemInfo()]);
      setRules(nextRules);
      setSystem(nextSystem);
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
    setEditing('new');
    setForm(EMPTY_FORM);
    setError(null);
  };

  const openEdit = (rule: AclRuleView) => {
    setEditing(rule);
    setForm({
      name: rule.name,
      enabled: rule.enabled,
      action: rule.action,
      direction: rule.direction,
      protocol: rule.protocol,
      port: rule.local_port === null ? '' : String(rule.local_port),
      remoteCidr: rule.remote_cidr,
      note: rule.note,
    });
    setError(null);
  };

  const save = async () => {
    const port = Number(form.port);
    const valid =
      form.name.trim().length > 0 &&
      form.remoteCidr.trim().length > 0 &&
      (form.protocol === 'any' ||
        form.port.trim() === '' ||
        (port >= 1 && port <= 65535));
    if (!valid) return;
    setSaving(true);
    setError(null);
    try {
      const input: UpsertAclRuleInput = {
        name: form.name.trim(),
        enabled: form.enabled,
        action: form.action,
        direction: form.direction,
        protocol: form.protocol,
        localPort:
          form.protocol === 'any' || form.port.trim() === '' ? null : port,
        remoteCidr: form.remoteCidr.trim(),
        note: form.note.trim(),
      };
      if (editing === 'new') {
        setRules(await api.upsertAclRule(input));
        notify(`已添加规则「${input.name}」，应用后生效`, 'success');
      } else if (editing) {
        setRules(await api.upsertAclRule(input, editing.id));
        notify(`已更新「${input.name}」，记得重新应用`, 'success');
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

  const toggle = async (rule: AclRuleView) => {
    setBusyId(rule.id);
    try {
      setRules(
        await api.upsertAclRule(
          {
            name: rule.name,
            enabled: !rule.enabled,
            action: rule.action,
            direction: rule.direction,
            protocol: rule.protocol,
            localPort: rule.local_port,
            remoteCidr: rule.remote_cidr,
            note: rule.note,
          },
          rule.id,
        ),
      );
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (rule: AclRuleView) => {
    if (!window.confirm(`删除规则「${rule.name}」？\n\n已写入防火墙的旧规则会在下次应用时清掉。`)) {
      return;
    }
    setBusyId(rule.id);
    try {
      setRules(await api.removeAclRule(rule.id));
      notify(`已删除「${rule.name}」`, 'info');
      if (editing !== 'new' && editing?.id === rule.id) setEditing(null);
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setBusyId(null);
    }
  };

  const preview = async () => {
    setError(null);
    try {
      setScript(await api.previewAcl());
      notify('已生成防火墙脚本预览', 'info');
    } catch (nextError) {
      const text = errorText(nextError);
      setError(text);
      notify(text, 'error');
    }
  };

  const apply = async () => {
    const enabled = rules.filter((rule) => rule.enabled).length;
    if (
      !window.confirm(
        `将重写本机防火墙里全部「BinTier ACL」规则（本次 ${enabled} 条）。\n\n只影响这台电脑，不会改动其他成员。继续？`,
      )
    ) {
      return;
    }
    setApplying(true);
    setError(null);
    try {
      const result = await api.applyAcl();
      setScript(result.script);
      notify(`已应用 ${result.applied} 条规则到本机防火墙`, 'success');
    } catch (nextError) {
      const text = errorText(nextError);
      setError(text);
      notify(text, 'error');
    } finally {
      setApplying(false);
    }
  };

  const restartElevated = async () => {
    if (!window.confirm('以管理员身份重启 BinTier？正在运行的实例会被妥善停止。')) return;
    try {
      await api.restartElevated();
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    }
  };

  const formValid =
    form.name.trim().length > 0 &&
    form.remoteCidr.trim().length > 0 &&
    (form.protocol === 'any' ||
      form.port.trim() === '' ||
      (Number(form.port) >= 1 && Number(form.port) <= 65535));

  return (
    <div>
      <div className="f3-ws-toolbar">
        <div>
          <h3 className="f3-ws-section__title">本机安全规则</h3>
          <div className="f3-ws-section__hint">
            {loading ? '正在读取规则…' : `${rules.filter((rule) => rule.enabled).length}/${rules.length} 条启用`} ·
            Windows 防火墙代偿
          </div>
        </div>
        <div className="f3-ws-toolbar__group">
          <button type="button" className="f3-ws-btn" onClick={() => void preview()}>
            预览命令
          </button>
          <button
            type="button"
            className="f3-ws-btn"
            onClick={() => void apply()}
            disabled={applying || rules.length === 0}
          >
            {applying ? '应用中…' : '应用规则'}
          </button>
          <button type="button" className="f3-ws-btn f3-ws-btn--primary" onClick={openNew}>
            新建规则
          </button>
        </div>
      </div>

      <div className="f3-ws-note">
        <strong>本机代偿，不是网络级 ACL。</strong>
        EasyTier 2.6.4 没有标签 ACL；这里只把规则写进当前电脑的 Windows 防火墙，
        同网络其他成员不受影响。远端地址只允许私有 / 虚拟网段，避免误伤公网。
      </div>

      {system && !system.elevated ? (
        <div className="f3-ws-note f3-ws-note--warning">
          应用规则需要管理员权限。当前未提权。
          <button
            type="button"
            className="f3-ws-btn"
            style={{ marginLeft: 10 }}
            onClick={() => void restartElevated()}
          >
            以管理员重启
          </button>
        </div>
      ) : null}

      {error ? <div className="f3-ws-note f3-ws-note--danger">{error}</div> : null}

      {editing ? (
        <section className="f3-ws-editor">
          <div className="f3-ws-editor__head">
            <h4 className="f3-ws-editor__title">
              {editing === 'new' ? '新建防火墙规则' : `编辑「${editing.name}」`}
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
              <span>规则名</span>
              <input
                className="f3-ws-input"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="例如：只允许家里访问 NAS"
              />
            </label>
            <label className="f3-ws-field">
              <span>动作</span>
              <select
                className="f3-ws-input"
                value={form.action}
                onChange={(event) =>
                  setForm({ ...form, action: event.target.value as AclAction })
                }
              >
                <option value="allow">允许</option>
                <option value="block">阻止</option>
              </select>
            </label>
            <label className="f3-ws-field">
              <span>方向</span>
              <select
                className="f3-ws-input"
                value={form.direction}
                onChange={(event) =>
                  setForm({ ...form, direction: event.target.value as AclDirection })
                }
              >
                <option value="in">入站</option>
                <option value="out">出站</option>
              </select>
            </label>
            <label className="f3-ws-field">
              <span>协议</span>
              <select
                className="f3-ws-input"
                value={form.protocol}
                onChange={(event) =>
                  setForm({ ...form, protocol: event.target.value as AclProtocol })
                }
              >
                <option value="tcp">TCP</option>
                <option value="udp">UDP</option>
                <option value="any">任意</option>
              </select>
            </label>
            <label className="f3-ws-field">
              <span>本机端口（可选）</span>
              <input
                className="f3-ws-input"
                inputMode="numeric"
                value={form.port}
                onChange={(event) => setForm({ ...form, port: event.target.value })}
                placeholder="留空表示全部"
                disabled={form.protocol === 'any'}
              />
            </label>
            <label className="f3-ws-field">
              <span>远端网段</span>
              <input
                className="f3-ws-input"
                value={form.remoteCidr}
                onChange={(event) => setForm({ ...form, remoteCidr: event.target.value })}
                placeholder="10.126.126.0/24"
              />
            </label>
            <label className="f3-ws-field f3-ws-field--wide">
              <span>备注（可选）</span>
              <input
                className="f3-ws-input"
                value={form.note}
                onChange={(event) => setForm({ ...form, note: event.target.value })}
                placeholder="这条规则解决什么问题"
              />
            </label>
            <div className="f3-ws-field f3-ws-field--wide">
              <span>状态</span>
              <label className="f3-ws-check">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(event) => setForm({ ...form, enabled: event.target.checked })}
                />
                <span>启用这条规则（保存后仍需点「应用规则」写入防火墙）</span>
              </label>
            </div>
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

      {script ? (
        <section className="f3-ws-section">
          <div className="f3-ws-section__head">
            <h3 className="f3-ws-section__title">脚本预览</h3>
            <button type="button" className="f3-ws-btn" onClick={() => setScript(null)}>
              收起
            </button>
          </div>
          <pre className="f3-ws-pre">{script}</pre>
        </section>
      ) : null}

      {loading ? (
        <div className="f3-ws-empty">正在读取规则…</div>
      ) : rules.length === 0 ? (
        <div className="f3-ws-empty">还没有规则。先建一条允许或阻止规则。</div>
      ) : (
        <div className="f3-ws-list">
          {rules.map((rule) => {
            const busy = busyId === rule.id;
            return (
              <div key={rule.id} className="f3-ws-row f3-ws-row--wide">
                <div className="f3-ws-row__main">
                  <div className="f3-ws-row__name">
                    {rule.name}
                    <span
                      className={`f3-ws-badge ${
                        rule.action === 'allow' ? 'f3-ws-badge--teal' : 'f3-ws-badge--danger'
                      }`}
                    >
                      {ACTION_LABEL[rule.action]}
                    </span>
                    <span className="f3-ws-badge">
                      {DIRECTION_LABEL[rule.direction]} · {PROTOCOL_LABEL[rule.protocol]}
                      {rule.local_port !== null ? ` :${rule.local_port}` : ''}
                    </span>
                    <span
                      className={`f3-ws-badge${rule.enabled ? ' f3-ws-badge--accent' : ''}`}
                    >
                      {rule.enabled ? '已启用' : '已停用'}
                    </span>
                  </div>
                  <div className="f3-ws-row__meta">
                    <span className="f3-mono">{rule.remote_cidr}</span>
                    <span>{rule.port_label}</span>
                    {rule.note ? <span>{rule.note}</span> : null}
                  </div>
                </div>
                <div className="f3-ws-row__meta">只影响这台电脑</div>
                <div className="f3-ws-row__actions">
                  <button
                    type="button"
                    className={`f3-ws-btn${rule.enabled ? ' f3-ws-btn--on' : ''}`}
                    onClick={() => void toggle(rule)}
                    disabled={busy}
                  >
                    {busy ? '…' : rule.enabled ? '停用' : '启用'}
                  </button>
                  <button type="button" className="f3-ws-btn" onClick={() => openEdit(rule)}>
                    编辑
                  </button>
                  <button
                    type="button"
                    className="f3-ws-btn f3-ws-btn--danger"
                    onClick={() => void remove(rule)}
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