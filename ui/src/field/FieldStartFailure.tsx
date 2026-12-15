import { useId, useRef } from 'react';

import { useFocusTrap } from '../lib/focus';
import { FAULT_LABELS, type FaultCodeName } from '../types';
import { CloseGlyph } from './icons';
import type { InstanceWorkspaceTab } from './workspace/InstanceWorkspace';

export interface StartFailureInfo {
  instanceId: string;
  name: string;
  message: string;
  code: string | null;
  fault?: FaultCodeName;
}

export interface FieldStartFailureProps {
  failure: StartFailureInfo | null;
  busy: boolean;
  onClose: () => void;
  onRetry: () => void;
  onOpenDetail: (tab: InstanceWorkspaceTab) => void;
  onOpenKernelCenter: () => void;
  onRestartElevated: () => void;
}

const KERNEL_FAULTS: FaultCodeName[] = [
  'kernel_missing',
  'kernel_not_executable',
  'kernel_probe_failed',
  'kernel_checksum_mismatch',
  'kernel_unsupported',
  'kernel_download_failed',
];

const CONFIG_FAULTS: FaultCodeName[] = [
  'port_conflict',
  'config_invalid',
  'secret_unavailable',
  'subnet_conflict',
  'tun_name_in_use',
];

const FAULT_CODES = new Set(Object.keys(FAULT_LABELS));

function faultFromCode(code: string | null): FaultCodeName | undefined {
  return code && FAULT_CODES.has(code) ? (code as FaultCodeName) : undefined;
}

export function FieldStartFailure({
  failure,
  busy,
  onClose,
  onRetry,
  onOpenDetail,
  onOpenKernelCenter,
  onRestartElevated,
}: FieldStartFailureProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const retryRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  useFocusTrap(panelRef, failure !== null, {
    onEscape: busy ? undefined : onClose,
    initialFocusRef: retryRef,
  });

  if (!failure) return null;

  const fault = failure.fault ?? faultFromCode(failure.code);
  const kernelIssue = fault ? KERNEL_FAULTS.includes(fault) : false;
  const permissionIssue = fault === 'permission_required';
  const configIssue = fault ? CONFIG_FAULTS.includes(fault) : false;

  const hint = kernelIssue
    ? '内核缺失或不可执行。去内核中心安装或切换默认内核，再回来重试。'
    : permissionIssue
      ? 'TUN 组网需要管理员权限。可以以管理员重启，或把实例改成无 TUN 代理后再试。'
      : configIssue
        ? '端口、网段或密钥配置有问题。打开配置修正后，再回来重试。'
        : '查看实例日志确认原因；修复后可以直接重试，实例不需要重建。';

  return (
    <>
      <div
        className="f3-modal-scrim is-open"
        aria-hidden="true"
        onMouseDown={(event) => {
          if (!busy && event.target === event.currentTarget) onClose();
        }}
      />
      <div
        ref={panelRef}
        className="f3-modal f3-start-failure is-open"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="f3-modal__head">
          <div>
            <div className="f3-workspace__eyebrow">
              <span className="f3-start-failure__mark" />
              启动失败{fault ? ` · ${FAULT_LABELS[fault]}` : ''}
            </div>
            <h2 className="f3-modal__title" id={titleId}>
              「{failure.name}」没有启动
            </h2>
            <p className="f3-modal__sub">实例已保留；修复后可以直接重试。</p>
          </div>
          <button
            type="button"
            className="f3-icon-close"
            aria-label="关闭启动失败提示"
            onClick={onClose}
            disabled={busy}
          >
            <CloseGlyph />
          </button>
        </header>

        <div className="f3-start-failure__body">
          <div className="f3-start-failure__error">
            <b>启动没有完成</b>
            <p>{failure.message}</p>
          </div>
          <p className="f3-start-failure__hint">{hint}</p>

          <div className="f3-start-failure__actions">
            {kernelIssue ? (
              <button type="button" className="f3-secondary" onClick={onOpenKernelCenter}>
                打开内核中心
              </button>
            ) : null}
            {permissionIssue ? (
              <button type="button" className="f3-secondary" onClick={onRestartElevated}>
                以管理员重启
              </button>
            ) : null}
            {configIssue ? (
              <button
                type="button"
                className="f3-secondary"
                onClick={() => onOpenDetail('config')}
              >
                编辑配置
              </button>
            ) : null}
            <button
              type="button"
              className="f3-ghost"
              onClick={() => onOpenDetail('logs')}
            >
              查看日志
            </button>
            {kernelIssue || permissionIssue ? (
              <button
                type="button"
                className="f3-ghost"
                onClick={() => onOpenDetail('traffic')}
              >
                更多详情
              </button>
            ) : null}
          </div>
        </div>

        <footer className="f3-modal__foot">
          <button type="button" className="f3-ghost" onClick={onClose} disabled={busy}>
            稍后处理
          </button>
          <button
            ref={retryRef}
            type="button"
            className="f3-primary"
            onClick={onRetry}
            disabled={busy}
          >
            {busy ? '重试中…' : '重试启动'}
          </button>
        </footer>
      </div>
    </>
  );
}