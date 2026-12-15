import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { Button, IconButton } from './Button';
import { Icon, type IconName } from './icons';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** 0 表示不自动消失；错误默认 0，其余默认 4000ms。 */
  duration?: number;
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends ToastOptions {
  id: number;
}

export interface ToastApi {
  push: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const TONE_ICON: Record<ToastTone, IconName> = {
  info: 'bell',
  success: 'check',
  warning: 'alert',
  error: 'alert',
};

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast 必须在 ToastProvider 内使用');
  return context;
}

export interface ToastProviderProps {
  children: ReactNode;
}

export function ToastProvider({ children }: ToastProviderProps) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(0);

  const dismiss = useCallback((id: number) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const push = useCallback((options: ToastOptions) => {
    const id = ++nextId.current;
    setItems((current) => [...current, { ...options, id }]);
    const duration = options.duration ?? (options.tone === 'error' ? 0 : 4000);
    if (duration > 0) {
      window.setTimeout(() => {
        setItems((current) => current.filter((item) => item.id !== id));
      }, duration);
    }
    return id;
  }, []);

  const api = useMemo(() => ({ push, dismiss }), [push, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="v2-toasts" aria-live="polite" aria-atomic="false" aria-relevant="additions">
        {items.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={() => dismiss(item.id)} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function ToastCard({ item, onDismiss }: { item: ToastItem; onDismiss: () => void }) {
  const tone = item.tone ?? 'info';
  return (
    <div
      className={`v2-toast v2-toast--${tone}`}
      role={tone === 'error' ? 'alert' : 'status'}
      aria-atomic="true"
    >
      <Icon name={TONE_ICON[tone]} size={18} />
      <div className="v2-toast__body">
        <span className="v2-toast__title">{item.title}</span>
        {item.description ? <span className="v2-toast__desc">{item.description}</span> : null}
        {item.action ? (
          <span className="v2-toast__actions">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                item.action?.onClick();
                onDismiss();
              }}
            >
              {item.action.label}
            </Button>
          </span>
        ) : null}
      </div>
      <IconButton size="sm" variant="ghost" label="关闭通知" icon="x" onClick={onDismiss} />
    </div>
  );
}