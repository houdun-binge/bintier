import { useCallback, useEffect, useId, useRef, useState } from 'react';

import { api, errorText } from '../../api';
import { formatBps, formatMs, formatTime } from '../../format';
import { copyText } from '../../lib/clipboard';
import { useFocusTrap } from '../../lib/focus';
import type { DashboardInstance, InstanceView } from '../../types';
import { CloseGlyph, FieldMark, PowerGlyph, ShareGlyph } from '../icons';
import { sparklinePoints } from '../model';
import { useFieldDetail } from '../useFieldData';
import { InstanceEditDialog } from './InstanceEditDialog';
import { FieldLogsTab } from './LogsTab';
import { FieldRoutesTab } from './RoutesTab';
import { instanceKindLabel, natLabel, type WorkspaceNotify } from './shared';

export type InstanceWorkspaceTab = 'traffic' | 'routes' | 'logs' | 'config';
type Tab = InstanceWorkspaceTab;

const TABS: { id: Tab; label: string }[] = [
  { id: 'traffic', label: '流量' },
  { id: 'routes', label: '路由' },
  { id: 'logs', label: '日志' },
  { id: 'config', label: '配置' },
];

export interface FieldInstanceWorkspaceProps {
  open: boolean;
  initialTab?: InstanceWorkspaceTab;
  onClose: () => void;
  instance: DashboardInstance | null;
  networkName: string;
  busyInstanceId: string | null;
  onStartInstance: (id: string) => void;
  onStopInstance: (id: string) => void;
  onShare: (instanceId: string) => void;
  onInstanceChanged: () => void;
  onDeleteInstance: (instanceId: string) => Promise<void>;
  onLegacy: () => void;
  notify: WorkspaceNotify;
}

