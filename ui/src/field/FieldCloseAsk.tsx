import { useId, useRef } from 'react';

import { useFocusTrap } from '../lib/focus';
import { CloseGlyph } from './icons';

export interface FieldCloseAskProps {
  open: boolean;
  busy: boolean;
  onCancel: () => void;
  onMinimize: () => void;
  onQuit: () => void;
}

/**
 * 点窗口 X 后桌面壳拦下关闭并发来询问；V3 也必须接住，否则窗口关不掉。
 */
export function FieldCloseAsk({
  open,
  busy,
  onCancel,
  onMinimize,
  onQuit,
}: FieldCloseAskProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const minimizeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, open, {
    onEscape: busy ? undefined : onCancel,
    initialFocusRef: minimizeRef,
  });

  if (!open) return null;

  return (
    <>
      <div
        className="f3-modal-scrim is-open"
        aria-hidden="true"
        onMouseDown={(event) => {
          if (!busy && event.target === event.currentTarget) onCancel();
        }}
      />
      <div
        ref={panelRef}
        className="f3-modal f3-close-ask is-open"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="f3-modal__head">
          <div>
            <div className="f3-workspace__eyebrow">
              <span className="f3-close-ask__mark" />
              关闭窗口
            </div>
            <h2 className="f3-modal__title" id={titleId}>
              关闭 BinTier
            </h2>
            <p className="f3-modal__sub">
              窗口关闭后实例仍在后台运行；要停止所有实例并退出，请选择「退出并关闭所有实例」。
            </p>
          </div>
          <button
            type="button"
            className="f3-icon-close"
            aria-label="取消关闭"
            onClick={onCancel}
            disabled={busy}
          >
            <CloseGlyph />
          </button>
        </header>

        <div className="f3-close-ask__hint">
          <b>最小化到托盘</b>：托盘图标常驻，实例继续运行，左键点托盘图标可重新打开窗口。
          <br />
          <b>退出并关闭所有实例</b>：逐个优雅停止正在运行的实例，然后退出 BinTier。
        </div>

        <footer className="f3-modal__foot f3-close-ask__foot">
          <button type="button" className="f3-ghost" onClick={onCancel} disabled={busy}>
            取消
          </button>
          <button
            type="button"
            className="f3-secondary f3-close-ask__quit"
            onClick={onQuit}
            disabled={busy}
          >
            {busy ? '正在退出…' : '退出并关闭所有实例'}
          </button>
          <button
            ref={minimizeRef}
            type="button"
            className="f3-primary"
            onClick={onMinimize}
            disabled={busy}
          >
            最小化到托盘
          </button>
        </footer>
      </div>
    </>
  );
}