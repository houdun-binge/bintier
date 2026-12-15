import type { ReactNode } from 'react';

import { IconButton } from '../ui/Button';
import { Icon, type IconName } from '../ui/icons';

export type ShellTheme = 'light' | 'dark' | 'system';

export interface ShellHealth {
  tone: 'ok' | 'warn' | 'danger';
  label: string;
  onClick?: () => void;
}

const THEME_META: Record<ShellTheme, { label: string; icon: IconName }> = {
  system: { label: '跟随系统', icon: 'monitor' },
  light: { label: '浅色', icon: 'sun' },
  dark: { label: '深色', icon: 'moon' },
};

const NEXT_THEME: Record<ShellTheme, ShellTheme> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
};

const HEALTH_DOT: Record<ShellHealth['tone'], string> = {
  ok: 'success',
  warn: 'warning',
  danger: 'danger',
};

export interface TopBarProps {
  onCommand: () => void;
  health?: ShellHealth;
  unread?: number;
  onNotifications?: () => void;
  theme: ShellTheme;
  onThemeChange: (theme: ShellTheme) => void;
  extra?: ReactNode;
}

export function TopBar({
  onCommand,
  health,
  unread = 0,
  onNotifications,
  theme,
  onThemeChange,
  extra,
}: TopBarProps) {
  const meta = THEME_META[theme];

  return (
    <header className="v2-topbar">
      <button type="button" className="v2-topbar__command" onClick={onCommand}>
        <Icon name="search" size={16} />
        <span>搜索网络、实例、服务或执行命令</span>
        <kbd>Ctrl K</kbd>
      </button>

      <div className="v2-topbar__spacer" />

      <div className="v2-topbar__actions">
        {extra}

        {health ? (
          <button
            type="button"
            className={`v2-health v2-health--${health.tone}`}
            onClick={health.onClick}
            title={health.label}
          >
            <span className={`v2-dot v2-dot--${HEALTH_DOT[health.tone]}`} aria-hidden="true" />
            {health.label}
          </button>
        ) : null}

        <span className="v2-topbar__bell">
          <IconButton
            variant="ghost"
            label={unread > 0 ? `通知（${unread} 条未读）` : '通知'}
            icon="bell"
            onClick={onNotifications}
          />
          {unread > 0 ? <span className="v2-topbar__badge">{unread}</span> : null}
        </span>

        <IconButton
          variant="ghost"
          label={`外观：${meta.label}，点击切换`}
          icon={meta.icon}
          onClick={() => onThemeChange(NEXT_THEME[theme])}
        />
      </div>
    </header>
  );
}