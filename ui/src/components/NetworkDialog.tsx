import { useState } from 'react';

import { api, errorText } from '../api';
import type { NetworkView } from '../types';

interface Props {
  network: NetworkView;
  onClose: () => void;
  /** 保存成功，回传刷新后的整张列表。 */
  onSaved: (nets: NetworkView[]) => void;
}

/**
 * 网络档案编辑。
 *
 * 只管两件事：**备注**和**规划网段**。这两样都不进 `core.toml`，不改内核行为 ——
 * 它们回答的是「这个网络连的是哪几个地方」，属于人能读懂的那部分信息。
 *
 * 没有做「新建网络」：网络是因为有实例才存在的，空档案在列表里没有落点
 * （`list_networks` 只返回至少有一个实例的网络）。
 */
export function NetworkDialog({ network, onClose, onSaved }: Props) {
  const [note, setNote] = useState(network.note);
  const [cidr, setCidr] = useState(network.cidr ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const dirty = note !== network.note || cidr !== (network.cidr ?? '');

  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const nets = await api.upsertNetwork({
        name: network.key,
        note: note.trim(),
        cidr: cidr.trim() ? cidr.trim() : null,
      });
      onSaved(nets);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>网络 · {network.name}</h2>
          <span className="dim small mono">
            {network.running}/{network.total} 运行
          </span>
        </header>

        <div className="modal-body">
          <p className="dim small" style={{ margin: 0 }}>
            {network.total} 个实例共用这个名字。备注只存在本机，不进内核参数。
          </p>

          <label className="field">
            <span>备注</span>
            <input
              value={note}
              maxLength={200}
              placeholder="例如：家里两台机器 + 公司跳板"
              onChange={(e) => setNote(e.target.value)}
              autoFocus
            />
            <span className="dim small">{note.length}/200</span>
          </label>

          <label className="field">
            <span>规划网段</span>
            <input
              className="mono"
              value={cidr}
              placeholder="10.126.126.0/24"
              onChange={(e) => setCidr(e.target.value)}
            />
            <span className="dim small">
              可留空。要写网络地址，主机位必须为 0 —— 这个名字只用于记录，不会下发给内核。
            </span>
          </label>
        </div>

        {err && <div className="banner banner-error modal-err">{err}</div>}

        <footer className="modal-foot">
          <button className="ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <div className="flex-1" />
          <button onClick={submit} disabled={busy || !dirty}>
            {busy ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </div>
  );
}
