import type { ReactNode, SVGProps } from 'react';

/**
 * Phase 0 的最小图标集：统一 20×20 viewBox、1.5 描边、随 currentColor。
 * 后续可以整体替换成 Fluent UI System Icons，组件 API 不变。
 */
const PATHS = {
  overview: (
    <>
      <rect x="2.75" y="2.75" width="6" height="6" rx="1.4" />
      <rect x="11.25" y="2.75" width="6" height="6" rx="1.4" />
      <rect x="2.75" y="11.25" width="6" height="6" rx="1.4" />
      <rect x="11.25" y="11.25" width="6" height="6" rx="1.4" />
    </>
  ),
  networks: (
    <>
      <circle cx="10" cy="4" r="2.1" />
      <circle cx="4" cy="15.5" r="2.1" />
      <circle cx="16" cy="15.5" r="2.1" />
      <path d="M8.4 5.6L5.4 13.5M11.6 5.6l3 7.9M6.1 15.5h7.8" />
    </>
  ),
  instances: (
    <>
      <rect x="2.9" y="3.4" width="14.2" height="5.2" rx="1.5" />
      <rect x="2.9" y="11.4" width="14.2" height="5.2" rx="1.5" />
      <path d="M5.9 6h.01M5.9 14h.01" />
    </>
  ),
  settings: (
    <>
      <circle cx="10" cy="10" r="2.6" />
      <path d="M10 2.6v1.8M10 15.6v1.8M3.8 3.8l1.3 1.3M14.9 14.9l1.3 1.3M2.6 10h1.8M15.6 10h1.8M3.8 16.2l1.3-1.3M14.9 5.1l1.3-1.3" />
    </>
  ),
  kernels: (
    <>
      <path d="M10 2.6l6.4 3.7v7.4L10 17.4 3.6 13.7V6.3z" />
      <path d="M3.6 6.3L10 10l6.4-3.7M10 10v7.4" />
    </>
  ),
  servers: (
    <>
      <rect x="2.9" y="2.8" width="14.2" height="5.6" rx="1.5" />
      <rect x="2.9" y="11.6" width="14.2" height="5.6" rx="1.5" />
      <path d="M5.8 5.6h.01M5.8 14.4h.01M9 5.6h4.5M9 14.4h4.5" />
    </>
  ),
  diagnostics: (
    <>
      <path d="M2.6 10h3l2-5.2 3.6 10.4 2.2-5.2h3.9" />
      <path d="M2.6 15.4h14.8" />
    </>
  ),
  components: (
    <>
      <rect x="2.75" y="2.75" width="6" height="6" rx="1.4" />
      <rect x="11.25" y="2.75" width="6" height="6" rx="1.4" />
      <rect x="2.75" y="11.25" width="6" height="6" rx="1.4" />
      <path d="M14.25 11.25v6M11.25 14.25h6" />
    </>
  ),
  search: (
    <>
      <circle cx="8.8" cy="8.8" r="5.3" />
      <path d="M12.8 12.8l4 4" />
    </>
  ),
  bell: (
    <>
      <path d="M5.4 8.3a4.6 4.6 0 019.2 0c0 3.2 1.2 4.4 1.2 4.4H4.2s1.2-1.2 1.2-4.4z" />
      <path d="M8.3 15.2a1.8 1.8 0 003.4 0" />
    </>
  ),
  moon: <path d="M16.2 12.6A6.8 6.8 0 017.4 3.8a6.8 6.8 0 108.8 8.8z" />,
  sun: (
    <>
      <circle cx="10" cy="10" r="3.6" />
      <path d="M10 2.1v1.8M10 16.1v1.8M2.1 10h1.8M16.1 10h1.8M4.4 4.4l1.3 1.3M14.3 14.3l1.3 1.3M4.4 15.6l1.3-1.3M14.3 5.7l1.3-1.3" />
    </>
  ),
  monitor: (
    <>
      <rect x="2.6" y="3.2" width="14.8" height="10.2" rx="1.6" />
      <path d="M7.5 16.8h5M10 13.4v3.4" />
    </>
  ),
  plus: <path d="M10 3.6v12.8M3.6 10h12.8" />,
  chevronDown: <path d="M5 7.5l5 5 5-5" />,
  chevronRight: <path d="M7.5 5l5 5-5 5" />,
  chevronLeft: <path d="M12.5 5l-5 5 5 5" />,
  x: <path d="M5 5l10 10M15 5L5 15" />,
  check: <path d="M4 10.5l4 4 8-9" />,
  alert: (
    <>
      <path d="M10 3.2L17.4 16H2.6z" />
      <path d="M10 7.4v4.2M10 14.2h.01" />
    </>
  ),
  play: <path d="M6.5 4.5l8 5.5-8 5.5z" fill="currentColor" stroke="none" />,
  stop: <rect x="5.5" y="5.5" width="9" height="9" rx="1.5" fill="currentColor" stroke="none" />,
  restart: (
    <>
      <path d="M16.2 10a6.2 6.2 0 11-2.1-4.7" />
      <path d="M16.4 3.6v4.2h-4.2" />
    </>
  ),
  more: (
    <>
      <circle cx="4.6" cy="10" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="10" cy="10" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15.4" cy="10" r="1.1" fill="currentColor" stroke="none" />
    </>
  ),
  terminal: (
    <>
      <rect x="2.6" y="3.2" width="14.8" height="13.6" rx="1.8" />
      <path d="M5.4 7.2l2.8 2.6-2.8 2.6M10.2 12.6h4.2" />
    </>
  ),
  arrowLeft: <path d="M16 10H4.5M9 5.5L4.5 10 9 14.5" />,
  copy: (
    <>
      <rect x="7.2" y="7.2" width="9.2" height="9.2" rx="1.5" />
      <path d="M4.6 12.8H3.6a1 1 0 01-1-1V3.6a1 1 0 011-1h8.2a1 1 0 011 1v1" />
    </>
  ),
  trash: (
    <>
      <path d="M3.6 5.6h12.8M8 3.4h4M5.2 5.6l.8 10.2a1.4 1.4 0 001.4 1.3h5.2a1.4 1.4 0 001.4-1.3l.8-10.2" />
      <path d="M8.4 8.6v5.2M11.6 8.6v5.2" />
    </>
  ),
  users: (
    <>
      <circle cx="7.6" cy="7" r="3.1" />
      <path d="M2.4 16.4c0-2.9 2.3-4.6 5.2-4.6s5.2 1.7 5.2 4.6" />
      <path d="M13.6 4.5a3 3 0 010 5.4M14.8 12.2c1.8.5 3 1.9 3 4.2" />
    </>
  ),
  download: (
    <>
      <path d="M10 3.2v9.2M6.2 8.8l3.8 3.8 3.8-3.8" />
      <path d="M3.8 16.8h12.4" />
    </>
  ),
  shield: (
    <>
      <path d="M10 2.6l6.2 2.5v5c0 3.6-2.5 6.5-6.2 7.5-3.7-1-6.2-3.9-6.2-7.5v-5z" />
      <path d="M7.4 9.9l1.9 1.9 3.4-3.6" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
  /** 有 title 时作为有语义的图片暴露给读屏；否则按装饰图标处理。 */
  title?: string;
}

export function Icon({ name, size = 16, title, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      {...rest}
    >
      {title ? <title>{title}</title> : null}
      {PATHS[name]}
    </svg>
  );
}