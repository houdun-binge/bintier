import { useCallback, useEffect, useState } from 'react';

import { api, errorCode, errorText } from '../api';
import type {
  AclAction,
  AclDirection,
  AclProtocol,
  AclRuleView,
  SystemView,
  UpsertAclRuleInput,
} from '../types';

interface Props {
  system: SystemView | null;
  onRestartElevated: () => void;
}

const ACTION_LABEL: Record<AclAction, string> = { allow: '允许', block: '阻止' };
const DIRECTION_LABEL: Record<AclDirection, string> = { in: '入站', out: '出站' };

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

/**
 * 安全页（ACL）。
 *
 * 2.6.4 没有标签 ACL，这里做的是**本机 Windows 防火墙代偿**：
 * - 只对私有 / 虚拟网段生效，公网网段进不来（后端校验）；
 * - 只管理 `BinTier ACL ` 前缀的规则，应用时先清掉自己再重建；
 * - 只是本机策略，同网络的其他成员不受影响。
 */
export function AclView({ system, onRestartElevated }: Props) {
  const [rules, setRules] = useState<AclRuleView[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [err, setErr] = useState<{ text: string; code: string | null } | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [editing, setEditing] = useState<AclRuleView | 'new' | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [script, setScript] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setRules(await api.aclRules());
      setErr(null);
    } catch (e) {
      setErr({ text: errorText(e), code: errorCode(e) });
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

  function openEdit(r: AclRuleView) {
    setEditing(r);
    setForm({
      name: r.name,
      enabled: r.enabled,
      action: r.action,
      direction: r.direction,
      protocol: r.protocol,
      port: r.local_port === null ? '' : String(r.local_port),
      remoteCidr: r.remote_cidr,
      note: r.note,
    });
    setErr(null);
    setInfo(null);
  }

  async function save() {
    setSaving(true);
    setErr(null);
    try {
      const input: UpsertAclRuleInput = {
        name: form.name.trim(),
        enabled: form.enabled,
        action: form.action,
        direction: form.direction,
        protocol: form.protocol,
        localPort: form.protocol === 'any' || form.port.trim() === '' ? null : Number(form.port),
        remoteCidr: form.remoteCidr.trim(),
        note: form.note.trim(),
      };
      if (editing === 'new') {
        setRules(await api.upsertAclRule(input));
        setInfo(`已添加「${input.name}」，点「应用规则」才会写进防火墙`);
      } else if (editing) {
        setRules(await api.upsertAclRule(input, editing.id));
        setInfo(`已更新「${input.name}」，记得重新应用`);
      }
      setEditing(null);
    } catch (e) {
      setErr({ text: errorText(e), code: errorCode(e) });
    } finally {
      setSaving(false);
    }
  }

  async function toggle(r: AclRuleView) {
    setBusyId(r.id);
    setErr(null);
    try {
      setRules(
        await api.upsertAclRule(
          {
            name: r.name,
            enabled: !r.enabled,
            action: r.action,
            direction: r.direction,
            protocol: r.protocol,
            localPort: r.local_port,
            remoteCidr: r.remote_cidr,
            note: r.note,
          },
          r.id,
        ),
      );
    } catch (e) {
      setErr({ text: errorText(e), code: errorCode(e) });
    } finally {
      setBusyId(null);
    }
  }

  async function remove(r: AclRuleView) {
    if (!window.confirm(`删除规则「${r.name}」？\n\n已写入防火墙的旧规则会在下次「应用规则」时清掉。`)) {
      return;
    }
    setBusyId(r.id);
    setErr(null);
    try {
      setRules(await api.removeAclRule(r.id));
      setInfo(`已删除「${r.name}」`);
    } catch (e) {
      setErr({ text: errorText(e), code: errorCode(e) });
    } finally {
      setBusyId(null);
    }
  }

  async function preview() {
    setErr(null);
    try {
      setScript(await api.previewAcl());
    } catch (e) {
      setErr({ text: errorText(e), code: errorCode(e) });
    }
  }

  async function apply() {
    const enabled = rules.filter((r) => r.enabled).length;
    if (
      !window.confirm(
        `将重写本机防火墙里全部「BinTier ACL」规则（本次 ${enabled} 条）。\n\n只影响这台电脑，不会改动其他成员。继续？`,
      )
    ) {
      return;
    }
    setApplying(true);
    setErr(null);
    try {
      const res = await api.applyAcl();
      setInfo(`已应用 ${res.applied} 条规则到本机 Windows 防火墙`);
      setScript(res.script);
    } catch (e) {
      setErr({ text: errorText(e), code: errorCode(e) });
    } finally {
      setApplying(false);
    }
  }

  const formValid =
    form.name.trim().length > 0 &&
    form.remoteCidr.trim().length > 0 &&
    (form.protocol === 'any' ||
      form.port.trim() === '' ||
      (Number(form.port) >= 1 && Number(form.port) <= 65535));

  return (
    <main className="acl-page">
      <header className="settings-head">
        <div>
          <h1>安全</h1>
          <p className="dim">
            用本机 Windows 防火墙限制谁能访问这台电脑。只影响当前设备。
          </p>
        </div>
        <div className="services-head-actions">
          <button className="ghost" onClick={() => void preview()}>
            预览命令
          </button>
          <button className="ghost" onClick={() => void refresh()} disabled={loading}>
            刷新
          </button>
          <button onClick={() => void apply()} disabled={applying || rules.length === 0}>
            {applying ? '应用中…' : '应用规则'}
          </button>
        </div>
      </header>

      <div className="acl-scope">
        <strong>本机代偿，不是网络级 ACL。</strong>
        EasyTier 2.6.4 没有标签 ACL，这里只把规则写进当前电脑的防火墙；
        同网络的其他成员不受影响。远端地址只允许私有 / 虚拟网段，避免误伤公网。
      </div>

      {system && !system.elevated && (
        <div className="acl-note">
          <span>应用规则需要管理员权限。</span>
          <button className="ghost small" onClick={onRestartElevated}>
            以管理员重启
          </button>
        </div>
      )}

      {err && (
        <div className="banner banner-error">
          <span>{err.text}</span>
          {err.code === 'E5001' && (
            <button className="small" onClick={onRestartElevated}>
              以管理员重启
            </button>
          )}
        </div>
      )}
      {info && <div className="banner banner-info">{info}</div>}

      {loading ? (
        <div className="panel empty">正在读取规则…</div>
      ) : rules.length === 0 ? (
        <div className="panel empty acl-empty">
          <h2>还没有规则</h2>
          <p className="dim">
            先建一条「只看不改」的规则最安全：例如只允许虚拟网段访问 NAS 的 5000 端口。
          </p>
          <button onClick={openNew}>新建规则</button>
        </div>
      ) : (
        <div className="panel acl-table">
          <div className="acl-row acl-row-head">
            <span>规则</span>
            <span>方向</span>
            <span>动作</span>
            <span>端口</span>
            <span>远端网段</span>
            <span>启用</span>
            <span />
          </div>
          {rules.map((r) => (
            <div key={r.id} className={`acl-row${r.enabled ? '' : ' is-off'}`}>
              <div className="acl-name">
                <span>{r.name}</span>
                {r.note && <span className="dim small">{r.note}</span>}
              </div>
              <span className="dim">{DIRECTION_LABEL[r.direction]}</span>
              <span className={`acl-action ${r.action}`}>{ACTION_LABEL[r.action]}</span>
              <span className="mono small">{r.port_label}</span>
              <span className="mono small">{r.remote_cidr}</span>
              <input
                type="checkbox"
                className="switch"
                checked={r.enabled}
                disabled={busyId === r.id}
                onChange={() => void toggle(r)}
              />
              <div className="acl-actions">
                <button className="ghost small" onClick={() => openEdit(r)}>
                  编辑
                </button>
                <button
                  className="ghost small danger"
                  disabled={busyId === r.id}
                  onClick={() => void remove(r)}
                >
                  删除
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
            <header className="modal-head">
              <h2>{editing === 'new' ? '新建规则' : `编辑「${editing.name}」`}</h2>
              <button className="ghost small" onClick={() => setEditing(null)} disabled={saving}>
                关闭
              </button>
            </header>
            <div className="modal-body">
              <div className="form-grid">
                <label className="field field-wide">
                  <span>规则名</span>
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="例如：只允许办公室网段访问 NAS"
                    autoFocus
                  />
                </label>
                <label className="field">
                  <span>动作</span>
                  <select
                    value={form.action}
                    onChange={(e) => setForm({ ...form, action: e.target.value as AclAction })}
                  >
                    <option value="allow">允许</option>
                    <option value="block">阻止</option>
                  </select>
                </label>
                <label className="field">
                  <span>方向</span>
                  <select
                    value={form.direction}
                    onChange={(e) =>
                      setForm({ ...form, direction: e.target.value as AclDirection })
                    }
                  >
                    <option value="in">入站（别人访问本机）</option>
                    <option value="out">出站（本机访问别人）</option>
                  </select>
                </label>
                <label className="field">
                  <span>协议</span>
                  <select
                    value={form.protocol}
                    onChange={(e) =>
                      setForm({ ...form, protocol: e.target.value as AclProtocol })
                    }
                  >
                    <option value="tcp">TCP</option>
                    <option value="udp">UDP</option>
                    <option value="any">全部</option>
                  </select>
                </label>
                <label className="field">
                  <span>本机端口（可空 = 全部）</span>
                  <input
                    value={form.port}
                    onChange={(e) => setForm({ ...form, port: e.target.value })}
                    placeholder="5000"
                    inputMode="numeric"
                    className="mono"
                    disabled={form.protocol === 'any'}
                  />
                </label>
                <label className="field field-wide">
                  <span>远端网段（只允许私有地址）</span>
                  <input
                    value={form.remoteCidr}
                    onChange={(e) => setForm({ ...form, remoteCidr: e.target.value })}
                    placeholder="10.126.126.0/24"
                    className="mono"
                  />
                </label>
                <label className="field field-wide">
                  <span>备注（可选）</span>
                  <input
                    value={form.note}
                    onChange={(e) => setForm({ ...form, note: e.target.value })}
                    placeholder="为什么需要这条规则"
                  />
                </label>
              </div>
              <label className="field-check">
                <input
                  type="checkbox"
                  checked={form.enabled}
                  onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
                />
                <span>启用这条规则</span>
              </label>
              <div className="modal-foot-inline">
                <button disabled={saving || !formValid} onClick={() => void save()}>
                  {saving ? '保存中…' : '保存'}
                </button>
                <button className="ghost" onClick={() => setEditing(null)} disabled={saving}>
                  取消
                </button>
              </div>
              {err && <div className="banner banner-error modal-err">{err.text}</div>}
            </div>
          </div>
        </div>
      )}

      {script !== null && (
        <div className="modal-backdrop" onClick={() => setScript(null)}>
          <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
            <header className="modal-head">
              <h2>将执行的 PowerShell</h2>
              <div className="modal-head-actions">
                <button
                  className="ghost small"
                  onClick={() => void navigator.clipboard.writeText(script)}
                >
                  复制
                </button>
                <button className="ghost small" onClick={() => setScript(null)}>
                  关闭
                </button>
              </div>
            </header>
            <div className="modal-body">
              <p className="dim small">
                只会增删显示名为 <code>BinTier ACL …</code> 的规则，其他防火墙规则不受影响。
              </p>
              <pre className="acl-script mono">{script || '（当前没有启用的规则：应用后会清空 BinTier 创建的规则）'}</pre>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