export function FieldInstanceWorkspace({
  open,
  initialTab,
  onClose,
  instance,
  networkName,
  busyInstanceId,
  onStartInstance,
  onStopInstance,
  onShare,
  onInstanceChanged,
  onDeleteInstance,
  onLegacy,
  notify,
}: FieldInstanceWorkspaceProps) {
  const [tab, setTab] = useState<Tab>('traffic');
  const [config, setConfig] = useState<InstanceView | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const gradientId = `f3-inst-rx-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const instanceId = instance?.id ?? null;
  useFocusTrap(panelRef, open, { onEscape: onClose, initialFocusRef: closeRef });
  const { detail, error: detailError, refresh: refreshDetail } = useFieldDetail(
    open ? instanceId : null,
    open && instance?.state === 'running',
  );

  const loadConfig = useCallback(async () => {
    if (!instanceId) {
      setConfig(null);
      return;
    }
    setConfigLoading(true);
    try {
      setConfig(await api.getInstance(instanceId));
      setConfigError(null);
    } catch (nextError) {
      setConfigError(errorText(nextError));
    } finally {
      setConfigLoading(false);
    }
  }, [instanceId]);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab ?? 'traffic');
    setEditing(false);
  }, [initialTab, instanceId, open]);

  useEffect(() => {
    if (!open) return;
    setConfig(null);
    void loadConfig();
  }, [loadConfig, open]);

  if (!open) return null;

  const running = instance?.state === 'running';
  const busy = Boolean(instanceId && busyInstanceId === instanceId);
  const metrics = detail?.metrics;
  const rate = metrics?.rate ?? instance?.rate;
  const latency = metrics?.avg_latency_ms ?? instance?.avg_latency_ms;
  const rxPoints = sparklinePoints(detail, 'rx', 720, 190);
  const txPoints = sparklinePoints(detail, 'tx', 720, 190);
  const hasTraffic = rxPoints.length > 0 && txPoints.length > 0;
  const diff = detail?.topology.diff;
  const node = detail?.node;

  const copy = async (value: string, label: string) => {
    const ok = await copyText(value);
    notify(ok ? `${label}已复制` : '复制失败，请手动选择', ok ? 'success' : 'error');
  };

  const handleSaved = (updated: InstanceView) => {
    setConfig(updated);
    notify(`已保存「${updated.name}」`, 'success');
    onInstanceChanged();
    void refreshDetail();
  };

  const removeInstance = async () => {
    if (!instance) return;
    if (
      !window.confirm(
        `删除实例「${instance.name}」？\n\n配置与日志会一并移除，运行中的内核会被停止。`,
      )
    ) {
      return;
    }
    setDeleting(true);
    try {
      await onDeleteInstance(instance.id);
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const renderTraffic = () => (
    <div className="f3-workspace__inner">
      <div className="f3-ws-toolbar">
        <div>
          <h3 className="f3-ws-section__title">实时流量</h3>
          <div className="f3-ws-section__hint">
            {running ? '每 1.5 秒采样一次；窗口隐藏时暂停。' : '实例未运行，下面是最后一次采样。'}
          </div>
        </div>
        <div className="f3-ws-toolbar__group">
          <button
            type="button"
            className="f3-ws-btn"
            onClick={() => void refreshDetail()}
            disabled={!instanceId}
          >
            刷新采样
          </button>
        </div>
      </div>

      <div className="f3-ws-stats">
        <div className="f3-ws-stat">
          <b>{rate ? formatBps(rate.rx_bps) : '—'}</b>
          <span>下行</span>
        </div>
        <div className="f3-ws-stat">
          <b>{rate ? formatBps(rate.tx_bps) : '—'}</b>
          <span>上行</span>
        </div>
        <div className="f3-ws-stat">
          <b>{formatMs(latency)}</b>
          <span>平均延迟</span>
        </div>
        <div className="f3-ws-stat">
          <b>{diff?.online ?? instance?.online ?? 0}</b>
          <span>对端在线</span>
        </div>
      </div>

      {hasTraffic ? (
        <div className="f3-inst-chart">
          <svg
            viewBox="0 0 720 190"
            preserveAspectRatio="none"
            role="img"
            aria-label="实例上下行流量趋势"
          >
            <defs>
              <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--f3-accent)" stopOpacity="0.22" />
                <stop offset="100%" stopColor="var(--f3-accent)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path
              d={`${rxPoints} L 720 190 L 0 190 Z`}
              fill={`url(#${gradientId})`}
              stroke="none"
            />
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
      ) : (
        <div className="f3-inst-chart f3-inst-chart--empty">
          <span>
            {running ? '等待网络采样…' : '实例未运行，启动后才有实时流量。'}
          </span>
          {!running ? (
            <button
              type="button"
              className="f3-ws-btn f3-ws-btn--primary"
              onClick={() => instanceId && onStartInstance(instanceId)}
              disabled={!instanceId || busy}
            >
              {busy ? '处理中…' : '启动实例'}
            </button>
          ) : null}
        </div>
      )}

      <div className="f3-inst-legend">
        <span>
          <i className="f3-inst-dot" style={{ background: 'var(--f3-accent)' }} />
          下行
        </span>
        <span>
          <i className="f3-inst-dot" style={{ background: 'var(--f3-warning-fill)' }} />
          上行
        </span>
        <span>
          {metrics ? `${metrics.samples.length} 个采样 · 容量 ${metrics.capacity}` : '等待采样'}
        </span>
      </div>

      {detail?.topology.peers.length ? (
        <div className="f3-inst-peers">
          <span className="f3-ws-badge f3-ws-badge--teal">直连 {diff?.p2p ?? 0}</span>
          <span className="f3-ws-badge f3-ws-badge--warning">中继 {diff?.relay ?? 0}</span>
          {diff && diff.unknown > 0 ? (
            <span className="f3-ws-badge">未知 {diff.unknown}</span>
          ) : null}
          <span className="f3-ws-section__hint">
            {detail.topology.peers.length} 个对端 · 采样瞬时值，不是计费流量
          </span>
        </div>
      ) : null}

      {detailError ? (
        <div className="f3-ws-note f3-ws-note--warning">最近一次采样失败，正在等待下一次。</div>
      ) : null}
    </div>
  );

  const renderConfig = () => (
    <div className="f3-workspace__inner">
      <div className="f3-ws-toolbar">
        <div>
          <h3 className="f3-ws-section__title">配置与节点</h3>
          <div className="f3-ws-section__hint">点「编辑配置」改名称、密钥、监听、内核、高级参数与对端；运行中的部分改动下次启动生效。</div>
        </div>
        <div className="f3-ws-toolbar__group">
          <button
            type="button"
            className="f3-ws-btn"
            onClick={() => void loadConfig()}
            disabled={configLoading}
          >
            {configLoading ? '读取中…' : '刷新'}
          </button>
          <button
            type="button"
            className="f3-ws-btn f3-ws-btn--primary"
            onClick={() => setEditing(true)}
            disabled={!config}
          >
            编辑配置
          </button>
        </div>
      </div>

      {configError ? <div className="f3-ws-note f3-ws-note--danger">{configError}</div> : null}
      {configLoading && !config ? <div className="f3-ws-empty">正在读取实例配置…</div> : null}

      <div className="f3-inst-grid">
        <section className="f3-inst-card">
          <h4>实例</h4>
          <div className="f3-kv">
            <span>名称</span>
            <b>{config?.name ?? instance?.name ?? '—'}</b>
          </div>
          <div className="f3-kv">
            <span>模式</span>
            <b>{instanceKindLabel(config?.kind ?? instance?.kind ?? '')}</b>
          </div>
          <div className="f3-kv">
            <span>内核</span>
            <b className="f3-mono">{config?.kernel_version ?? '—'}</b>
          </div>
          <div className="f3-kv">
            <span>网络</span>
            <b>{config?.network_name ?? networkName}</b>
          </div>
          <div className="f3-kv">
            <span>虚拟地址</span>
            <b className="f3-mono">{config?.ipv4 ?? instance?.ipv4 ?? '等待地址'}</b>
          </div>
          <div className="f3-kv">
            <span>主机名</span>
            <b>{config?.hostname || '—'}</b>
          </div>
          <div className="f3-kv">
            <span>DHCP</span>
            <b>{config ? (config.dhcp ? '开启' : '固定地址') : '—'}</b>
          </div>
          <div className="f3-kv">
            <span>密钥</span>
            <b>{config ? (config.has_secret ? '已配置（不显示明文）' : '无') : '—'}</b>
          </div>
        </section>

        <section className="f3-inst-card">
          <h4>节点</h4>
          {node ? (
            <>
              <div className="f3-kv">
                <span>版本</span>
                <b className="f3-mono">{node.version ?? '—'}</b>
              </div>
              <div className="f3-kv">
                <span>节点 ID</span>
                <b className="f3-mono" title={node.peer_id}>
                  {node.peer_id ? `${node.peer_id.slice(0, 14)}…` : '—'}
                </b>
              </div>
              <div className="f3-kv">
                <span>NAT</span>
                <b>{natLabel(node.nat_type)}</b>
              </div>
              <div className="f3-kv">
                <span>公网地址</span>
                <b className="f3-mono">{node.public_ip ?? '—'}</b>
              </div>
              <div className="f3-kv">
                <span>虚拟网段</span>
                <b className="f3-mono">{node.ipv4_cidr ?? '—'}</b>
              </div>
              <div className="f3-kv">
                <span>监听</span>
                <b className="f3-mono">{node.listeners.join(' · ') || '—'}</b>
              </div>
            </>
          ) : (
            <p className="f3-ws-note" style={{ margin: 0 }}>
              实例运行并完成一次采样后，这里会显示节点版本、NAT 与监听地址。
            </p>
          )}
        </section>

        <section className="f3-inst-card">
          <h4>对端与代理</h4>
          <div className="f3-kv">
            <span>在线对端</span>
            <b>{diff?.online ?? instance?.online ?? 0}</b>
          </div>
          <div className="f3-kv">
            <span>直连 / 中继</span>
            <b>
              {diff?.p2p ?? instance?.p2p ?? 0} / {diff?.relay ?? instance?.relay ?? 0}
            </b>
          </div>
          <div className="f3-kv">
            <span>配置的对端</span>
            <b>{config?.peers.length ?? 0}</b>
          </div>
          {config?.peers.length ? (
            <div className="f3-inst-chips">
              {config.peers.slice(0, 4).map((peer) => (
                <span key={peer.uri} className="f3-inst-chip f3-mono" title={peer.uri}>
                  {peer.uri}
                </span>
              ))}
              {config.peers.length > 4 ? (
                <span className="f3-inst-chip">+{config.peers.length - 4}</span>
              ) : null}
            </div>
          ) : (
            <div className="f3-ws-section__hint" style={{ marginTop: 6 }}>
              没有固定对端，等待被发现。
            </div>
          )}
          {config?.proxy_networks.length ? (
            <div className="f3-inst-chips">
              {config.proxy_networks.map((network) => (
                <span key={network.cidr} className="f3-inst-chip f3-mono">
                  代理 {network.cidr}
                </span>
              ))}
            </div>
          ) : null}
        </section>

        <section className="f3-inst-card">
          <h4>运行</h4>
          <div className="f3-kv">
            <span>状态</span>
            <b>{instance?.state_label ?? '—'}</b>
          </div>
          <div className="f3-kv">
            <span>自</span>
            <b>{formatTime(instance?.since)}</b>
          </div>
          <div className="f3-kv">
            <span>重启次数</span>
            <b>{instance?.restart_count ?? 0}</b>
          </div>
          <div className="f3-kv">
            <span>监听</span>
            <b className="f3-mono">
              {config
                ? `${config.listeners.tcp} TCP · ${config.listeners.udp} UDP · ${config.listeners.wg} WG · WS ${
                    config.listeners.ws ? '开' : '关'
                  }`
                : '—'}
            </b>
          </div>
          <div className="f3-kv">
            <span>目录</span>
            <b className="f3-mono" title={config?.dir}>
              {config?.dir ?? '—'}
            </b>
          </div>
          <div className="f3-kv">
            <span>日志</span>
            <b className="f3-mono" title={config?.running?.log_path}>
              {config?.running?.log_path ?? '—'}
            </b>
          </div>
        </section>
      </div>

      <div className="f3-inst-actions">
        <button
          type="button"
          className={running ? 'f3-ws-btn f3-ws-btn--danger' : 'f3-ws-btn f3-ws-btn--on'}
          onClick={() => instanceId && (running ? onStopInstance(instanceId) : onStartInstance(instanceId))}
          disabled={!instanceId || busy}
        >
          <PowerGlyph size={14} />
          {busy ? '处理中…' : running ? '停止实例' : '启动实例'}
        </button>
        {instance?.ipv4 ? (
          <button
            type="button"
            className="f3-ws-btn"
            onClick={() => void copy(instance.ipv4 as string, '虚拟地址')}
          >
            复制虚拟地址
          </button>
        ) : null}
        {node?.peer_id ? (
          <button
            type="button"
            className="f3-ws-btn"
            onClick={() => void copy(node.peer_id as string, '节点 ID')}
          >
            复制节点 ID
          </button>
        ) : null}
        <button
          type="button"
          className="f3-ws-btn"
          onClick={() => instanceId && onShare(instanceId)}
          disabled={!instanceId}
        >
          <ShareGlyph size={14} />
          分享 / 邀请
        </button>
        <button type="button" className="f3-ws-btn" onClick={onLegacy}>
          打开旧版实例管理
        </button>
        <button
          type="button"
          className="f3-ws-btn f3-ws-btn--danger f3-inst-delete"
          onClick={() => void removeInstance()}
          disabled={deleting}
        >
          {deleting ? '删除中…' : '删除实例'}
        </button>
      </div>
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
              实例工作台
            </div>
            <h2 className="f3-workspace__title" id={titleId} title={instance?.name}>
              {instance?.name ?? '实例不存在'}
            </h2>
            <p className="f3-workspace__sub">
              {instance
                ? `${instance.state_label} · ${networkName} · ${
                    instance.ipv4 ?? instanceKindLabel(instance.kind)
                  }`
                : '实例可能已被删除或移出当前网络。'}
            </p>
          </div>
          <div className="f3-workspace__head-actions">
            <button
              type="button"
              className="f3-ws-btn"
              onClick={() => instanceId && onShare(instanceId)}
              disabled={!instanceId}
              title="分享 / 邀请设备"
            >
              <ShareGlyph size={14} />
              分享
            </button>
            <button
              ref={closeRef}
              type="button"
              className="f3-icon-close"
              aria-label="关闭实例工作台"
              onClick={onClose}
            >
              <CloseGlyph />
            </button>
          </div>
        </header>

        <nav className="f3-workspace__tabs" role="tablist" aria-label="实例工作台分区">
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
          {!instance ? (
            <div className="f3-workspace__inner">
              <div className="f3-ws-empty">实例已不存在。关闭后重新选择一个本机实例。</div>
            </div>
          ) : tab === 'traffic' ? (
            renderTraffic()
          ) : tab === 'routes' ? (
            <div className="f3-workspace__inner">
              <FieldRoutesTab primary={instance} notify={notify} />
            </div>
          ) : tab === 'logs' ? (
            <div className="f3-workspace__inner">
              <FieldLogsTab primary={instance} notify={notify} />
            </div>
          ) : (
            renderConfig()
          )}
        </div>
      </div>

      {editing ? (
        <InstanceEditDialog
          open
          instance={instance}
          config={config}
          onClose={() => setEditing(false)}
          onSaved={handleSaved}
        />
      ) : null}
    </>
  );
}