import { useCallback, useEffect, useState } from 'react';

import { api, errorText } from '../api';
import type { ServerView } from '../types';

interface Props {
  onClose: () => void;
}

/**
 * 服务器节点管理（对端地址簿）。
 *
 * 这里维护一组合网常用的对端（公共节点 / 自建中继 / 家里服务器），
 * 实例创建/编辑时从「连接服务器」下拉直接挑，不用每次手敲 `tcp://host:port`。
 * 数据落在 `<base>/servers.bin.toml`，与实例无关，删除不影响已填进实例的地址。
 */
export function ServerDialog({ onClose }: Props) {
  const [servers, setServers] = useState<ServerView[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  /** 地址簿可达性：id -> 结果。没探测过的地址不显示状态，不制造「离线」假象。 */
  const [probe, setProbe] = useState<Record<string, { ok: boolean; ms: number }>>({});

  /** 正在编辑的服务器 id；null = 新增；undefined 隐藏表单。 */
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [addr, setAddr] = useState('');
  const [note, setNote] = useState('');

  const refresh = useCallback(async () => {
    try {
      setServers(await api.listServers());
    } catch (e) {
      setErr(errorText(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // 每 20 秒对 tcp 地址做一次建连探测；只认 tcp://，其它协议无法这样判断。
  useEffect(() => {
    if (servers.length === 0) return;
    let alive = true;
    const targets = servers
      .map((s) => {
        const m = /^tcp:\/\/([^:/]+):(\d+)/.exec(s.addr.trim());
        return m ? { id: s.id, host: m[1], port: Number(m[2]) } : null;
      })
      .filter((x): x is { id: string; host: string; port: number } => x !== null);
    if (targets.length === 0) return;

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
          /* 探测失败不影响地址簿本身 */
        });
    };
    run();
    const timer = window.setInterval(run, 20_000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [servers]);

  function startAdd() {
    setEditing(null);
    setName('');
    setAddr('');
    setNote('');
    setErr(null);
    setInfo(null);
  }

  function startEdit(s: ServerView) {
    setEditing(s.id);
    setName(s.name);
    setAddr(s.addr);
    setNote(s.note);
    setErr(null);
    setInfo(null);
  }

  function cancelForm() {
    setEditing(undefined);
    setName('');
    setAddr('');
    setNote('');
    setErr(null);
  }

  async function submit() {
    setBusy(true);
    setErr(null);
    try {
      const input = { name: name.trim(), addr: addr.trim(), note: note.trim() };
      if (editing === null) {
        setServers(await api.addServer(input));
        setInfo(`已添加「${input.name}」`);
      } else if (typeof editing === 'string') {
        setServers(await api.updateServer(editing, input));
        setInfo(`已更新「${input.name}」`);
      }
      cancelForm();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(s: ServerView) {
    if (!window.confirm(`删除服务器「${s.name}」？\n\n已填进实例里的地址不受影响。`)) {
      return;
    }
    setRemoving(s.id);
    setErr(null);
    try {
      setServers(await api.removeServer(s.id));
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setRemoving(null);
    }
  }

  const formVisible = editing !== undefined;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal modal-wide" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>服务器节点</h2>
          <div className="modal-head-actions">
            {!formVisible && (
              <button onClick={startAdd}>添加服务器</button>
            )}
            <button className="ghost small" onClick={onClose} disabled={busy}>
              关闭
            </button>
          </div>
        </header>

        <div className="modal-body">
          <p className="dim">
            维护常用的对端地址（公共节点 / 自建中继 / 家里服务器）。
            新建或编辑实例时，可在「连接服务器」下拉里直接选用，多个可叠加。
          </p>

          {servers.length === 0 && !formVisible ? (
            <p className="dim">还没有服务器节点。点右上角「添加服务器」加入第一个。</p>
          ) : (
            <ul className="server-list">
              {servers.map((s) => (
                <li key={s.id} className="server-item">
                  <div className="server-main">
                    <div className="server-name">
                      {s.name}
                      {s.note && <span className="dim small">{s.note}</span>}
                    </div>
                    <div className="mono dim small">
                      {s.addr}
                      {probe[s.id] && (
                        <span className={`probe-dot ${probe[s.id].ok ? 'is-ok' : 'is-bad'}`}>
                          {probe[s.id].ok ? `${probe[s.id].ms} ms` : '不可达'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="server-actions">
                    <button className="ghost small" disabled={busy || removing === s.id} onClick={() => startEdit(s)}>
                      编辑
                    </button>
                    <button className="ghost small danger" disabled={busy} onClick={() => void remove(s)}>
                      {removing === s.id ? '删除中…' : '删除'}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {formVisible && (
            <section>
              <h3 className="modal-sub">{editing === null ? '添加服务器' : '编辑服务器'}</h3>
              <div className="form-grid">
                <label className="field">
                  <span>名称</span>
                  <input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="例如：公共节点 / 家里 NAS"
                  />
                </label>
                <label className="field">
                  <span>地址</span>
                  <input
                    value={addr}
                    onChange={(e) => setAddr(e.target.value)}
                    placeholder="tcp://host:port"
                    className="mono"
                  />
                </label>
                <label className="field field-wide">
                  <span>备注（可选）</span>
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="这台服务器是什么、归谁管"
                  />
                </label>
              </div>
              <div className="modal-foot-inline">
                <button disabled={busy || !name.trim() || !addr.trim()} onClick={() => void submit()}>
                  {busy ? '保存中…' : '保存'}
                </button>
                <button className="ghost" onClick={cancelForm} disabled={busy}>
                  取消
                </button>
              </div>
            </section>
          )}

          {info && <div className="banner banner-info">{info}</div>}
          {err && <div className="banner banner-error modal-err">{err}</div>}
        </div>
      </div>
    </div>
  );
}
