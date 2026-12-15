import type { ReactNode } from 'react';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

export interface BadgeProps {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = 'neutral', dot, children, className }: BadgeProps) {
  return (
    <span
      className={[
        'v2-badge',
        tone !== 'neutral' ? `v2-badge--${tone}` : '',
        className ?? '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {dot ? <span className={`v2-dot${tone !== 'neutral' ? ` v2-dot--${tone}` : ''}`} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export interface StatusDotProps {
  tone?: BadgeTone;
  /** 有 label 时作为语义图标；没有则按装饰点处理。 */
  label?: string;
}

export function StatusDot({ tone = 'neutral', label }: StatusDotProps) {
  return (
    <span
      className={`v2-dot${tone !== 'neutral' ? ` v2-dot--${tone}` : ''}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    />
  );
}