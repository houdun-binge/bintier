import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

import { api, errorText } from '../api';
import type { InstanceView, ShareLinkView } from '../types';

interface Props {
  instance: InstanceView;
  onClose: () => void;
}

const KIND_LABEL: Record<InstanceView['kind'], string> = {
  tun: 'TUN 组网',
  relay: '仅中转',
  proxy: '无 TUN 代理',
};

/**
 * 分享实例配置。
 *
 * 链接由后端拼：含密钥时后端去读平台凭据，明文不经过前端状态。
 * 因此这里只维护一个 `includeSecret` 开关，切换即重新向后端要一条链接。
 */
export function ShareDialog({ instance, onClose }: Props) {
  // 默认带上密钥：多数场景就是发给信任的人直接入网，少一步「再问你要密钥」。
  const [includeSecret, setIncludeSecret] = useState(true);
  const [link, setLink] = useState<ShareLinkView | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const linkRef = useRef<HTMLTextAreaElement>(null);
  const qrRef = useRef<HTMLCanvasElement>(null);

  // 手机扫一下比复制粘贴顺手：二维码内容就是同一条 bin:// 链接。
  useEffect(() => {
    const canvas = qrRef.current;
    const text = link?.link;
    if (!canvas || !text) return;
    void QRCode.toCanvas(canvas, text, {
      width: 168,
      margin: 1,
      color: { dark: '#000000', light: '#ffffff' },
    }).catch(() => {
      /* 画不出来就只留链接，不影响复制 */
    });
  }, [link?.link]);

  useEffect(() => {
    let alive = true;
    setBusy(true);
    setErr(null);
    setCopied(false);
    void api
      .shareInstance(instance.id, includeSecret)
      .then((v) => {
        if (alive) setLink(v);
      })
      .catch((e) => {
        if (alive) {
          setLink(null);
          setErr(errorText(e));
        }
      })
      .finally(() => {
        if (alive) setBusy(false);
      });
    return () => {
      alive = false;
    };
  }, [instance.id, includeSecret]);

  const copy = async () => {
    if (!link?.link) return;
    try {
      await navigator.clipboard.writeText(link.link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // 剪贴板被浏览器策略拒绝时，退化成手动全选，不留下无反馈的按钮。
      linkRef.current?.focus();
      linkRef.current?.select();
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal share-dialog"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      >
        <header className="modal-head">
          <h2>分享「{instance.name}」</h2>
          <button className="ghost small" onClick={onClose}>
            关闭
          </button>
        </header>

        <div className="modal-body">
          <dl className="kv share-kv">
            <dt>网络名</dt>
            <dd className="mono">{instance.network_name}</dd>
            <dt>组网模式</dt>
            <dd>{KIND_LABEL[instance.kind]}</dd>
            <dt>服务器节点</dt>
            <dd className="mono">
              {instance.peers.length > 0 ? `${instance.peers.length} 个` : '未配置'}
            </dd>
            <dt>虚拟地址</dt>
            <dd className="mono">
              {instance.ipv4 ?? (instance.dhcp ? '自动分配' : '仅中转')}
            </dd>
          </dl>

          <label className="field field-check share-secret">
            <input
              type="checkbox"
              checked={includeSecret}
              onChange={(e) => setIncludeSecret(e.target.checked)}
            />
            <span>
              同时包含网络密钥
              <span className="dim small">
                {' '}
                打开后对方导入链接即可直接入网，无需再问你要密钥
              </span>
            </span>
          </label>

          {includeSecret ? (
            <div className="share-warning">
              链接里含有密钥，拿到的人都能加入这张网络。只发给信任的人，不要贴到公开群组。
            </div>
          ) : (
            <div className="share-note">
              链接不含密钥。对方导入后仍需你单独告知密钥，才能连上同一张网。
            </div>
          )}

          <div className="share-link-box">
            <div className="share-link-head">
              <span>分享链接</span>
              <button className="small" onClick={() => void copy()} disabled={!link || busy}>
                {copied ? '已复制 ✓' : '复制'}
              </button>
            </div>
            <textarea
              ref={linkRef}
              className="mono share-link"
              readOnly
              rows={4}
              value={busy ? '正在生成…' : (link?.link ?? '')}
              placeholder={err ?? ''}
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>

          {link?.link && (
            <div className="share-qr">
              <canvas ref={qrRef} width={168} height={168} />
              <div className="share-qr-text">
                <span>手机扫码加入</span>
                <span className="dim small">
                  用手机相机对着二维码扫，会直接用 BinTier 打开并导入；也可以把上面的链接发过去。
                </span>
              </div>
            </div>
          )}

          {err && <div className="banner banner-error">{err}</div>}

          <div className="share-howto">
            <span className="share-label">对方怎么用</span>
            <p>
              打开 BinTier → 新建实例 → 选择「加入已有网络」→ 粘贴这条链接，
              其余字段会自动填好。
            </p>
          </div>
        </div>

        <footer className="modal-foot">
          <button className="ghost" onClick={onClose}>
            完成
          </button>
        </footer>
      </div>
    </div>
  );
}
