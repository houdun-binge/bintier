import { useCallback, useEffect, useState } from 'react';

/** 主题偏好：跟随系统，或强制某一种。 */
export type ThemePref = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'bintier.theme';

/** 早期版本用过这个 key 存过一版临时开关，读到就顺手迁过来。 */
const LEGACY_KEY = 'bintier-theme';

function readStored(): ThemePref {
  try {
    const v = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_KEY);
    if (v === 'light' || v === 'dark' || v === 'system') return v;
  } catch {
    // 存储被禁用时按跟随系统处理，不要因为读不到偏好就白屏。
  }
  return 'system';
}

function systemPrefersDark(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * 把偏好写到根元素上。
 *
 * 只有强制明/暗时才写 data-theme；跟随系统时移除属性，让 CSS 里的
 * `prefers-color-scheme` 媒体查询生效。这样系统换主题时界面能实时跟着变，
 * 不需要 JS 监听。
 */
function applyPref(pref: ThemePref): void {
  const root = document.documentElement;
  if (pref === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', pref);
}

export interface ThemeController {
  /** 用户选择的偏好（不是当前实际明暗）。 */
  pref: ThemePref;
  /** 当前实际生效的明暗，供需要真值的地方使用（如图表重绘）。 */
  resolved: 'light' | 'dark';
  setPref: (p: ThemePref) => void;
}

/**
 * 主题控制器。
 *
 * 首屏之前由 index.html 里的内联脚本先写一次 data-theme，避免深色用户
 * 先看到一帧白底；这里的 effect 只是把 React 状态和 DOM 对齐，不会闪。
 */
export function useTheme(): ThemeController {
  const [pref, setPrefState] = useState<ThemePref>(readStored);
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    applyPref(pref);
  }, [pref]);

  // 跟随系统时才需要监听：强制明/暗时系统变化与界面无关。
  useEffect(() => {
    if (pref !== 'system' || typeof matchMedia !== 'function') return;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [pref]);

  const setPref = useCallback((p: ThemePref) => {
    setPrefState(p);
    try {
      localStorage.setItem(STORAGE_KEY, p);
    } catch {
      // 存不了就只在本次会话生效，不打断用户操作。
    }
  }, []);

  const resolved: 'light' | 'dark' = pref === 'system' ? (systemDark ? 'dark' : 'light') : pref;

  return { pref, resolved, setPref };
}