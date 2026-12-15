import type { ReactNode } from 'react';

import { Icon, type IconName } from './icons';

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
}

export function EmptyState({ title, description, icon = 'search', action }: EmptyStateProps) {
  return (
    <div className="v2-empty">
      <span className="v2-empty__icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <span className="v2-empty__title">{title}</span>
      {description ? <span className="v2-empty__desc">{description}</span> : null}
      {action ? <span className="v2-empty__action">{action}</span> : null}
    </div>
  );
}

export interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = '正在加载…' }: LoadingStateProps) {
  return (
    <div className="v2-loading" role="status">
      <span className="v2-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}