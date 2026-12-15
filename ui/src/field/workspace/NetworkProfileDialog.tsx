import { useId, useRef, useState } from 'react';

import { api, errorText } from '../../api';
import { useFocusTrap } from '../../lib/focus';
import type { NetworkView } from '../../types';
import { CloseGlyph, FieldMark } from '../icons';

export interface NetworkProfileDialogProps {
  network: NetworkView;
  onClose: () => void;
  /** 保存成功；由上层刷新网络列表并提示。 */
  onSaved: () => void;
}

/**
 * 网络档案编辑：只改备注与规划网段。
 *
 * 这两项只存在本机，不进 `core.toml`，不会下发给内核。
 */
export function NetworkProfileDialog({
  network,
  onClose,
  onSaved,
}: NetworkProfileDialogProps) {
  const [note, setNote] = useState(network.note);
  const [cidr, setCidr] = useState(network.cidr ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const noteRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const dirty = note !== network.note || cidr !== (network.cidr ?? '');

  useFocusTrap(panelRef, true, {
    onEscape: busy ? undefined : onClose,
    initialFocusRef: noteRef,
  });

  const save = async () => {
    if (busy || !dirty) return;
    setBusy(true);
    setError(null);
    try {
      await api.upsertNetwork({
        name: network.key,
        note: note.trim(),
        cidr: cidr.trim() || null,
      });
      onSaved();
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
              网络档案
            </div>
            <h2 className="f3-modal__title" id={titleId}>
              {network.name}
            </h2>
            <p className="f3-modal__sub">
              {network.total} 个实例共用这个名字。备注只存在本机，不进内核参数。
            </p>
          </div>
          <button
            type="button"
            className="f3-icon-close"
            aria-label="关闭网络档案"
            onClick={onClose}
            disabled={busy}
          >
            <CloseGlyph />
          </button>
        </header>

        <div className="f3-setup__body">
          <div className="f3-ws-form f3-setup__form">
            <label className="f3-ws-field f3-ws-field--wide">
              <span>备注</span>
              <input
                ref={noteRef}
                className="f3-ws-input"
                value={note}
                maxLength={200}
                placeholder="例如：家里两台机器 + 公司跳板"
                onChange={(event) => setNote(event.target.value)}
                disabled={busy}
              />
              <span style={{ alignSelf: 'flex-end' }}>{note.length}/200</span>
            </label>

            <label className="f3-ws-field f3-ws-field--wide">
              <span>规划网段</span>
              <input
                className="f3-ws-input f3-mono"
                value={cidr}
                placeholder="10.126.126.0/24"
                onChange={(event) => setCidr(event.target.value)}
                disabled={busy}
              />
              <span>
                可留空。要写网络地址，主机位必须为 0；只用于记录，不会下发给内核。
              </span>
            </label>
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
            disabled={busy || !dirty}
          >
            {busy ? '保存中…' : '保存'}
          </button>
        </footer>
      </div>
    </>
  );
}