import { useEffect, useId, useRef, useState } from 'react';

import { formatBps, formatMs } from '../../format';
import { useFocusTrap } from '../../lib/focus';
import type { DashboardInstance, NetworkView } from '../../types';
import { CloseGlyph, FieldMark, ShareGlyph } from '../icons';
import type { FieldHub } from '../model';
import { FieldLogsTab } from './LogsTab';
import { FieldMembersTab } from './MembersTab';
import { NetworkProfileDialog } from './NetworkProfileDialog';
import { FieldRoutesTab } from './RoutesTab';
import { FieldSecurityTab } from './SecurityTab';
import { FieldServicesTab } from './ServicesTab';
import { instanceKindLabel, type WorkspaceNotify } from './shared';

import '../../styles/field-workspace.css';

type Tab = 'overview' | 'members' | 'services' | 'security' | 'routes' | 'logs';

const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: '概览' },
  { id: 'members', label: '成员' },
  { id: 'services', label: '服务' },
  { id: 'security', label: '安全' },
  { id: 'routes', label: '路由' },
  { id: 'logs', label: '日志' },
];

export interface FieldWorkspaceProps {
  open: boolean;
  onClose: () => void;
  network: NetworkView | null;
  hub: FieldHub;
  /** 当前网络的实例。 */
  instances: DashboardInstance[];
  /** 所有网络的实例，成员绑定与邀请时可选。 */
  allInstances: DashboardInstance[];
  primary: DashboardInstance | null;
  busyInstanceId: string | null;
  onStartInstance: (id: string) => void;
  onStopInstance: (id: string) => void;
  onOpenInstance: (id: string) => void;
  onShare: () => void;
  onNetworkSaved: () => void;
  onLegacy: () => void;
  notify: WorkspaceNotify;
}

