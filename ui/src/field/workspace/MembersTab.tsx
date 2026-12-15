import { useCallback, useEffect, useMemo, useState } from 'react';

import { api, errorText } from '../../api';
import { copyText } from '../../lib/clipboard';
import type {
  DashboardInstance,
  MemberRole,
  MemberView,
  UpsertMemberInput,
} from '../../types';
import { formatDate, ROLE_META, type WorkspaceNotify } from './shared';

export interface FieldMembersTabProps {
  instances: DashboardInstance[];
  currentInstances: DashboardInstance[];
  notify: WorkspaceNotify;
}

interface FormState {
  name: string;
  role: MemberRole;
  instanceId: string;
  note: string;
}

interface InviteState {
  member: MemberView;
  instanceId: string;
  includeSecret: boolean;
  busy: boolean;
  link: string | null;
  includesSecret: boolean;
}

export function FieldMembersTab({ instances, currentInstances, notify }: FieldMembersTabProps) {
  const [members, setMembers] = useState<MemberView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<MemberView | 'new' | null>(null);
  const [form, setForm] = useState<FormState>({ name: '', role: 'member', instanceId: '', note: '' });
  const [saving, setSaving] = useState(false);
  const [invite, setInvite] = useState<InviteState | null>(null);

  const currentIds = useMemo(
    () => new Set(currentInstances.map((instance) => instance.id)),
    [currentInstances],
  );
  const defaultInstance = currentInstances[0]?.id ?? instances[0]?.id ?? '';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setMembers(await api.members());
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
    setForm({ name: '', role: 'member', instanceId: defaultInstance, note: '' });
    setError(null);
    setInvite(null);
  };

  const openEdit = (member: MemberView) => {
    setEditing(member);
    setForm({
      name: member.name,
      role: member.role,
      instanceId: member.instance_id ?? '',
      note: member.note,
    });
    setError(null);
    setInvite(null);
  };

  const save = async () => {
    if (!form.name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const input: UpsertMemberInput = {
        name: form.name.trim(),
        role: form.role,
        instanceId: form.instanceId || null,
        note: form.note.trim(),
      };
      if (editing === 'new') {
        setMembers(await api.upsertMember(input));
        notify(`已添加成员「${input.name}」`, 'success');
      } else if (editing) {
        setMembers(await api.upsertMember(input, editing.id));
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

  const remove = async (member: MemberView) => {
    if (!window.confirm(`删除成员「${member.name}」？\n\n只删本机档案，不影响对方已加入的网络。`)) {
      return;
    }
    try {
      setMembers(await api.removeMember(member.id));
      notify(`已删除「${member.name}」`, 'info');
      if (editing !== 'new' && editing?.id === member.id) setEditing(null);
      if (invite?.member.id === member.id) setInvite(null);
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    }
  };

  const openInvite = (member: MemberView) => {
    setEditing(null);
    setError(null);
    setInvite({
      member,
      instanceId: member.instance_id ?? defaultInstance,
      includeSecret: false,
      busy: false,
      link: null,
      includesSecret: false,
    });
  };

  const generateInvite = async () => {
    if (!invite?.instanceId) return;
    setInvite((current) => (current ? { ...current, busy: true, link: null } : current));
    setError(null);
    try {
      const result = await api.inviteMember(
        invite.member.id,
        invite.instanceId,
        invite.includeSecret,
      );
      setInvite((current) =>
        current
          ? {
              ...current,
              busy: false,
              link: result.link,
              includesSecret: result.includes_secret,
            }
          : current,
      );
      setMembers(result.members);
    } catch (nextError) {
      const text = errorText(nextError);
      setInvite((current) => (current ? { ...current, busy: false } : current));
      setError(text);
      notify(text, 'error');
    }
  };

  const copyInvite = async () => {
    if (!invite?.link) return;
    const ok = await copyText(invite.link);
    notify(ok ? '邀请链接已复制' : '复制失败，请手动选择', ok ? 'success' : 'error');
  };

  return (
    <div>
      <div className="f3-ws-toolbar">
        <div>
          <h3 className="f3-ws-section__title">成员簿</h3>
          <div className="f3-ws-section__hint">
            {loading ? '正在读取成员…' : `${members.length} 位成员`} · 记录谁在用这张网络
          </div>
        </div>
        <div className="f3-ws-toolbar__group">
          <button type="button" className="f3-ws-btn" onClick={() => void load()} disabled={loading}>
            刷新
          </button>
          <button type="button" className="f3-ws-btn f3-ws-btn--primary" onClick={openNew}>
            新建成员
          </button>
        </div>
      </div>

      <div className="f3-ws-note">
        <strong>角色是策略标签。</strong>
        EasyTier 2.6.4 没有标签 ACL；访客的访问范围要到「安全」标签里用本机防火墙规则限制。
        成员簿只保存在这台电脑，不触云。
      </div>

      {error ? <div className="f3-ws-note f3-ws-note--danger">{error}</div> : null}

      {editing ? (
        <section className="f3-ws-editor">
          <div className="f3-ws-editor__head">
            <h4 className="f3-ws-editor__title">
              {editing === 'new' ? '新建成员' : `编辑「${editing.name}」`}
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
              <span>成员名</span>
              <input
                className="f3-ws-input"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                placeholder="例如：小李的笔记本"
              />
            </label>
            <label className="f3-ws-field">
              <span>角色</span>
              <select
                className="f3-ws-input"
                value={form.role}
                onChange={(event) => setForm({ ...form, role: event.target.value as MemberRole })}
              >
                {(Object.keys(ROLE_META) as MemberRole[]).map((role) => (
                  <option key={role} value={role}>
                    {ROLE_META[role].label} — {ROLE_META[role].hint}
                  </option>
                ))}
              </select>
            </label>
            <label className="f3-ws-field">
              <span>绑定网络（可选）</span>
              <select
                className="f3-ws-input"
                value={form.instanceId}
                onChange={(event) => setForm({ ...form, instanceId: event.target.value })}
              >
                <option value="">不绑定</option>
                {instances.map((instance) => (
                  <option key={instance.id} value={instance.id}>
                    {instance.name}（{instance.network_name}）
                  </option>
                ))}
              </select>
            </label>
            <label className="f3-ws-field">
              <span>备注（可选）</span>
              <input
                className="f3-ws-input"
                value={form.note}
                onChange={(event) => setForm({ ...form, note: event.target.value })}
                placeholder="设备、用途、找谁"
              />
            </label>
          </div>
          <div className="f3-ws-editor__foot">
            <button
              type="button"
              className="f3-ws-btn f3-ws-btn--primary"
              onClick={() => void save()}
              disabled={saving || !form.name.trim()}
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

      {invite ? (
        <section className="f3-ws-editor">
          <div className="f3-ws-editor__head">
            <h4 className="f3-ws-editor__title">邀请「{invite.member.name}」</h4>
            <button type="button" className="f3-ws-btn" onClick={() => setInvite(null)}>
              收起
            </button>
          </div>
          <div className="f3-ws-form">
            <label className="f3-ws-field">
              <span>用哪个实例邀请</span>
              <select
                className="f3-ws-input"
                value={invite.instanceId}
                onChange={(event) =>
                  setInvite((current) =>
                    current
                      ? { ...current, instanceId: event.target.value, link: null }
                      : current,
                  )
                }
              >
                {instances.length === 0 ? <option value="">没有可用实例</option> : null}
                {instances.map((instance) => (
                  <option key={instance.id} value={instance.id}>
                    {instance.name}（{instance.network_name}）
                  </option>
                ))}
              </select>
            </label>
            <div className="f3-ws-field">
              <span>安全默认</span>
              <label className="f3-ws-check">
                <input
                  type="checkbox"
                  checked={invite.includeSecret}
                  onChange={(event) =>
                    setInvite((current) =>
                      current
                        ? {
                            ...current,
                            includeSecret: event.target.checked,
                            link: null,
                          }
                        : current,
                    )
                  }
                />
                <span>链接里包含网络密钥（拿到的人可直接入网）</span>
              </label>
            </div>
          </div>
          <div className="f3-ws-editor__foot">
            <button
              type="button"
              className="f3-ws-btn f3-ws-btn--primary"
              onClick={() => void generateInvite()}
              disabled={invite.busy || !invite.instanceId}
            >
              {invite.busy ? '生成中…' : '生成邀请链接'}
            </button>
            {invite.link ? (
              <button type="button" className="f3-ws-btn" onClick={() => void copyInvite()}>
                复制链接
              </button>
            ) : null}
          </div>
          {invite.link ? (
            <>
              <textarea className="f3-ws-input f3-mono" readOnly rows={3} value={invite.link} />
              <div className="f3-ws-section__hint" style={{ marginTop: 8 }}>
                {invite.includesSecret
                  ? '已包含密钥：对方粘贴后可直接加入。只发给信任的人。'
                  : '未包含密钥：对方还需要另外拿到网络密钥。'}
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      {loading ? (
        <div className="f3-ws-empty">正在读取成员…</div>
      ) : members.length === 0 ? (
        <div className="f3-ws-empty">
          还没有成员。把常用设备和人记下来，邀请时不用再翻聊天记录。
        </div>
      ) : (
        <div className="f3-ws-list">
          {members.map((member) => {
            const meta = ROLE_META[member.role];
            const inCurrent = member.instance_id ? currentIds.has(member.instance_id) : false;
            return (
              <div key={member.id} className="f3-ws-row">
                <div className="f3-ws-row__main">
                  <div className="f3-ws-row__name">
                    {member.name}
                    <span className={`f3-ws-badge ${meta.badge}`}>{meta.label}</span>
                    {inCurrent ? <span className="f3-ws-badge">当前网络</span> : null}
                  </div>
                  <div className="f3-ws-row__meta">
                    <span>{member.instance_name || '未绑定网络'}</span>
                    <span>上次邀请 {formatDate(member.last_invited_at)}</span>
                    {member.note ? <span>{member.note}</span> : null}
                  </div>
                </div>
                <div className="f3-ws-row__meta">
                  {member.instance_id && currentIds.has(member.instance_id)
                    ? '可用于当前网络邀请'
                    : '未绑定到当前网络'}
                </div>
                <div className="f3-ws-row__actions">
                  <button
                    type="button"
                    className="f3-ws-btn"
                    onClick={() => openInvite(member)}
                    disabled={instances.length === 0}
                  >
                    邀请
                  </button>
                  <button type="button" className="f3-ws-btn" onClick={() => openEdit(member)}>
                    编辑
                  </button>
                  <button
                    type="button"
                    className="f3-ws-btn f3-ws-btn--danger"
                    onClick={() => void remove(member)}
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