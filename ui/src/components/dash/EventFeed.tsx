import { formatClock } from '../../format';
import type { TimelineEntry } from '../../types';

interface Props {
  entries: TimelineEntry[];
  /** 点击一条事件跳到对应实例详情。实例已删除时不再跳。 */
  onOpen: (id: string) => void;
  /** 展开成完整列表；收起时只留最新一条。 */
  open: boolean;
  onToggle: () => void;
}

/**
 * 事件流。
 *
 * 与日志的分工：日志是内核说的话（几十行、要看细节），事件流是「发生了什么」
 * （一行一句、只看结论）。所以这里不搜索、不分页 —— 要细节就去详情页看日志。
 *
 * 默认**收起成一行**：大部分时间事件流没有新东西，却常驻占掉屏幕底部近 200px。
 * 收起时只显示最新一条 + 总数，点一下才展开成完整列表。
 */
export function EventFeed({ entries, onOpen, open, onToggle }: Props) {
  const latest = entries[0];

  if (!open) {
    return (
      <section className="panel dash-ticker">
        <button type="button" className="ticker-sum" onClick={onToggle} title="展开完整事件列表">
          <span className="ticker-label">事件</span>
          {latest ? (
            <>
              <span className="ev-time mono">{formatClock(latest.at_ms)}</span>
              <span className={`ev-bar ev-bar-${latest.level}`} />
              <span className="ev-name">{latest.instance_name}</span>
              <span className="ev-text">{latest.text}</span>
            </>
          ) : (
            <span className="dim">还没有事件</span>
          )}
        </button>
        <div className="flex-1" />
        <button className="ghost small" onClick={onToggle}>
          全部 {entries.length} 条
        </button>
      </section>
    );
  }

  return (
    <section className="panel dash-events">
      <header className="panel-head">
        <h2>事件</h2>
        {entries.length > 0 && <span className="badge badge-muted">{entries.length}</span>}
        <div className="flex-1" />
        <span className="dim small">启停、故障与恢复，只记要点 · 细节看详情页日志</span>
        <button className="ghost small" onClick={onToggle}>
          收起
        </button>
      </header>

      {entries.length === 0 ? (
        <div className="events-empty">
          还没有事件。新建或启动一个实例后，这里会记录它每一次启停与故障。
        </div>
      ) : (
        <ul className="events">
          {entries.map((e, i) => (
            <li
              key={`${e.at_ms}-${i}-${e.text}`}
              className={`ev ev-${e.level} ${e.instance_id ? 'is-link' : ''}`}
              onClick={() => e.instance_id && onOpen(e.instance_id)}
              title={e.instance_id ? '点击查看该实例详情' : undefined}
            >
              <span className="ev-time mono">{formatClock(e.at_ms)}</span>
              <span className={`ev-bar ev-bar-${e.level}`} />
              <span className="ev-name">{e.instance_name}</span>
              <span className="ev-text">{e.text}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
