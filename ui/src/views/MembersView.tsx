import { useCallback, useEffect, useMemo, useState } from 'react';

import { api, errorText } from '../api';
import type { InstanceView, MemberRole, MemberView, UpsertMemberInput } from '../types';

interface Props {
  instances: InstanceView[];
  /** 打开「新建实例」向导里的「加入已有网络」流程。 */
  onImportInvite: () => void;
}

const ROLE_META: Record<MemberRole, { label: string; desc: string }> = {
  owner: { label: '所有者', desc: '本机主人，默认信任' },
  member: { label: '成员', desc: '正常参与者' },
  guest: { label: '访客', desc: '默认拒绝，需要显式放行' },
};

async function copyText(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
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
  role: MemberRole;
  instanceId: string;
  note: string;
}

const EMPTY_FORM: FormState = { name: '', role: 'member', instanceId: '', note: '' };

function fmtDate(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}

/**
 * 成员页（v0.5，本地化）。
 *
 * 不触云、不做账号：只在本机记录「谁在用这个网络、什么角色」，
 * 邀请复用 `bin://` 链接。角色是策略标签，访客默认拒绝需要配合「安全」页 ACL。
 */
export function MembersView({ instances, onImportInvite }: Props) {
  const [members, setMembers] = useState<MemberView[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [editing, setEditing] = useState<MemberView | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [inviting, setInviting] = useState<MemberView | null>(null);
  const [inviteInstance, setInviteInstance] = useState('');
  const [includeSecret, setIncludeSecret] = useState(false);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [inviteHasSecret, setInviteHasSecret] = useState(false);

  const invitable = useMemo(() => instances.filter((i) => i.has_secret), [instances]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setMembers(await api.members());
      setErr(null);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function openNew() {
    setEditing('new');
    setForm(EMPTY_FORM);
    setErr(null);
    setInfo(null);
  }

  function openEdit(m: MemberView) {
    setEditing(m);
    setForm({
      name: m.name,
      role: m.role,
      instanceId: m.instance_id ?? '',
      note: m.note,
    });
    setErr(null);
    setInfo(null);
  }

  async function save() {
    setSaving(true);
    setErr(null);
    try {
      const input: UpsertMemberInput = {
        name: form.name.trim(),
        role: form.role,
        instanceId: form.instanceId || null,
        note: form.note.trim(),
      };
      if (editing === 'new') {
        setMembers(await api.upsertMember(input));
        setInfo(`已添加成员「${input.name}」`);
      } else if (editing) {
        setMembers(await api.upsertMember(input, editing.id));
        setInfo(`已更新「${input.name}」`);
      }
      setEditing(null);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setSaving(false);
    }
  }

  async function remove(m: MemberView) {
    if (!window.confirm(`删除成员「${m.name}」？\n\n只删本机档案，不影响对方已加入的网络。`)) return;
    setErr(null);
    try {
      setMembers(await api.removeMember(m.id));
      setInfo(`已删除「${m.name}」`);
    } catch (e) {
      setErr(errorText(e));
    }
  }

  function openInvite(m: MemberView) {
    setInviting(m);
    setInviteInstance(m.instance_id ?? invitable[0]?.id ?? '');
    setIncludeSecret(false);
    setInviteLink(null);
    setErr(null);
    setInfo(null);
  }

  async function generateInvite() {
    if (!inviting) return;
    setInviteBusy(true);
    setErr(null);
    try {
      const res = await api.inviteMember(inviting.id, inviteInstance, includeSecret);
      setInviteLink(res.link);
      setInviteHasSecret(res.includes_secret);
      setMembers(res.members);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setInviteBusy(false);
    }
  }

  return (
    <main className="members-page">
      <header className="settings-head">
        <div>
          <h1>成员</h1>
          <p className="dim">
            记录这台网络里有谁、什么角色；邀请走 <span className="mono">bin://</span> 链接。
          </p>
        </div>
        <div className="services-head-actions">
          <button className="ghost" onClick={onImportInvite}>
            导入邀请
          </button>
          <button onClick={openNew}>新建成员</button>
        </div>
      </header>

      <div className="member-policy">
        <strong>访客默认拒绝。</strong>
        角色目前是本机策略标签（EasyTier 2.6.4 没有标签 ACL）：给访客建好后，
        去「安全」页用本机防火墙规则限制其可访问的端口。
      </div>

      {err && <div className="banner banner-error">{err}</div>}
      {info && <div className="banner banner-info">{info}</div>}

      {loading ? (
        <div className="panel empty">正在读取成员…</div>
      ) : members.length === 0 ? (
        <div className="panel empty members-empty">
          <h2>还没有成员</h2>
          <p className="dim">
            把常用设备和人记下来，邀请时不用再翻聊天记录找链接。
          </p>
          <button onClick={openNew}>新建第一个成员</button>
        </div>
      ) : (
        <div className="member-grid">
          {members.map((m) => (
            <article key={m.id} className="member-card">
              <div className="member-head">
                <span className={`member-avatar role-${m.role}`}>{m.name.slice(0, 1)}</span>
                <div className="member-title">
                  <h3>{m.name}</h3>
                  <span className={`member-role role-${m.role}`}>{ROLE_META[m.role].label}</span>
                </div>
              </div>
              <div className="member-meta dim small">
                {m.instance_name ? `网络：${m.instance_name}` : '未绑定网络'}
                {m.last_invited_at && ` · 上次邀请 ${fmtDate(m.last_invited_at)}`}
              </div>
              {m.note && <p className="member-note dim small">{m.note}</p>}
              <div className="member-actions">
                <button
                  className="small primary"
                  onClick={() => openInvite(m)}
                  disabled={invitable.length === 0}
                  title={invitable.length === 0 ? '先建一个带密钥的实例' : '生成邀请链接'}
                >
                  邀请
                </button>
                <button className="ghost small" onClick={() => openEdit(m)}>
                  编辑
                </button>
                <button className="ghost small danger" onClick={() => void remove(m)}>
                  删除
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
            <header className="modal-head">
              <h2>{editing === 'new' ? '新建成员' : `编辑「${editing.name}」`}</h2>
              <button className="ghost small" onClick={() => setEditing(null)} disabled={saving}>
                关闭
              </button>
            </header>
            <div className="modal-body">
              <div className="form-grid">
                <label className="field">
                  <span>成员名</span>
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="例如：小李的笔记本"
                    autoFocus
                  />
                </label>
                <label className="field">
                  <span>角色</span>
                  <select
                    value={form.role}
                    onChange={(e) => setForm({ ...form, role: e.target.value as MemberRole })}
                  >
                    {(Object.keys(ROLE_META) as MemberRole[]).map((r) => (
                      <option key={r} value={r}>
                        {ROLE_META[r].label} — {ROLE_META[r].desc}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>绑定网络（可选）</span>
                  <select
                    value={form.instanceId}
                    onChange={(e) => setForm({ ...form, instanceId: e.target.value })}
                  >
                    <option value="">不绑定</option>
                    {instances.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}（{i.network_name}）
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field field-wide">
                  <span>备注（可选）</span>
                  <input
                    value={form.note}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                    placeholder="设备、用途、找谁"
                  />
                </label>
              </div>
              <div className="modal-foot-inline">
                <button disabled={saving || !form.name.trim()} onClick={() => void save()}>
                  {saving ? '保存中…' : '保存'}
                </button>
                <button className="ghost" onClick={() => setEditing(null)} disabled={saving}>
                  取消
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {inviting && (
        <div className="modal-backdrop" onClick={() => setInviting(null)}>
          <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
            <header className="modal-head">
              <h2>邀请「{inviting.name}」</h2>
              <button className="ghost small" onClick={() => setInviting(null)}>
                关闭
              </button>
            </header>
            <div className="modal-body">
              <div className="form-grid">
                <label className="field">
                  <span>用哪个网络邀请</span>
                  <select
                    value={inviteInstance}
                    onChange={(e) => setInviteInstance(e.target.value)}
                  >
                    {invitable.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}（{i.network_name}）
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="field-check">
                <input
                  type="checkbox"
                  checked={includeSecret}
                  onChange={(e) => setIncludeSecret(e.target.checked)}
                />
                <span>链接里包含网络密钥（对方粘贴即入网，别再转发给别人）</span>
              </label>
              <div className="modal-foot-inline">
                <button disabled={inviteBusy || !inviteInstance} onClick={() => void generateInvite()}>
                  {inviteBusy ? '生成中…' : '生成邀请链接'}
                </button>
              </div>
              {inviteLink && (
                <>
                  <textarea className="invite-link mono" readOnly value={inviteLink} rows={3} />
                  <div className="modal-foot-inline">
                    <button className="ghost small" onClick={() => void copyText(inviteLink)}>
                      复制链接
                    </button>
                    <span className="dim small">
                      {inviteHasSecret
                        ? '已包含密钥：对方粘贴后可直接加入。'
                        : '未包含密钥：对方还需要另行拿到网络密钥。'}
                    </span>
                  </div>
                </>
              )}
              {err && <div className="banner banner-error modal-err">{err}</div>}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
