import { lazy, StrictMode, Suspense, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';

import './styles.css';

/** 实验室按需加载：默认界面不为实验组件付出首屏成本。 */
const UiLab = lazy(() =>
  import('./app/UiLab').then((module) => ({ default: module.UiLab })),
);

/** 旧界面保留为回退路径，默认进入 V3 时不再加载它。 */
const LegacyApp = lazy(() => import('./App'));

/** V3「网络现场」是默认界面。 */
const FieldApp = lazy(() =>
  import('./field/FieldApp').then((module) => ({ default: module.FieldApp })),
);

type Route = 'field' | 'lab' | 'legacy';

function readRoute(): Route {
  const hash = window.location.hash;
  if (hash.startsWith('#/lab')) return 'lab';
  if (hash.startsWith('#/legacy')) return 'legacy';
  // 空 hash、#/ 与旧书签 #/v3 都进入 V3；旧界面固定在 #/legacy。
  return 'field';
}

/**
 * hash 路由：
 *   #/          → V3 网络现场（默认）
 *   #/v3/...    → 旧书签别名，同样进入 V3
 *   #/legacy    → 旧界面（完整管理回退）
 *   #/lab/...   → 新 Shell + 原语实验室
 */
function Root() {
  const [route, setRoute] = useState<Route>(readRoute);

  useEffect(() => {
    const sync = () => setRoute(readRoute());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);

  return (
    <Suspense fallback={null}>
      {route === 'lab' ? <UiLab /> : route === 'legacy' ? <LegacyApp /> : <FieldApp />}
    </Suspense>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);