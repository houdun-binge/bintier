import type { ReactNode } from 'react';

export interface ShellStatus {
  left?: ReactNode;
  center?: ReactNode;
  right?: ReactNode;
}

export function StatusBar({ left, center, right }: ShellStatus) {
  return (
    <footer className="v2-statusbar">
      {left ? <span className="v2-statusbar__item">{left}</span> : null}
      {left && center ? <span className="v2-statusbar__sep" aria-hidden="true" /> : null}
      {center ? <span className="v2-statusbar__item">{center}</span> : null}
      <span className="v2-statusbar__grow" />
      {right ? <span className="v2-statusbar__item">{right}</span> : null}
    </footer>
  );
}