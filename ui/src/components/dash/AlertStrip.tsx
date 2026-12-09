import { useState } from 'react';

export interface DashAction {
  label: string;
  run: () => void;
  /** 主操作（唯一一个），其余渲染成幽灵按钮。 */
  primary?: boolean;
}

export interface DashAlert {
  key: string;
  level: 'error' | 'warn';
  text: string;
  actions?: DashAction[];
}

interface Props {
  alerts: DashAlert[];
  /** 折叠时最多显示几条。 */
  limit?: number;
}

/**
 * 告警条。
 *
 * 排序即优先级：故障 > 控制面失联 > IP 冲突 > 数据滞后 > 提权。
 * 这个顺序不是审美问题 —— 用户从上往下读，读到的第一条应该是最该修的。
 *
 * 每条都必须带动作：一条只能看不能动的告警，等于把问题又推回给用户。
 */
export function AlertStrip({ alerts, limit = 3 }: Props) {
  const [expanded, setExpanded] = useState(false);
  if (alerts.length === 0) return null;

  const shown = expanded ? alerts : alerts.slice(0, limit);
  const rest = alerts.length - shown.length;

  return (
    <div className="alerts">
      {shown.map((a) => (
        <div key={a.key} className={`alert alert-${a.level}`}>
          <span className={`dot dot-${a.level === 'error' ? 'down' : 'degraded'}`} />
          <span className="alert-text" title={a.text}>
            {a.text}
          </span>
          <div className="flex-1" />
          {a.actions?.map((act) => (
            <button
              key={act.label}
              className={act.primary ? 'small' : 'ghost small'}
              onClick={act.run}
            >
              {act.label}
            </button>
          ))}
        </div>
      ))}
      {rest > 0 && (
        <button className="alert alert-more" onClick={() => setExpanded(true)}>
          还有 {rest} 条，展开
        </button>
      )}
      {expanded && alerts.length > limit && (
        <button className="alert alert-more" onClick={() => setExpanded(false)}>
          收起
        </button>
      )}
    </div>
  );
}
