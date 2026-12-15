import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

import { useFocusTrap } from '../lib/focus';
import { IconButton } from './Button';

export type DialogVariant = 'dialog' | 'drawer';

/**
 * Portal 必须落在 `.ui-v2` 内部，否则 scoped CSS 和设计 token 都不会生效。
 * Phase 1 把 `.ui-v2` 提升为根节点后，这里自然仍取到同一个容器。
 */
function portalRoot(): HTMLElement {
  return document.querySelector<HTMLElement>('.ui-v2') ?? document.body;
}

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  variant?: DialogVariant;
  size?: 'sm' | 'md' | 'lg';
  /** 是否允许 Esc / 点背景 / 右上角关闭；提交中应传 false。 */
  dismissible?: boolean;
  /** 不渲染标准 header/body/footer，由调用方接管布局（如命令面板）。 */
  bare?: boolean;
  className?: string;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  variant = 'dialog',
  size = 'md',
  dismissible = true,
  bare = false,
  className,
  initialFocusRef,
}: DialogProps) {
  const id = useId();
  const titleId = `v2-dialog-title-${id}`;
  const descriptionId = description ? `v2-dialog-desc-${id}` : undefined;
  const dialogRef = useRef<HTMLDivElement>(null);

  useFocusTrap(dialogRef, open, {
    onEscape: dismissible ? onClose : undefined,
    initialFocusRef,
  });

  // 模态期间锁背景滚动；恢复为打开前的值，避免覆盖其他调用方的设置。
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  if (!open) return null;

  const sizeClass =
    size === 'lg' ? 'v2-dialog--wide' : size === 'sm' ? 'v2-dialog--sm' : '';
  const classes = [
    'v2-dialog',
    sizeClass,
    variant === 'drawer' ? 'v2-dialog--drawer' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  const overlayClasses = ['v2-overlay', variant === 'drawer' ? 'v2-overlay--drawer' : '']
    .filter(Boolean)
    .join(' ');

  return createPortal(
    <div
      className={overlayClasses}
      onMouseDown={(event) => {
        if (dismissible && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className={classes}
        role="dialog"
        aria-modal="true"
        aria-labelledby={bare ? undefined : titleId}
        aria-label={bare ? title : undefined}
        aria-describedby={!bare ? descriptionId : undefined}
        tabIndex={-1}
      >
        {!bare ? (
          <header className="v2-dialog__head">
            <div>
              <h2 id={titleId} className="v2-dialog__title">
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="v2-dialog__desc">
                  {description}
                </p>
              ) : null}
            </div>
            {dismissible ? (
              <IconButton
                className="v2-dialog__close"
                size="sm"
                variant="ghost"
                label="关闭"
                icon="x"
                onClick={onClose}
              />
            ) : null}
          </header>
        ) : null}

        {bare ? (
          children
        ) : children != null ? (
          <div className="v2-dialog__body">{children}</div>
        ) : null}

        {!bare && footer ? <footer className="v2-dialog__foot">{footer}</footer> : null}
      </div>
    </div>,
    portalRoot(),
  );
}

export type DrawerProps = Omit<DialogProps, 'variant'>;

export function Drawer(props: DrawerProps) {
  return <Dialog {...props} variant="drawer" />;
}