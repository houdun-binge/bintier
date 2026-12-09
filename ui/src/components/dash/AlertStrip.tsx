export interface DashAlert {
  key: string;
  level: 'error' | 'warn';
  text: string;
  action?: { label: string; run: () => void };
}

interface Props {
  alerts: DashAlert[];
  /** 最多显示几条，其余折叠成「还有 N 条」。 */
  limit?: number;
}

/**
 * 告警条。
 *
 * 排序即优先级：故障 > 控制面失联 > IP 冲突 > 提权 > 数据滞后。
 * 这个顺序不是审美问题 —— 用户从上往下读，读到的第一条应该是最该修的。
 */
export function AlertStrip({ alerts, limit = 3 }: Props) {
  if (alerts.length === 0) return null;
  const shown = alerts.slice(0, limit);
  const rest = alerts.length - shown.length;

  return (
    <div className="alerts">
      {shown.map((a) => (
        <div key={a.key} className={`alert alert-${a.level}`}>
          <span className={`dot dot-${a.level === 'error' ? 'down' : 'degraded'}`} />
          <span className="alert-text">{a.text}</span>
          <div className="flex-1" />
          {a.action && (
            <button className="ghost small" onClick={a.action.run}>
              {a.action.label}
            </button>
          )}
        </div>
      ))}
      {rest > 0 && <div className="alert alert-more">还有 {rest} 条告警，逐个进详情处理</div>}
    </div>
  );
}
