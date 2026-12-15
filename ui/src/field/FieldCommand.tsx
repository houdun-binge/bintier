import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';

import { useFocusTrap } from '../lib/focus';
import { SearchGlyph } from './icons';

export interface FieldCommandItem {
  id: string;
  label: string;
  group: string;
  hint?: string;
  keywords?: string;
  icon?: ReactNode;
  run: () => void;
}

export interface FieldCommandProps {
  open: boolean;
  onClose: () => void;
  items: readonly FieldCommandItem[];
}

interface Entry {
  item: FieldCommandItem;
  index: number;
}

function safeId(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '-');
}

export function FieldCommand({ open, onClose, items }: FieldCommandProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useFocusTrap(panelRef, open, { onEscape: onClose, initialFocusRef: inputRef });

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return items.slice();
    return items.filter((item) =>
      `${item.label} ${item.keywords ?? ''} ${item.group}`.toLowerCase().includes(keyword),
    );
  }, [items, query]);

  useEffect(() => {
    setActive((current) => (filtered.length ? Math.min(current, filtered.length - 1) : 0));
  }, [filtered.length]);

  const groups = useMemo(() => {
    const map = new Map<string, Entry[]>();
    filtered.forEach((item, index) => {
      const list = map.get(item.group) ?? [];
      list.push({ item, index });
      map.set(item.group, list);
    });
    return Array.from(map, ([label, entries]) => ({ label, entries }));
  }, [filtered]);

  useEffect(() => {
    const element = document.querySelector<HTMLElement>('[data-f3-command-active="true"]');
    element?.scrollIntoView({ block: 'nearest' });
  }, [active, filtered]);

  if (!open) return null;

  const run = (item: FieldCommandItem) => {
    item.run();
    onClose();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current) => (filtered.length ? (current + 1) % filtered.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current) =>
        filtered.length ? (current - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const item = filtered[active];
      if (item) run(item);
    }
  };

  const activeItem = filtered[active];

  return (
    <>
      <div
        className="f3-command-scrim is-open"
        aria-hidden="true"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      />
      <div
        ref={panelRef}
        className="f3-command is-open"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
      >
        <div className="f3-command__input">
          <SearchGlyph size={18} />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="搜索设备、网络或操作"
            aria-label="搜索设备、网络或操作"
            role="combobox"
            aria-expanded="true"
            aria-autocomplete="list"
            aria-controls="f3-command-list"
            aria-activedescendant={activeItem ? `f3-cmd-${safeId(activeItem.id)}` : undefined}
          />
          <kbd>Esc</kbd>
        </div>
        <div id="f3-command-list" className="f3-command__list" role="listbox" aria-label="命令">
          {filtered.length === 0 ? (
            <div className="f3-command__empty">没有匹配项</div>
          ) : (
            groups.map((group) => (
              <div key={group.label}>
                <div className="f3-command__group">{group.label}</div>
                {group.entries.map(({ item, index }) => (
                  <button
                    key={item.id}
                    id={`f3-cmd-${safeId(item.id)}`}
                    type="button"
                    role="option"
                    aria-selected={index === active}
                    data-f3-command-active={index === active ? 'true' : undefined}
                    className={`f3-command__item${index === active ? ' is-active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => run(item)}
                  >
                    {item.icon ? <span className="f3-command__icon">{item.icon}</span> : null}
                    <span>{item.label}</span>
                    {item.hint ? <span className="f3-command__meta">{item.hint}</span> : null}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>
        <div className="f3-command__foot">
          <span>↑↓ 选择</span>
          <span>Enter 打开</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </>
  );
}