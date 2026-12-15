import { useEffect, useId, useRef, useState } from 'react';
import QRCode from 'qrcode';

import { api, errorText } from '../api';
import { copyText } from '../lib/clipboard';
import { useFocusTrap } from '../lib/focus';
import { CloseGlyph } from './icons';

export interface FieldInviteProps {
  open: boolean;
  onClose: () => void;
  instanceId: string | null;
  networkName: string;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

export function FieldInvite({ open, onClose, instanceId, networkName, onNotify }: FieldInviteProps) {
  const [includeSecret, setIncludeSecret] = useState(false);
  const [link, setLink] = useState<{ link: string; includes_secret: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const qrRef = useRef<HTMLCanvasElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, open, { onEscape: onClose, initialFocusRef: closeRef });

  useEffect(() => {
    // 关闭后回到安全默认：下次打开永远先请求“不含密钥”的链接。
    if (open) return;
    setIncludeSecret(false);
    setLink(null);
    setError(null);
    setCopied(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    if (!instanceId) {
      setLink(null);
      setError('当前网络没有可分享的实例。先在旧版创建或启动一个实例。');
      setBusy(false);
      return;
    }
    let alive = true;
    setBusy(true);
    setError(null);
    setLink(null);
    void api
      .shareInstance(instanceId, includeSecret)
      .then((next) => {
        if (!alive) return;
        setLink(next);
        setError(null);
      })
      .catch((nextError) => {
        if (!alive) return;
        setLink(null);
        setError(errorText(nextError));
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [includeSecret, instanceId, open]);

  useEffect(() => {
    if (!link?.link || !qrRef.current) return;
    void QRCode.toCanvas(qrRef.current, link.link, {
      width: 168,
      margin: 1,
      color: { dark: '#15211f', light: '#ffffff' },
    }).catch(() => {
      /* 二维码失败时仍保留链接与复制按钮 */
    });
  }, [link?.link]);

  if (!open) return null;

  const copy = async () => {
    if (!link?.link) return;
    const ok = await copyText(link.link);
    setCopied(ok);
    onNotify(ok ? '邀请链接已复制' : '复制失败，请手动选择链接', ok ? 'success' : 'error');
    if (ok) window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <>
      <div
        className="f3-modal-scrim is-open"
        aria-hidden="true"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      />
      <div
        ref={panelRef}
        className="f3-modal is-open"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="f3-modal__head">
          <div>
            <h2 className="f3-modal__title" id={titleId}>
              把设备接进来
            </h2>
            <p className="f3-modal__sub">
              把邀请链接或二维码发给对方，设备会自动加入「{networkName}」。
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="f3-icon-close"
            aria-label="关闭"
            onClick={onClose}
          >
            <CloseGlyph />
          </button>
        </header>

        <div className="f3-invite-field">
          <input
            readOnly
            value={busy ? '正在生成…' : (link?.link ?? '')}
            placeholder={error ?? '邀请链接'}
            aria-label="邀请链接"
            onFocus={(event) => event.currentTarget.select()}
          />
          <button
            type="button"
            className="f3-secondary"
            disabled={!link?.link || busy}
            onClick={() => void copy()}
          >
            {copied ? '已复制' : '复制'}
          </button>
        </div>

        <label className="f3-check">
          <input
            type="checkbox"
            checked={includeSecret}
            onChange={(event) => setIncludeSecret(event.target.checked)}
          />
          <span>同时包含网络密钥（拿到链接的人可以直接入网）</span>
        </label>

        {includeSecret ? (
          <div className="f3-warning-note">
            链接里含有密钥，拿到的人都能加入这张网络。只发给信任的人，不要贴到公开群组。
          </div>
        ) : (
          <div className="f3-info-note">
            链接不含密钥。对方导入后仍需你单独告知密钥，才能连上同一张网。
          </div>
        )}

        {link?.link ? (
          <div className="f3-qr-wrap">
            <div className="f3-qr">
              <canvas ref={qrRef} width={168} height={168} />
            </div>
            <div className="f3-qr-copy">
              <b>扫码加入</b>
              <span>二维码由本地 qrcode 生成，不经过网络。也可以直接发送上面的链接。</span>
            </div>
          </div>
        ) : null}

        {error ? <div className="f3-modal__error">{error}</div> : null}

        <footer className="f3-modal__foot">
          <button type="button" className="f3-ghost" onClick={onClose}>
            完成
          </button>
          <button
            type="button"
            className="f3-primary"
            disabled={!link?.link || busy}
            onClick={() => void copy()}
          >
            {copied ? '已复制' : '复制邀请链接'}
          </button>
        </footer>
      </div>
    </>
  );
}