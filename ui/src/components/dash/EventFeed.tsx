import { useState } from 'react';

import { api, errorText } from '../../api';
import { formatClock } from '../../format';
import type { TimelineEntry } from '../../types';

interface Props {
  entries: TimelineEntry[];
  /** 指向已删除实例的事件条数。>0 时才显示清理入口。 */
  orphans: number;
  /** 点击一条事件跳到对应实例详情。实例已删除时不再跳。 */
  onOpen: (id: string) => void;
  /** 清理成功后让总览重新拉一次，把数字刷掉。 */
  onPurged: () => void;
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
export function EventFeed({ entries, orphans, onOpen, onPurged, open, onToggle }: Props) {
  const latest = entries[0];
  const [purging, setPurging] = useState(false);
  const [purgeError, setPurgeError] = useState<string | null>(null);
  // 收起时故障不能只靠「最新一条恰好是故障」被看见：最新一条可能是恢复事件，
  // 但今天早些时候的故障仍在列表里。右侧常驻计数，有故障就藏不住。
  const faultCount = entries.filter((e) => e.level === 'error').length;

  /**
   * 只清「主语已经不在了」的事件，不提供一键清空。
   *
   * 卡片上的「x 分钟前停止」只有事件流这一个可信来源，全部清空等于把还活着的
   * 实例的时间线一起抹掉。这个按钮只会删掉描述已删除实例的条目。
   */
  async function purge() {
    setPurging(true);
    setPurgeError(null);
    try {
      await api.purgeEvents();
      onPurged();
    } catch (e) {
      setPurgeError(errorText(e));
    } finally {
      setPurging(false);
    }
  }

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
        {faultCount > 0 && (
          <span className="ticker-fault" title={`${faultCount} 条故障事件，点击展开查看`}>
            ⚠ {faultCount} 故障
          </span>
        )}
        {orphans > 0 && <span className="dim small">含 {orphans} 条失效</span>}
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
        {purgeError && <span className="warn-text small">{purgeError}</span>}
        {orphans > 0 && (
          <button
            className="ghost small"
            disabled={purging}
            onClick={() => void purge()}
            title="只删指向已删除实例的事件；活实例的历史保留"
          >
            {purging ? '清理中…' : `清理 ${orphans} 条失效`}
          </button>
        )}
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
