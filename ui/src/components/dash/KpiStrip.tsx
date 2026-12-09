import type { ReactNode } from 'react';

/**
 * 状态带的一格。
 *
 * 故意只留三层：标签 / 数字 / 一句补充。原来的 KPI 卡还有迷你图形（环、堆叠条、
 * 刻度），在 0 值状态下它们全是灰色装饰——占地方，不传达信息。
 */
export interface KpiCell {
  key: string;
  label: string;
  value: ReactNode;
  /** 数字后面跟的小字，例如 `/ 3`、`· 2 未知`。 */
  suffix?: ReactNode;
  /** 数字下面那行补充说明。 */
  foot?: ReactNode;
  tone?: 'default' | 'ok' | 'accent' | 'p2p' | 'relay';
  hint?: string;
  onClick?: () => void;
  active?: boolean;
}

interface Props {
  cells: KpiCell[];
  /** 右侧的迷你曲线。没有流量时传一句话，别留一块空白。 */
  spark?: ReactNode;
}

const TONE_VAR: Record<string, string> = {
  ok: 'var(--p2p)',
  p2p: 'var(--p2p)',
  accent: 'var(--accent)',
  relay: 'var(--relay)',
};

/**
 * 一屏只有一条的状态带。
 *
 * 替代原先横排的 5 张 KPI 卡：横向占位一样，纵向从 86px 压到 60px，
 * 而且不再需要为每张卡画边框、描边、悬浮阴影——一屏里少 5 个「盒子」。
 */
export function KpiStrip({ cells, spark }: Props) {
  return (
    <section className="kpi-strip">
      {cells.map((c) => {
        const body = (
          <>
            <span className="kpi-cell-label">{c.label}</span>
            <span
              className="kpi-cell-value"
              style={{ color: c.tone && c.tone !== 'default' ? TONE_VAR[c.tone] : undefined }}
              title={typeof c.value === 'string' ? c.value : undefined}
            >
              {c.value}
              {c.suffix ? <em>{c.suffix}</em> : null}
            </span>
            {c.foot ? <span className="kpi-cell-foot">{c.foot}</span> : null}
          </>
        );
        return c.onClick ? (
          <button
            type="button"
            key={c.key}
            className={`kpi-cell is-btn${c.active ? ' is-on' : ''}`}
            title={c.hint}
            onClick={c.onClick}
          >
            {body}
          </button>
        ) : (
          <div key={c.key} className="kpi-cell" title={c.hint}>
            {body}
          </div>
        );
      })}
      {spark ? <div className="kpi-spark">{spark}</div> : null}
    </section>
  );
}
