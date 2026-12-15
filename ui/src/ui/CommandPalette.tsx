import { useEffect, useMemo, useState, type KeyboardEvent } from 'react';

import { Dialog } from './Dialog';
import { Icon, type IconName } from './icons';

export interface CommandItem {
  id: string;
  label: string;
  group?: string;
  hint?: string;
  icon?: IconName;
  keywords?: string;
  disabled?: boolean;
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: readonly CommandItem[];
}

interface GroupedItem {
  item: CommandItem;
  index: number;
}

export function CommandPalette({ open, onClose, items }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return items.slice();
    return items.filter((item) =>
      `${item.label} ${item.keywords ?? ''}`.toLowerCase().includes(keyword),
    );
  }, [items, query]);

  const groups = useMemo(() => {
    const map = new Map<string, GroupedItem[]>();
    filtered.forEach((item, index) => {
      const label = item.group ?? '命令';
      const list = map.get(label) ?? [];
      list.push({ item, index });
      map.set(label, list);
    });
    return Array.from(map, ([label, entries]) => ({ label, entries }));
  }, [filtered]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    setActive((current) => (filtered.length ? Math.min(current, filtered.length - 1) : 0));
  }, [filtered.length]);

  useEffect(() => {
    const element = document.querySelector<HTMLElement>('[data-cmd-active="true"]');
    element?.scrollIntoView({ block: 'nearest' });
  }, [active, filtered]);

  const run = (item: CommandItem) => {
    if (item.disabled) return;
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
    <Dialog open={open} onClose={onClose} title="命令面板" bare className="v2-palette">
      <div className="v2-palette__search">
        <Icon name="search" size={18} />
        <input
          data-autofocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder="搜索网络、实例、服务或执行命令"
          aria-label="命令搜索"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-controls="v2-command-list"
          aria-activedescendant={activeItem ? `v2-cmd-${activeItem.id}` : undefined}
        />
      </div>

      <div id="v2-command-list" className="v2-palette__list" role="listbox" aria-label="命令">
        {filtered.length === 0 ? (
          <div className="v2-palette__empty">没有匹配的命令</div>
        ) : (
          groups.map((group) => (
            <div key={group.label}>
              <div className="v2-palette__group">{group.label}</div>
              {group.entries.map(({ item, index }) => (
                <div
                  key={item.id}
                  id={`v2-cmd-${item.id}`}
                  role="option"
                  aria-selected={index === active}
                  aria-disabled={item.disabled || undefined}
                  data-active={index === active ? 'true' : undefined}
                  data-cmd-active={index === active ? 'true' : undefined}
                  className="v2-palette__item"
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => run(item)}
                >
                  {item.icon ? <Icon name={item.icon} size={16} /> : null}
                  <span className="v2-palette__item-main">{item.label}</span>
                  {item.hint ? <span className="v2-palette__hint">{item.hint}</span> : null}
                </div>
              ))}
            </div>
          ))
        )}
      </div>
    </Dialog>
  );
}