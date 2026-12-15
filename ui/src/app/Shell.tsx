import { useEffect, useState, type ReactNode } from 'react';

import { SideNav, type ShellNavGroup } from './SideNav';
import { StatusBar, type ShellStatus } from './StatusBar';
import { TopBar, type ShellHealth, type ShellTheme } from './TopBar';

export type { ShellHealth, ShellNavGroup, ShellStatus, ShellTheme };

export interface ShellProps {
  groups: readonly ShellNavGroup[];
  active: string;
  onNavigate: (id: string) => void;
  breadcrumbs?: readonly string[];
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  onCommand: () => void;
  health?: ShellHealth;
  unread?: number;
  onNotifications?: () => void;
  theme: ShellTheme;
  onThemeChange: (theme: ShellTheme) => void;
  extraTopbar?: ReactNode;
  status?: ShellStatus;
  inspector?: ReactNode;
  onInspectorClose?: () => void;
}

export function Shell({
  groups,
  active,
  onNavigate,
  breadcrumbs,
  title,
  meta,
  actions,
  children,
  onCommand,
  health,
  unread,
  onNotifications,
  theme,
  onThemeChange,
  extraTopbar,
  status,
  inspector,
  onInspectorClose,
}: ShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 1199px)').matches,
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const query = window.matchMedia('(max-width: 1199px)');
    const onChange = () => setNarrow(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const effectiveCollapsed = collapsed || narrow;

  return (
    <div className="v2-shell">
      <SideNav
        groups={groups}
        active={active}
        onNavigate={onNavigate}
        collapsed={effectiveCollapsed}
        onToggle={() => setCollapsed((current) => !current)}
      />

      <div className="v2-main">
        <TopBar
          onCommand={onCommand}
          health={health}
          unread={unread}
          onNotifications={onNotifications}
          theme={theme}
          onThemeChange={onThemeChange}
          extra={extraTopbar}
        />

        <header className="v2-pagehead">
          <div className="v2-pagehead__text">
            {breadcrumbs && breadcrumbs.length > 0 ? (
              <nav className="v2-pagehead__crumbs" aria-label="面包屑">
                {breadcrumbs.map((crumb, index) => (
                  <span key={`${crumb}-${index}`}>
                    {index > 0 ? '/ ' : ''}
                    {crumb}
                  </span>
                ))}
              </nav>
            ) : null}
            <div className="v2-pagehead__title-row">
              <h1 className="v2-pagehead__title">{title}</h1>
              {meta ? <div className="v2-pagehead__meta">{meta}</div> : null}
            </div>
          </div>
          {actions ? <div className="v2-pagehead__actions">{actions}</div> : null}
        </header>

        <div className="v2-workspace">
          <div className="v2-workspace__main">
            <div className="v2-content">{children}</div>
          </div>

          {inspector ? (
            <>
              <div
                className="v2-inspector__backdrop"
                onClick={onInspectorClose}
                aria-hidden="true"
              />
              <aside className="v2-inspector" aria-label="详情">
                {inspector}
              </aside>
            </>
          ) : null}
        </div>

        {status ? <StatusBar {...status} /> : null}
      </div>
    </div>
  );
}