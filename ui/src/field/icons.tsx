import type { ReactNode, SVGProps } from 'react';

import type { FieldDeviceType } from './model';

type GlyphProps = Omit<SVGProps<SVGSVGElement>, 'name'> & { size?: number; children?: ReactNode };

const DEVICE_PATHS: Record<FieldDeviceType, ReactNode> = {
  router: (
    <>
      <rect x="3.2" y="7" width="11.6" height="6.6" rx="2" />
      <path d="M6 7V4.2M12 7V3.2" />
      <circle cx="6" cy="10.3" r=".65" fill="currentColor" stroke="none" />
      <circle cx="8.4" cy="10.3" r=".65" fill="currentColor" stroke="none" />
    </>
  ),
  laptop: (
    <>
      <rect x="4.2" y="4.5" width="9.6" height="7" rx="1.5" />
      <path d="M2.6 13.2h12.8" />
      <path d="M7.5 13.2l.4-1.7h2.2l.4 1.7" />
    </>
  ),
  server: (
    <>
      <rect x="3.2" y="3.2" width="11.6" height="4.6" rx="1.4" />
      <rect x="3.2" y="10.2" width="11.6" height="4.6" rx="1.4" />
      <circle cx="5.8" cy="5.5" r=".55" fill="currentColor" stroke="none" />
      <circle cx="5.8" cy="12.5" r=".55" fill="currentColor" stroke="none" />
    </>
  ),
  desktop: (
    <>
      <rect x="3.2" y="3.2" width="11.6" height="8" rx="1.5" />
      <path d="M6.8 14.2h4.4M9 11.2v3" />
    </>
  ),
  phone: (
    <>
      <rect x="5.2" y="2.6" width="7.6" height="12.8" rx="2" />
      <path d="M8 13.2h2" />
    </>
  ),
  tablet: (
    <>
      <rect x="3.6" y="2.6" width="10.8" height="12.8" rx="2" />
      <circle cx="9" cy="13.2" r=".55" fill="currentColor" stroke="none" />
    </>
  ),
  tv: (
    <>
      <rect x="2.8" y="3.4" width="12.4" height="8" rx="1.5" />
      <path d="M6.8 14.2h4.4M9 11.4v2.8" />
    </>
  ),
  printer: (
    <>
      <path d="M5.2 7V3.4h7.6V7" />
      <rect x="3.2" y="7" width="11.6" height="5.6" rx="1.5" />
      <rect x="5.8" y="10.4" width="6.4" height="4" rx=".8" />
    </>
  ),
};

export function DeviceGlyph({ type, size = 18, ...rest }: GlyphProps & { type: FieldDeviceType }) {
  return (
    <svg
      viewBox="0 0 18 18"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {DEVICE_PATHS[type]}
    </svg>
  );
}

export function FieldMark({ size = 20, ...rest }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      aria-hidden="true"
      {...rest}
    >
      <ellipse
        cx="12"
        cy="12"
        rx="9"
        ry="5.5"
        transform="rotate(-28 12 12)"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <circle cx="12" cy="12" r="2.3" fill="currentColor" />
      <circle cx="19.2" cy="7.6" r="1.8" fill="currentColor" />
    </svg>
  );
}

function Glyph({ size = 20, children, ...rest }: GlyphProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function PowerGlyph({ size = 18, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M12 3v9" />
      <path d="M7.2 5.8a8 8 0 1 0 9.6 0" />
    </Glyph>
  );
}

export function ShareGlyph({ size = 19, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6" />
    </Glyph>
  );
}

export function ListGlyph({ size = 19, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M8 6h12M8 12h12M8 18h12" />
      <circle cx="4" cy="6" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="12" r="1" fill="currentColor" stroke="none" />
      <circle cx="4" cy="18" r="1" fill="currentColor" stroke="none" />
    </Glyph>
  );
}

export function SlidersGlyph({ size = 19, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M4 7h16M4 17h16" />
      <circle cx="9" cy="7" r="2.2" fill="var(--f3-surface)" />
      <circle cx="15" cy="17" r="2.2" fill="var(--f3-surface)" />
    </Glyph>
  );
}

export function CommandGlyph({ size = 19, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
      <path d="M19 17l.8 2.2L22 20l-2.2.8L19 23l-.8-2.2L16 20l2.2-.8L19 17z" />
    </Glyph>
  );
}

export function PlusGlyph({ size = 17, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M12 5v14M5 12h14" />
    </Glyph>
  );
}

export function ChevronGlyph({ size = 15, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M6 9l6 6 6-6" />
    </Glyph>
  );
}

export function SearchGlyph({ size = 17, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4 4" />
    </Glyph>
  );
}

export function CloseGlyph({ size = 17, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Glyph>
  );
}

export function BellGlyph({ size = 17, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </Glyph>
  );
}

export function SunGlyph({ size = 17, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </Glyph>
  );
}

export function MoonGlyph({ size = 17, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M20 15.2A8.5 8.5 0 0 1 8.8 4a8.5 8.5 0 1 0 11.2 11.2z" />
    </Glyph>
  );
}

export function RefreshGlyph({ size = 17, ...rest }: GlyphProps) {
  return (
    <Glyph size={size} {...rest}>
      <path d="M20 11a8 8 0 1 0-2.3 5.7" />
      <path d="M20 4v7h-7" />
    </Glyph>
  );
}