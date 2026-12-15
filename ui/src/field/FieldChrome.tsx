import { useEffect, useRef, useState, type CSSProperties, type Ref } from 'react';

import { formatClock, sinceMsText } from '../format';
import type { NetworkView, TimelineEntry } from '../types';
import type { FieldHub } from './model';
import {
  BellGlyph,
  ChevronGlyph,
  CommandGlyph,
  FieldMark,
  ListGlyph,
  MoonGlyph,
  SearchGlyph,
  ShareGlyph,
  SlidersGlyph,
  SunGlyph,
} from './icons';

export interface FieldChromeProps {
  network: NetworkView | null;
  networks: NetworkView[];
  currentKey: string | null;
  recentEvents: TimelineEntry[];
  hub: FieldHub;
  demo: boolean;
  engine: string;
  deviceCount: number;
  hiddenCount: number;
  listOpen: boolean;
  listButtonRef?: Ref<HTMLButtonElement>;
  themeResolved: 'light' | 'dark';
  onSelectNetwork: (key: string) => void;
  onOpenCommand: () => void;
  onOpenList: () => void;
  onOpenSettings: () => void;
  onManage: () => void;
  onCreateNetwork: () => void;
  onJoinNetwork: () => void;
  onShare: () => void;
  onToggleTheme: () => void;
}

const KIND_LABEL: Record<TimelineEntry['kind'], string> = {
  lifecycle: '状态',
  fault: '故障',
  system: '系统',
};

function networkMeta(network: NetworkView): string {
  if (network.total === 0) return '无实例';
  return `${network.running}/${network.total} 运行`;
}