export function FieldWorkspace({
  open,
  onClose,
  network,
  hub,
  instances,
  allInstances,
  primary,
  busyInstanceId,
  onStartInstance,
  onStopInstance,
  onOpenInstance,
  onShare,
  onNetworkSaved,
  onLegacy,
  notify,
}: FieldWorkspaceProps) {
  const [tab, setTab] = useState<Tab>('overview');
  const [profileOpen, setProfileOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, open, { onEscape: onClose, initialFocusRef: closeRef });

  useEffect(() => {
    if (open) {
      setTab('overview');
      setProfileOpen(false);
    }
  }, [open]);

  if (!open) return null;

  const running = instances.filter((instance) => instance.state === 'running').length;

  const renderOverview = () => (
    <div className="f3-workspace__inner">
      <div className="f3-ws-stats">
        <div className="f3-ws-stat">
          <b>
            {running}/{instances.length}
          </b>
          <span>本机实例运行中</span>
        </div>
        <div className="f3-ws-stat">
          <b>{hub.onlineCount}</b>
          <span>台设备在线</span>
        </div>
        <div className="f3-ws-stat">
          <b>
            {hub.down}
            <small> {hub.downUnit}</small>
          </b>
          <span>下行 · {hub.up} {hub.upUnit} 上行</span>
        </div>
        <div className="f3-ws-stat">
          <b>{hub.latency}</b>
          <span>平均延迟</span>
        </div>
      </div>

      <section className="f3-ws-section">
        <div className="f3-ws-section__head">
          <h3 className="f3-ws-section__title">实例</h3>
          <span className="f3-ws-section__hint">当前网络的本机实例</span>
        </div>
        {instances.length === 0 ? (
          <div className="f3-ws-empty">这张网络还没有实例。可以先去旧版创建，再回到现场。</div>
        ) : (
          <div className="f3-ws-list">
            {instances.map((instance) => {
              const isRunning = instance.state === 'running';
              const busy = busyInstanceId === instance.id;
              return (
                <div key={instance.id} className="f3-ws-row f3-ws-row--wide">
                  <div className="f3-ws-row__main">
                    <div className="f3-ws-row__name">
                      {instance.name}
                      <span
                        className={`f3-ws-badge${
                          instance.fault
                            ? ' f3-ws-badge--danger'
                            : isRunning
                              ? ' f3-ws-badge--teal'
                              : ''
                        }`}
                      >
                        {instance.state_label}
                      </span>
                      <span className="f3-ws-badge">{instanceKindLabel(instance.kind)}</span>
                    </div>
                    <div className="f3-ws-row__meta">
                      <span>{instance.ipv4 ?? '等待地址'}</span>
                      <span>{formatBps(instance.rate.rx_bps)} 下行</span>
                      <span>{formatBps(instance.rate.tx_bps)} 上行</span>
                      <span>{instance.online} 对端</span>
                      <span>{formatMs(instance.avg_latency_ms)}</span>
                    </div>
                  </div>
                  <div className="f3-ws-row__meta">
                    {instance.kind === 'proxy'
                      ? `SOCKS5${instance.socks5_port ? ` :${instance.socks5_port}` : ''}`
                      : 'TUN 入网'}
                  </div>
                  <div className="f3-ws-row__actions">
                    <button
                      type="button"
                      className="f3-ws-btn"
                      onClick={() => onOpenInstance(instance.id)}
                    >
                      详情
                    </button>
                    <button
                      type="button"
                      className={`f3-ws-btn${isRunning ? ' f3-ws-btn--danger' : ' f3-ws-btn--on'}`}
                      disabled={busy}
                      onClick={() =>
                        isRunning ? onStopInstance(instance.id) : onStartInstance(instance.id)
                      }
                    >
                      {busy ? '处理中…' : isRunning ? '停止' : '启动'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="f3-ws-section">
        <div className="f3-ws-section__head">
          <h3 className="f3-ws-section__title">网络档案</h3>
          <span className="f3-ws-section__hint">备注与规划网段</span>
        </div>
        <div className="f3-ws-note">
          <strong>{network?.note || '还没有备注'}</strong>
          <div style={{ marginTop: 4 }}>
            规划网段：<span className="f3-mono">{network?.cidr ?? '跟随实例'}</span>
          </div>
        </div>
        <div className="f3-ws-toolbar__group">
          <button
            type="button"
            className="f3-ws-btn"
            onClick={() => setProfileOpen(true)}
            disabled={!network}
          >
            编辑档案
          </button>
          <button type="button" className="f3-ws-btn" onClick={onShare} disabled={!primary}>
            分享 / 邀请设备
          </button>
          <button type="button" className="f3-ws-btn" onClick={onLegacy}>
            打开旧版网络管理
          </button>
        </div>
      </section>
    </div>
  );

  return (
    <>
      <div
        className="f3-scrim f3-scrim--sheet is-open"
        aria-hidden="true"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      />
      <div
        ref={panelRef}
        className="f3-workspace is-open"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="f3-workspace__head">
          <div style={{ minWidth: 0 }}>
            <div className="f3-workspace__eyebrow">
              <FieldMark size={16} className="f3-brand-mark" />
              网络工作台
            </div>
            <h2 className="f3-workspace__title" id={titleId} title={network?.name}>
              {network?.name ?? '还没有网络'}
            </h2>
            <p className="f3-workspace__sub">
              {network
                ? `${network.total} 个实例 · ${network.running} 个运行 · ${hub.proto}`
                : '创建一张网络后，这里会出现实例、成员与服务。'}
            </p>
          </div>
          <div className="f3-workspace__head-actions">
            <button
              type="button"
              className="f3-ws-btn"
              onClick={onShare}
              disabled={!primary}
              title="分享 / 邀请设备"
            >
              <ShareGlyph size={14} />
              分享
            </button>
            <button
              ref={closeRef}
              type="button"
              className="f3-icon-close"
              aria-label="关闭网络工作台"
              onClick={onClose}
            >
              <CloseGlyph />
            </button>
          </div>
        </header>

        <nav className="f3-workspace__tabs" role="tablist" aria-label="网络工作台分区">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              className={`f3-workspace__tab${tab === item.id ? ' is-active' : ''}`}
              onClick={() => setTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="f3-workspace__body" role="tabpanel">
          {tab === 'overview' ? (
            renderOverview()
          ) : tab === 'members' ? (
            <div className="f3-workspace__inner">
              <FieldMembersTab
                instances={allInstances}
                currentInstances={instances}
                notify={notify}
              />
            </div>
          ) : tab === 'services' ? (
            <div className="f3-workspace__inner">
              <FieldServicesTab instances={instances} notify={notify} />
            </div>
          ) : tab === 'security' ? (
            <div className="f3-workspace__inner">
              <FieldSecurityTab notify={notify} />
            </div>
          ) : tab === 'routes' ? (
            <div className="f3-workspace__inner">
              <FieldRoutesTab primary={primary} notify={notify} />
            </div>
          ) : (
            <div className="f3-workspace__inner">
              <FieldLogsTab primary={primary} notify={notify} />
            </div>
          )}
        </div>
      </div>

      {profileOpen && network ? (
        <NetworkProfileDialog
          network={network}
          onClose={() => setProfileOpen(false)}
          onSaved={() => {
            onNetworkSaved();
            notify('网络档案已保存', 'success');
          }}
        />
      ) : null}
    </>
  );
}