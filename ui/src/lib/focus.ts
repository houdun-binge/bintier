import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * 叠层弹窗（确认框盖在表单上）同时挂焦点陷阱时，两个 focusin 处理器会互相
 * 把焦点拉回自己，形成无限递归。用栈保证只有最上层陷阱响应。
 */
const trapStack: symbol[] = [];

function focusableWithin(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    if (el.hasAttribute('disabled')) return false;
    return el.getClientRects().length > 0;
  });
}

/**
 * 记录打开前的焦点，关闭时还回去。
 * Dialog 的 useFocusTrap 已内置调用，单独使用时可包非模态浮层。
 */
export function useRestoreFocus(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const previous = document.activeElement as HTMLElement | null;
    return () => {
      previous?.focus?.();
    };
  }, [active]);
}

export interface FocusTrapOptions {
  /** Esc 时执行；不传表示该浮层不允许用 Esc 关闭。 */
  onEscape?: () => void;
  /** 打开时优先聚焦的控件；通常是“取消”按钮或搜索框。 */
  initialFocusRef?: RefObject<HTMLElement | null>;
}

/**
 * 把 Tab / Shift+Tab 限制在容器内，并在打开时聚焦第一个可聚焦控件。
 * 关闭时由 useRestoreFocus 把焦点还给触发者。
 */
export function useFocusTrap(
  ref: RefObject<HTMLElement | null>,
  active: boolean,
  options: FocusTrapOptions = {},
): void {
  useRestoreFocus(active);

  const escapeRef = useRef(options.onEscape);
  escapeRef.current = options.onEscape;
  const initialRef = useRef(options.initialFocusRef);
  initialRef.current = options.initialFocusRef;

  useEffect(() => {
    if (!active) return;
    const root = ref.current;
    if (!root) return;

    const token = Symbol('focus-trap');
    trapStack.push(token);
    const isTop = () => trapStack[trapStack.length - 1] === token;

    const raf = window.requestAnimationFrame(() => {
      if (!isTop()) return;
      const target =
        initialRef.current?.current ??
        root.querySelector<HTMLElement>('[data-autofocus]') ??
        focusableWithin(root)[0] ??
        root;
      target.focus();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop()) return;
      if (event.key === 'Escape') {
        if (escapeRef.current) {
          event.preventDefault();
          escapeRef.current();
        }
        return;
      }
      if (event.key !== 'Tab') return;

      const items = focusableWithin(root);
      if (items.length === 0) {
        event.preventDefault();
        root.focus();
        return;
      }

      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;

      if (event.shiftKey) {
        if (current === first || !root.contains(current)) {
          event.preventDefault();
          last.focus();
        }
      } else if (current === last || !root.contains(current)) {
        event.preventDefault();
        first.focus();
      }
    };

    const onFocusIn = (event: FocusEvent) => {
      if (!isTop()) return;
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (root.contains(target)) return;
      event.stopPropagation();
      const items = focusableWithin(root);
      (items[0] ?? root).focus();
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn, true);

    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      const index = trapStack.indexOf(token);
      if (index >= 0) trapStack.splice(index, 1);
    };
  }, [active, ref]);
}