export function FieldChrome({
  network,
  networks,
  currentKey,
  recentEvents,
  hub,
  demo,
  engine,
  deviceCount,
  hiddenCount,
  listOpen,
  listButtonRef,
  themeResolved,
  onSelectNetwork,
  onOpenCommand,
  onOpenList,
  onOpenSettings,
  onManage,
  onCreateNetwork,
  onJoinNetwork,
  onShare,
  onToggleTheme,
}: FieldChromeProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifyOpen, setNotifyOpen] = useState(false);
  const [seenAtMs, setSeenAtMs] = useState(0);
  const switcherRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const notifyBtnRef = useRef<HTMLButtonElement>(null);
  const notifyRef = useRef<HTMLElement>(null);
  const recent = recentEvents[0];
  const urgentCount = recentEvents.filter(
    (entry) => entry.level === 'warn' || entry.level === 'error',
  ).length;
  const notifyNew = Boolean(
    recent && (recent.level === 'warn' || recent.level === 'error') && recent.at_ms > seenAtMs,
  );

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target) || switcherRef.current?.contains(target)) return;
      setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      switcherRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!notifyOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (notifyRef.current?.contains(target) || notifyBtnRef.current?.contains(target)) return;
      setNotifyOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setNotifyOpen(false);
        notifyBtnRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [notifyOpen]);

  useEffect(() => {
    if (notifyOpen && recent) setSeenAtMs(recent.at_ms);
  }, [notifyOpen, recent?.at_ms]);

  const chooseNetwork = (key: string) => {
    onSelectNetwork(key);
    setMenuOpen(false);
    setNotifyOpen(false);
  };

  return (
    <>
      <header className="f3-topbar">
        <div ref={switcherRef}>
          <button
            type="button"
            className="f3-network-switcher"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => {
              setNotifyOpen(false);
              setMenuOpen((open) => !open);
            }}
          >
            <FieldMark size={22} className="f3-brand-mark" />
            <span className="f3-network-switcher__name">{network?.name ?? '选择网络'}</span>
            <span
              className="f3-dot"
              style={{
                '--f3-dot-color': network && network.running > 0 ? 'var(--f3-teal)' : 'var(--f3-text-3)',
              } as CSSProperties}
            />
            <ChevronGlyph className="f3-chev" />
          </button>
        </div>

        <div className="f3-top-tools">
          <button type="button" className="f3-search-pill" onClick={onOpenCommand} aria-label="搜索设备或操作">
            <SearchGlyph />
            <span>搜索设备</span>
            <kbd>Ctrl K</kbd>
          </button>
          <button
            type="button"
            className="f3-icon-btn"
            onClick={onToggleTheme}
            aria-label={themeResolved === 'dark' ? '切换到日间主题' : '切换到深夜主题'}
            title={themeResolved === 'dark' ? '切换到日间主题' : '切换到深夜主题'}
          >
            {themeResolved === 'dark' ? <SunGlyph /> : <MoonGlyph />}
          </button>
          <button
            ref={notifyBtnRef}
            type="button"
            className={`f3-icon-btn${notifyOpen ? ' is-active' : ''}`}
            onClick={() => {
              setMenuOpen(false);
              setNotifyOpen((open) => {
                const next = !open;
                if (next) setSeenAtMs(recent?.at_ms ?? 0);
                return next;
              });
            }}
            aria-label="通知"
            aria-haspopup="dialog"
            aria-expanded={notifyOpen}
            title="通知"
          >
            <BellGlyph />
            {notifyNew && !notifyOpen ? <span className="f3-notify-dot" aria-hidden="true" /> : null}
          </button>
        </div>
      </header>

      <div ref={menuRef} className={`f3-network-menu${menuOpen ? ' is-open' : ''}`} role="menu" aria-label="切换网络">
        <div className="f3-menu-label">我的网络</div>
        {networks.map((item) => {
          const active = item.key === currentKey;
          return (
            <button
              key={item.key}
              type="button"
              className={`f3-menu-item${active ? ' is-active' : ''}`}
              role="menuitemradio"
              aria-checked={active}
              onClick={() => chooseNetwork(item.key)}
            >
              <span
                className="f3-dot"
                style={{
                  '--f3-dot-color': item.running > 0 ? 'var(--f3-teal)' : 'var(--f3-text-3)',
                } as CSSProperties}
              />
              <span>{item.name}</span>
              <span className="f3-menu-item__count">{networkMeta(item)}</span>
            </button>
          );
        })}
        {networks.length === 0 ? <div className="f3-menu-label">还没有网络</div> : null}
        <div className="f3-menu-foot">
          <button
            type="button"
            className="f3-menu-manage"
            onClick={() => {
              setMenuOpen(false);
              onManage();
            }}
          >
            管理当前网络
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onCreateNetwork();
            }}
          >
            新建网络
          </button>
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              onJoinNetwork();
            }}
          >
            加入网络
          </button>
        </div>
      </div>

      <section
        ref={notifyRef}
        className={`f3-notify-panel${notifyOpen ? ' is-open' : ''}`}
        role="dialog"
        aria-label="通知"
        aria-hidden={!notifyOpen}
      >
        <header className="f3-notify-panel__head">
          <div>
            <div className="f3-notify-panel__title">通知</div>
            <div className="f3-notify-panel__sub">最近事件 · {recentEvents.length} 条</div>
          </div>
          {urgentCount > 0 ? (
            <span className="f3-ws-badge f3-ws-badge--danger">{urgentCount} 条需处理</span>
          ) : null}
        </header>
        <div className="f3-notify-panel__list">
          {recentEvents.length === 0 ? (
            <div className="f3-notify-empty">
              还没有事件。启停实例或对端上线后会出现在这里。
            </div>
          ) : (
            recentEvents.map((entry, index) => (
              <article
                key={`${entry.at_ms}-${index}`}
                className={`f3-notify-item is-${entry.level}`}
              >
                <span className="f3-notify-item__dot" aria-hidden="true" />
                <div className="f3-notify-item__main">
                  <div className="f3-notify-item__top">
                    <b>{entry.instance_name || '系统'}</b>
                    <span className="f3-notify-item__kind">{KIND_LABEL[entry.kind]}</span>
                    <time title={formatClock(entry.at_ms)}>{sinceMsText(entry.at_ms)}</time>
                  </div>
                  <p>{entry.text}</p>
                </div>
              </article>
            ))
          )}
        </div>
        <footer className="f3-notify-panel__foot">只显示最近事件，不是完整日志。</footer>
      </section>

      <nav className="f3-dock" aria-label="快捷操作">
        <button type="button" className="f3-dock-btn" onClick={onShare}>
          <ShareGlyph />
          <span>分享</span>
        </button>
        <button
          ref={listButtonRef}
          type="button"
          className={`f3-dock-btn${listOpen ? ' is-active' : ''}`}
          onClick={onOpenList}
        >
          <ListGlyph />
          <span>{listOpen ? '画布' : '列表'}</span>
        </button>
        <span className="f3-dock-divider" />
        <button type="button" className="f3-dock-btn" onClick={onOpenSettings}>
          <SlidersGlyph />
          <span>设置</span>
        </button>
        <button type="button" className="f3-dock-btn" onClick={onOpenCommand}>
          <CommandGlyph />
          <span>命令</span>
        </button>
      </nav>

      <div className="f3-canvas-meta">
        <strong>画布</strong>
        <span className="f3-legend">
          <span className="f3-dot" style={{ '--f3-dot-color': 'var(--f3-teal)' } as CSSProperties} />
          在线
        </span>
        <span className="f3-legend">
          <span className="f3-dot" style={{ '--f3-dot-color': 'var(--f3-warning-fill)' } as CSSProperties} />
          注意
        </span>
        <span className="f3-legend">
          <span className="f3-dot" style={{ '--f3-dot-color': 'var(--f3-text-3)' } as CSSProperties} />
          离线
        </span>
        <span>
          {deviceCount} 台设备{hiddenCount > 0 ? `，另有 ${hiddenCount} 台在列表` : '，点击查看详情'}
        </span>
      </div>

      <div className="f3-engine-chip">
        <span
          className="f3-dot"
          style={{
            '--f3-dot-color': hub.connected ? 'var(--f3-teal)' : 'var(--f3-text-3)',
          } as CSSProperties}
        />
        <span>{engine}</span>
        <span className="f3-sep" />
        <span>{hub.proto}</span>
        <span className="f3-sep" />
        <span>{hub.latency === '—' ? '等待采样' : hub.latency}</span>
        {demo ? (
          <>
            <span className="f3-sep" />
            <span className="f3-demo">DEMO</span>
          </>
        ) : null}
      </div>
    </>
  );
}