import { useCallback, useEffect, useState } from 'react';

export interface HashRoute {
  path: string;
  query: URLSearchParams;
  navigate: (to: string) => void;
}

function readHash(): { path: string; query: URLSearchParams } {
  const raw = window.location.hash.replace(/^#/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  return {
    path: pathPart || '/',
    query: new URLSearchParams(queryPart),
  };
}

/**
 * Phase 0 的极简 hash 路由。
 *
 * 只负责“当前路径 + query + navigate”；页面内容由调用方决定。
 * Phase 1 若改用 react-router，这个 hook 可以直接替换，不影响页面 API。
 */
export function useHashRoute(): HashRoute {
  const [state, setState] = useState(readHash);

  useEffect(() => {
    const onChange = () => setState(readHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const navigate = useCallback((to: string) => {
    const next = to.startsWith('#') ? to.slice(1) : to;
    const current = window.location.hash.replace(/^#/, '');
    if (current === next) return;
    window.location.hash = next;
  }, []);

  return { ...state, navigate };
}