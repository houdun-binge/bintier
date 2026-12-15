import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

import { formatMs } from '../format';
import {
  placeDevices,
  STATUS_META,
  TYPE_META,
  type FieldDevice,
  type FieldHub,
} from './model';
import { DeviceGlyph, FieldMark, PlusGlyph, PowerGlyph, SlidersGlyph } from './icons';

function useCompactField(): boolean {
  const [compact, setCompact] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 1179px)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1179px)');
    const onChange = () => setCompact(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return compact;
}

export interface FieldCanvasProps {
  devices: FieldDevice[];
  hub: FieldHub;
  selectedId: string | null;
  loading: boolean;
  hasNetwork: boolean;
  hasPrimary: boolean;
  busy: boolean;
  onSelect: (device: FieldDevice) => void;
  onHubPrimary: () => void;
  onToggleConnection: () => void;
  onManage: () => void;
  onCreateNetwork: () => void;
  onJoinNetwork: () => void;
  onRefresh: () => void;
}

interface Size {
  w: number;
  h: number;
}

export function FieldCanvas({
  devices,
  hub,
  selectedId,
  loading,
  hasNetwork,
  hasPrimary,
  busy,
  onSelect,
  onHubPrimary,
  onToggleConnection,
  onManage,
  onCreateNetwork,
  onJoinNetwork,
  onRefresh,
}: FieldCanvasProps) {
  const compact = useCompactField();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const visible = placeDevices(devices, compact ? 5 : 7);
  const connected = hub.connected;

  useLayoutEffect(() => {
    const element = canvasRef.current;
    if (!element) return;
    const update = () => {
      const rect = element.getBoundingClientRect();
      setSize({ w: rect.width, h: rect.height });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const hubX = size.w * 0.5;
  const hubY = size.h * 0.48;
  const links = visible
    .filter((device) => device.status === 'online' || device.status === 'warning')
    .map((device) => {
      const x = (device.x / 100) * size.w;
      const y = (device.y / 100) * size.h;
      const c1x = hubX + (x - hubX) * 0.35;
      const c1y = hubY + (y - hubY) * 0.12;
      const c2x = hubX + (x - hubX) * 0.65;
      const c2y = hubY + (y - hubY) * 0.88;
      const color = device.status === 'warning' ? 'var(--f3-warning-fill)' : 'var(--f3-teal)';
      return {
        device,
        d: `M ${hubX} ${hubY} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${x} ${y}`,
        color,
        opacity: device.status === 'warning' ? 0.68 : 0.5,
      };
    });

  return (
    <div className="f3-canvas" ref={canvasRef}>
      <div className="f3-grid" />
      <div className="f3-atmosphere" />
      <div className="f3-orbit f3-orbit--1" />
      <div className="f3-orbit f3-orbit--2" />

      {!loading && hasNetwork && size.w > 0 ? (
        <svg
          className="f3-links"
          viewBox={`0 0 ${size.w} ${size.h}`}
          aria-hidden="true"
        >
          {links.map(({ device, d, color, opacity }) => (
            <g key={device.id}>
              <path
                className={`f3-link${device.id === selectedId ? ' is-selected' : ''}`}
                d={d}
                pathLength={1}
                stroke={color}
                opacity={opacity}
              />
              <path className="f3-link-flow" d={d} stroke={color} />
            </g>
          ))}
        </svg>
      ) : null}

      <div className="f3-devices">
        {loading
          ? [0, 1, 2].map((index) => (
              <div
                key={index}
                className="f3-skeleton f3-skeleton--device"
                style={{
                  left: `${index === 0 ? 20 : index === 1 ? 80 : 50}%`,
                  top: `${index === 0 || index === 1 ? 29 : 79}%`,
                  transform: 'translate(-50%, -50%)',
                }}
              />
            ))
          : hasNetwork
            ? visible.map((device, index) => {
                const meta = TYPE_META[device.type];
                const status = STATUS_META[device.status];
                return (
                  <button
                    key={device.id}
                    type="button"
                    className={`f3-device${device.id === selectedId ? ' is-selected' : ''}`}
                    data-status={device.status}
                    style={{
                      '--f3-x': `${device.x}%`,
                      '--f3-y': `${device.y}%`,
                      '--f3-delay': `${index * 55}ms`,
                      '--f3-dot-color': status.color,
                    } as CSSProperties}
                    aria-label={`${device.name}，${device.statusLabel}，${device.path}${
                      device.ip ? `，${device.ip}` : ''
                    }`}
                    onClick={() => onSelect(device)}
                  >
                    <span className="f3-device__top">
                      <span
                        className="f3-device__icon"
                        style={{ '--f3-tint': meta.tint, '--f3-icon': meta.color } as CSSProperties}
                      >
                        <DeviceGlyph type={device.type} />
                      </span>
                      <span className="f3-dot" />
                    </span>
                    <span className="f3-device__name">
                      <span className="f3-device__name-text">{device.name}</span>
                      {device.kind === 'local' ? (
                        <span className="f3-device__tag">本机</span>
                      ) : null}
                    </span>
                    <span className="f3-device__ip f3-mono">{device.ip ?? '—'}</span>
                    <span className="f3-device__foot">
                      <span>{formatMs(device.latencyMs)}</span>
                      <span>{device.path}</span>
                    </span>
                  </button>
                );
              })
            : null}
      </div>

      {loading ? (
        <div className="f3-hub" aria-busy="true" aria-label="正在读取网络现场">
          <div className="f3-skeleton" style={{ width: '36%', height: 10 }} />
          <div className="f3-skeleton" style={{ width: '58%', height: 28, marginTop: 10 }} />
          <div className="f3-skeleton" style={{ width: '72%', height: 12, marginTop: 10 }} />
          <div className="f3-skeleton" style={{ width: '100%', height: 54, marginTop: 18 }} />
          <div className="f3-skeleton" style={{ width: '100%', height: 42, marginTop: 14 }} />
        </div>
      ) : !hasNetwork ? (
        <div className="f3-empty-field">
          <div className="f3-hub__eyebrow">
            <FieldMark size={17} className="f3-brand-mark" />
            网络现场
          </div>
          <h1>还没有网络</h1>
          <p>先创建一张网络，或加入别人分享给你的网络。设备和实时流量会在这里展开。</p>
          <div className="f3-empty-actions">
            <button type="button" className="f3-primary" onClick={onCreateNetwork}>
              创建网络
            </button>
            <button type="button" className="f3-secondary" onClick={onJoinNetwork}>
              加入网络
            </button>
            <button type="button" className="f3-ghost" onClick={onRefresh}>
              刷新
            </button>
          </div>
        </div>
      ) : (
        <section className="f3-hub" aria-label={`当前网络 ${hub.name}`}>
          <div className="f3-hub__head">
            <div style={{ minWidth: 0 }}>
              <div className="f3-hub__eyebrow">
                <FieldMark size={17} className="f3-brand-mark" />
                当前网络
              </div>
              <h1 className="f3-hub__title" title={hub.name}>
                {hub.name}
              </h1>
            </div>
            <div className="f3-hub__tools">
              <button
                type="button"
                className="f3-hub__manage"
                onClick={onManage}
                title="打开网络工作台"
                aria-label="打开网络工作台"
              >
                <SlidersGlyph size={17} />
              </button>
              <button
                type="button"
                className="f3-hub__power"
                disabled={!hasPrimary || busy}
                onClick={onToggleConnection}
                title={connected ? '断开连接' : '连接网络'}
                aria-label={connected ? '断开连接' : '连接网络'}
              >
                <PowerGlyph />
              </button>
            </div>
          </div>

          <div className="f3-hub__status">
            <span
              className="f3-dot"
              style={{ '--f3-dot-color': connected ? 'var(--f3-teal)' : 'var(--f3-text-3)' } as CSSProperties}
            />
            <span>{hub.status}</span>
          </div>

          <div className="f3-hub__meta">
            <span className="f3-mono">{hub.ip}</span>
            <span>延迟 {hub.latency}</span>
            <span>{hub.proto}</span>
          </div>

          <div className="f3-hub__stats">
            <div>
              <b>{hub.onlineCount}</b>
              <span>台设备在线</span>
            </div>
            <div>
              <b>{hub.down}</b>
              <span>{hub.downUnit} 下行</span>
            </div>
            <div>
              <b>{hub.up}</b>
              <span>{hub.upUnit} 上行</span>
            </div>
          </div>

          <div className="f3-hub__actions">
            <button
              type="button"
              className="f3-primary"
              disabled={busy}
              onClick={onHubPrimary}
            >
              {connected ? <PlusGlyph /> : <PowerGlyph />}
              {busy ? '处理中…' : hub.actionLabel}
            </button>
          </div>
          {visible.length === 0 && !loading ? (
            <p className="f3-hub__note">还没有其他设备。添加一台设备，或等对端上线。</p>
          ) : null}
        </section>
      )}
    </div>
  );
}