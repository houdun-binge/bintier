import { formatClock } from '../../format';
import type { TimelineEntry } from '../../types';

interface Props {
  entries: TimelineEntry[];
  /** 点击一条事件跳到对应实例详情。实例已删除时不再跳。 */
  onOpen: (id: string) => void;
}

/**
 * 事件流。
 *
 * 与日志的分工：日志是内核说的话（几十行、要看细节），事件流是「发生了什么」
 * （一行一句、只看结论）。所以这里不折叠、不搜索、不分页 —— 要细节就去详情页看日志。
 *
 * 排在实例网格下方并 `flex: 1`：实例少的时候把页面底部那片空白吃掉，
 * 实例多的时候它自己滚动，不会把网格挤走。
 */
export function EventFeed({ entries, onOpen }: Props) {
  return (
    <section className="panel dash-events">
      <header className="panel-head">
        <h2>事件</h2>
        {entries.length > 0 && <span className="badge badge-muted">{entries.length}</span>}
        <div className="flex-1" />
        <span className="dim small">启停、故障与恢复，只记要点 · 细节看详情页日志</span>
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
