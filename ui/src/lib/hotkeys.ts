import { useEffect, useRef } from 'react';

export interface Hotkey {
  /** 小写或大写均可，内部统一转小写；特殊键用 'escape' / 'arrowdown' 等。 */
  key: string;
  /** Ctrl 或 Meta（跨平台）。 */
  mod?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
  alt?: boolean;
  /** 默认在输入框/文本域/contentEditable 内不触发。 */
  allowInInput?: boolean;
  handler: (event: KeyboardEvent) => void;
}

export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  if (target.isContentEditable) return true;
  return target.getAttribute('role') === 'textbox';
}

/** 中文输入法组合态：自定义 Enter 快捷键必须先检查。 */
export function isComposing(event: KeyboardEvent): boolean {
  return event.isComposing || event.keyCode === 229;
}

/**
 * 全局快捷键。bindings 用 ref 保存，避免调用方每次渲染都重绑监听。
 */
export function useHotkeys(bindings: Hotkey[]): void {
  const bindingsRef = useRef(bindings);
  bindingsRef.current = bindings;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const key = event.key.toLowerCase();

      for (const binding of bindingsRef.current) {
        if (binding.key.toLowerCase() !== key) continue;

        const wantsMod = binding.mod || binding.ctrl || binding.meta;
        if (binding.mod && !(event.ctrlKey || event.metaKey)) continue;
        if (binding.ctrl && !event.ctrlKey) continue;
        if (binding.meta && !event.metaKey) continue;
        if (!wantsMod && (event.ctrlKey || event.metaKey)) continue;
        if (binding.shift && !event.shiftKey) continue;
        if (binding.alt && !event.altKey) continue;
        if (!binding.allowInInput && isEditableTarget(event.target)) continue;

        binding.handler(event);
        return;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}