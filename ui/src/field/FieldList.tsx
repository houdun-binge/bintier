import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';

import { formatMs } from '../format';
import { STATUS_META, TYPE_META, type FieldDevice } from './model';
import { DeviceGlyph, SearchGlyph } from './icons';

export interface FieldListProps {
  open: boolean;
  devices: FieldDevice[];
  networkName: string;
  onClose: () => void;
  onSelect: (device: FieldDevice) => void;
}

export function FieldList({ open, devices, networkName, onClose, onSelect }: FieldListProps) {
  const [filter, setFilter] = useState('');
  const filterRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setFilter('');
    const timer = window.setTimeout(() => filterRef.current?.focus(), 60);
    return () => window.clearTimeout(timer);
  }, [open]);

  const rows = useMemo(() => {
    const query = filter.trim().toLowerCase();
    if (!query) return devices;
    return devices.filter((device) =>
      `${device.name} ${device.ip ?? ''} ${device.path} ${device.statusLabel}`
        .toLowerCase()
        .includes(query),
    );
  }, [devices, filter]);

  const online = devices.filter(
    (device) => device.status === 'online' || device.status === 'warning',
  ).length;

  const openDevice = (device: FieldDevice) => {
    onSelect(device);
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, device: FieldDevice) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openDevice(device);
    }
  };

  return (
    <section className={`f3-list${open ? ' is-open' : ''}`} aria-label="所有设备">
      <header className="f3-list__head">
        <div>
          <div className="f3-list__eyebrow">{networkName} · 设备</div>
          <h2 className="f3-list__title">所有设备</h2>
          <div className="f3-form-help">
            {devices.length} 台设备，{online} 台在线
          </div>
        </div>
        <div className="f3-list__actions">
          <label className="f3-filter">
            <SearchGlyph size={15} />
            <input
              ref={filterRef}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder="筛选设备或 IP"
              aria-label="筛选设备或 IP"
            />
          </label>
          <button type="button" className="f3-secondary" onClick={onClose}>
            返回画布
          </button>
        </div>
      </header>
      <div className="f3-table-wrap">
        <table className="f3-table">
          <thead>
            <tr>
              <th>设备</th>
              <th>状态</th>
              <th>延迟</th>
              <th>路径</th>
              <th>虚拟地址</th>
              <th>类型</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td className="f3-table__empty" colSpan={6}>
                  {devices.length === 0
                    ? '还没有设备。先创建或加入一张网络。'
                    : '没有匹配的设备'}
                </td>
              </tr>
            ) : (
              rows.map((device) => {
                const meta = TYPE_META[device.type];
                const status = STATUS_META[device.status];
                return (
                  <tr
                    key={device.id}
                    tabIndex={0}
                    aria-label={`${device.name}，${device.statusLabel}`}
                    onClick={() => openDevice(device)}
                    onKeyDown={(event) => onRowKeyDown(event, device)}
                  >
                    <td>
                      <span className="f3-table__device">
                        <span
                          className="f3-table__icon"
                          style={{ '--f3-tint': meta.tint, '--f3-icon': meta.color } as CSSProperties}
                        >
                          <DeviceGlyph type={device.type} />
                        </span>
                        {device.name}
                        {device.kind === 'local' ? <span className="f3-device__tag">本机</span> : null}
                      </span>
                    </td>
                    <td>
                      <span className="f3-table__status">
                        <span
                          className="f3-dot"
                          style={{ '--f3-dot-color': status.color } as CSSProperties}
                        />
                        {device.statusLabel}
                      </span>
                    </td>
                    <td>{formatMs(device.latencyMs)}</td>
                    <td>{device.path}</td>
                    <td className="f3-mono">{device.ip ?? '—'}</td>
                    <td>{device.kind === 'local' ? '本机实例' : '对端设备'}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}