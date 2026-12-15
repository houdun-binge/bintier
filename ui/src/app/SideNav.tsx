import { useState } from 'react';

import appIcon from '../assets/app-icon.png';
import { IconButton } from '../ui/Button';
import { Icon, type IconName } from '../ui/icons';

export interface ShellNavItem {
  id: string;
  label: string;
  icon: IconName;
  badge?: string | number;
}

export interface ShellNavGroup {
  id: string;
  label?: string;
  items: readonly ShellNavItem[];
  collapsible?: boolean;
}

export interface SideNavProps {
  groups: readonly ShellNavGroup[];
  active: string;
  onNavigate: (id: string) => void;
  collapsed: boolean;
  onToggle: () => void;
}

export function SideNav({ groups, active, onNavigate, collapsed, onToggle }: SideNavProps) {
  const [closedGroups, setClosedGroups] = useState<string[]>([]);

  const toggleGroup = (id: string) => {
    setClosedGroups((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  return (
    <nav className="v2-nav" data-collapsed={collapsed ? 'true' : 'false'} aria-label="主导航">
      <div className="v2-nav__brand">
        <img className="v2-nav__logo" src={appIcon} alt="" aria-hidden="true" draggable={false} />
        <div className="v2-nav__brand-text">
          <span className="v2-nav__name">BinTier</span>
          <span className="v2-nav__sub">UI V2 · Phase 0</span>
        </div>
      </div>

      <div className="v2-nav__groups">
        {groups.map((group) => {
          const groupClosed = !collapsed && closedGroups.includes(group.id);
          return (
            <div key={group.id} className="v2-nav__group">
              {group.label ? (
                group.collapsible && !collapsed ? (
                  <button
                    type="button"
                    className="v2-nav__group-toggle"
                    aria-expanded={!groupClosed}
                    onClick={() => toggleGroup(group.id)}
                  >
                    <Icon name={groupClosed ? 'chevronRight' : 'chevronDown'} size={12} />
                    {group.label}
                  </button>
                ) : (
                  <div className="v2-nav__group-label">{group.label}</div>
                )
              ) : null}

              {!groupClosed
                ? group.items.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="v2-nav__item"
                      aria-current={active === item.id ? 'page' : undefined}
                      aria-label={collapsed ? item.label : undefined}
                      title={collapsed ? item.label : undefined}
                      onClick={() => onNavigate(item.id)}
                    >
                      <Icon name={item.icon} size={16} className="v2-nav__icon" />
                      <span className="v2-nav__label">{item.label}</span>
                      {item.badge !== undefined ? (
                        <span className="v2-nav__badge">{item.badge}</span>
                      ) : null}
                    </button>
                  ))
                : null}
            </div>
          );
        })}
      </div>

      <div className="v2-nav__foot">
        <IconButton
          size="sm"
          variant="ghost"
          label={collapsed ? '展开导航' : '折叠导航'}
          icon={collapsed ? 'chevronRight' : 'chevronLeft'}
          onClick={onToggle}
        />
      </div>
    </nav>
  );
}