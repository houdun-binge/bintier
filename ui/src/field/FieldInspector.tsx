import { useId, useRef, type CSSProperties } from 'react';

import { formatBps, formatMs } from '../format';
import { useFocusTrap } from '../lib/focus';
import type { InstanceDetailView } from '../types';
import {
  sparklinePoints,
  STATUS_META,
  TYPE_META,
  type FieldDevice,
  type FieldDeviceType,
} from './model';
import { CloseGlyph, DeviceGlyph, PowerGlyph } from './icons';

const TYPE_LABEL: Record<FieldDeviceType, string> = {
  router: '路由器',
  server: '服务器',
  laptop: '笔记本',
  desktop: '台式机',
  phone: '手机',
  tablet: '平板',
  tv: '电视',
  printer: '打印机',
};

export interface FieldInspectorProps {
  device: FieldDevice | null;
  networkName: string;
  detail: InstanceDetailView | null;
  busy: boolean;
  onClose: () => void;
  onCopy: (value: string, label: string) => void;
  onStart: (id: string) => void;
  onStop: (id: string) => void;
  onOpenDetail: (instanceId: string) => void;
}

export function FieldInspector({
  device,
  networkName,
  detail,
  busy,
  onClose,
  onCopy,
  onStart,
  onStop,
  onOpenDetail,
}: FieldInspectorProps) {
  const panelRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, device !== null, {
    onEscape: onClose,
    initialFocusRef: closeRef,
  });

  if (!device) return null;

  const meta = TYPE_META[device.type];
  const status = STATUS_META[device.status];
  const running = device.status === 'online' || device.status === 'warning';
  const rxPoints = sparklinePoints(detail, 'rx');
  const txPoints = sparklinePoints(detail, 'tx');
  const hasTraffic = rxPoints.length > 0 && txPoints.length > 0;
  const rate = detail?.metrics.rate;

  return (
    <>
      <div
        className="f3-scrim is-open"
        aria-hidden="true"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      />
      <aside
        ref={panelRef}
        className="f3-inspector is-open"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="f3-inspector__head">
          <div className="f3-inspector__device">
            <span
              className="f3-inspector__icon"
              style={{ '--f3-tint': meta.tint, '--f3-icon': meta.color } as CSSProperties}
            >
              <DeviceGlyph type={device.type} />
            </span>
            <div style={{ minWidth: 0 }}>
              <h2 className="f3-inspector__title" id={titleId}>
                {device.name}
              </h2>
              <div className="f3-inspector__status">
                <span
                  className="f3-dot"
                  style={{ '--f3-dot-color': status.color } as CSSProperties}
                />
                <span>{device.statusLabel}</span>
              </div>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="f3-icon-close"
            aria-label="关闭详情"
            onClick={onClose}
          >
            <CloseGlyph />
          </button>
        </header>

        <div className="f3-inspector__body">
          <section className="f3-inspect-block">
            <h3>连接</h3>
            <div className="f3-kv">
              <span>网络</span>
              <b>{networkName}</b>
            </div>
            <div className="f3-kv">
              <span>虚拟地址</span>
              <b className="f3-mono">{device.ip ?? '—'}</b>
            </div>
            <div className="f3-kv">
              <span>延迟</span>
              <b>{formatMs(device.latencyMs)}</b>
            </div>
            <div className="f3-kv">
              <span>路径</span>
              <b>{device.path}</b>
            </div>
            <div className="f3-kv">
              <span>类型</span>
              <b>{device.kind === 'local' ? '本机实例' : TYPE_LABEL[device.type]}</b>
            </div>
            {device.proto ? (
              <div className="f3-kv">
                <span>连接方式</span>
                <b>{device.proto}</b>
              </div>
            ) : null}
            {device.peerKey ? (
              <div className="f3-kv">
                <span>节点</span>
                <b className="f3-mono">{device.peerKey.replace(/^id:/, '')}</b>
              </div>
            ) : null}
          </section>

          <section className="f3-inspect-block">
            <h3>网络实时流量</h3>
            {hasTraffic ? (
              <>
                <div className="f3-spark">
                  <svg viewBox="0 0 300 64" preserveAspectRatio="none" aria-label="网络实时流量趋势">
                    <path
                      d={txPoints}
                      fill="none"
                      stroke="var(--f3-warning-fill)"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                      opacity="0.8"
                    />
                    <path
                      d={rxPoints}
                      fill="none"
                      stroke="var(--f3-accent)"
                      strokeWidth="2"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <div className="f3-traffic-row">
                  <span>
                    下行 <b>{rate ? formatBps(rate.rx_bps) : '—'}</b>
                  </span>
                  <span>
                    上行 <b>{rate ? formatBps(rate.tx_bps) : '—'}</b>
                  </span>
                </div>
              </>
            ) : (
              <p className="f3-note">等待网络采样。实例运行后，这里会显示整张网络的实时流量。</p>
            )}
          </section>

          <section className="f3-inspect-block">
            <h3>操作</h3>
            <div className="f3-inspect-actions">
              {device.ip ? (
                <button
                  type="button"
                  className="f3-secondary"
                  onClick={() => onCopy(device.ip as string, '虚拟地址')}
                >
                  复制虚拟地址
                </button>
              ) : null}
              {device.kind === 'local' && device.instanceId ? (
                <>
                  <button
                    type="button"
                    className="f3-secondary"
                    onClick={() => onOpenDetail(device.instanceId as string)}
                  >
                    更多详情
                  </button>
                  <button
                    type="button"
                    className={running ? 'f3-ghost f3-danger' : 'f3-secondary'}
                    disabled={busy}
                    onClick={() =>
                      running ? onStop(device.instanceId as string) : onStart(device.instanceId as string)
                    }
                  >
                    <PowerGlyph />
                    {busy ? '处理中…' : running ? '停止本机实例' : '启动本机实例'}
                  </button>
                </>
              ) : (
                <p className="f3-note">
                  对端设备由 EasyTier 路由管理；V3 只读取它的状态、路径与延迟。
                </p>
              )}
            </div>
          </section>
        </div>
      </aside>
    </>
  );
}