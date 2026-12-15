import { useEffect } from 'react';

/**
 * 浏览器级未保存保护（关闭窗口 / 刷新）。
 *
 * 应用内的“关闭弹窗 / 返回列表”仍需要调用方弹 ConfirmDialog；这个 hook
 * 只兜住窗口级操作，两者一起才完整。
 */
export function useUnsavedChangesGuard(dirty: boolean, message = '当前页面有未保存的修改。'): void {
  useEffect(() => {
    if (!dirty) return;

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = message;
    };

    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty, message]);
}