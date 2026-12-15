import { useCallback, useEffect, useState } from 'react';

import { api, errorText } from '../../api';
import type { DashboardInstance, LogTail } from '../../types';
import type { WorkspaceNotify } from './shared';

export interface FieldLogsTabProps {
  primary: DashboardInstance | null;
  notify: WorkspaceNotify;
}

export function FieldLogsTab({ primary, notify }: FieldLogsTabProps) {
  const primaryId = primary?.id ?? null;
  const [log, setLog] = useState<LogTail | null>(null);
  const [loading, setLoading] = useState(Boolean(primaryId));
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!primaryId) {
      setLog(null);
      return;
    }
    setLoading(true);
    try {
      setLog(await api.log(primaryId, 300));
      setError(null);
    } catch (nextError) {
      const text = errorText(nextError);
      setError(text);
      notify(text, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify, primaryId]);

  useEffect(() => {
    void load();
  }, [load]);

  const openDir = async () => {
    try {
      await api.openLogsDir();
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    }
  };

  return (
    <div>
      <div className="f3-ws-toolbar">
        <div>
          <h3 className="f3-ws-section__title">日志</h3>
          <div className="f3-ws-section__hint">
            {primary ? `${primary.name} · 最近 300 行` : '当前网络还没有主实例'}
          </div>
        </div>
        <div className="f3-ws-toolbar__group">
          <button type="button" className="f3-ws-btn" onClick={() => void openDir()}>
            打开日志目录
          </button>
          <button
            type="button"
            className="f3-ws-btn"
            onClick={() => void load()}
            disabled={loading || !primary}
          >
            {loading ? '读取中…' : '刷新'}
          </button>
        </div>
      </div>

      <div className="f3-ws-note">
        只读取本机实例的日志尾部，不上传。需要完整日志时打开日志目录。
      </div>

      {error ? <div className="f3-ws-note f3-ws-note--danger">{error}</div> : null}

      {!primary ? (
        <div className="f3-ws-empty">先启动一个实例，才能看到日志。</div>
      ) : loading && !log ? (
        <div className="f3-ws-empty">正在读取日志…</div>
      ) : !log || log.lines.length === 0 ? (
        <div className="f3-ws-empty">日志还是空的。</div>
      ) : (
        <>
          <div className="f3-ws-section__hint f3-mono" style={{ marginBottom: 8 }}>
            {log.path}
            {log.truncated ? ' · 已截断' : ''}
          </div>
          <pre className="f3-ws-pre f3-ws-log">{log.lines.join('\n')}</pre>
        </>
      )}
    </div>
  );
}