import { useCallback, useEffect, useRef, useState } from 'react';

import { api, errorCode, errorText, getBridge } from '../api';
import { copyText } from '../lib/clipboard';
import { useHotkeys } from '../lib/hotkeys';
import { useTheme } from '../theme';
import type { InstanceView } from '../types';
import { FieldCanvas } from './FieldCanvas';
import { FieldChrome } from './FieldChrome';
import { FieldCloseAsk } from './FieldCloseAsk';
import { FieldCommand, type FieldCommandItem } from './FieldCommand';
import { FieldInspector } from './FieldInspector';
import { FieldInvite } from './FieldInvite';
import { FieldKernelCenter } from './FieldKernelCenter';
import { FieldList } from './FieldList';
import { FieldStartFailure, type StartFailureInfo } from './FieldStartFailure';
import { FieldNetworkSetup, type NetworkSetupMode } from './FieldNetworkSetup';
import { FieldSettings } from './FieldSettings';
import {
  FieldInstanceWorkspace,
  type InstanceWorkspaceTab,
} from './workspace/InstanceWorkspace';
import { FieldWorkspace } from './workspace/FieldWorkspace';
import { useFieldData } from './useFieldData';
import {
  DeviceGlyph,
  FieldMark,
  ListGlyph,
  MoonGlyph,
  PlusGlyph,
  PowerGlyph,
  RefreshGlyph,
  ShareGlyph,
  SlidersGlyph,
  SunGlyph,
} from './icons';

import '@fontsource-variable/manrope';
import '../styles/field.css';
import '../styles/field-panels.css';

type ToastTone = 'info' | 'success' | 'warning' | 'error';

interface ToastState {
  id: number;
  message: string;
  tone: ToastTone;
}

function useCompactField(): boolean {
  const [compact, setCompact] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(max-width: 1179px)').matches,
  );
  useEffect(() => {
    const query = window.matchMedia('(max-width: 1179px)');
    const onChange = () => setCompact(query.matches);
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);
  return compact;
}

export function FieldApp() {
  const data = useFieldData();
  const theme = useTheme();
  const compact = useCompactField();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [kernelOpen, setKernelOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [instanceWorkspaceId, setInstanceWorkspaceId] = useState<string | null>(null);
  const [instanceWorkspaceTab, setInstanceWorkspaceTab] =
    useState<InstanceWorkspaceTab>('traffic');
  const [startFailure, setStartFailure] = useState<StartFailureInfo | null>(null);
  const [failureBusy, setFailureBusy] = useState(false);
  const [closeAsk, setCloseAsk] = useState(false);
  const [closeAskBusy, setCloseAskBusy] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteInstanceId, setInviteInstanceId] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [setupMode, setSetupMode] = useState<NetworkSetupMode | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastId = useRef(0);
  const toastTimer = useRef<number | undefined>(undefined);
  const lastError = useRef<string | null>(null);
  const listButtonRef = useRef<HTMLButtonElement>(null);

  const selectedDevice = data.devices.find((device) => device.id === selectedId) ?? null;
  const workspaceInstance =
    data.allInstances.find((instance) => instance.id === instanceWorkspaceId) ?? null;

  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = ++toastId.current;
    setToast({ id, message, tone });
    if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2_800);
  }, []);

  /** 启动失败后重新读一次实例状态，拿到后端写入的故障码，供操作建议使用。 */
  const faultForInstance = async (id: string): Promise<StartFailureInfo['fault']> => {
    try {
      const list = await api.listInstances();
      return list.find((instance) => instance.id === id)?.status.fault;
    } catch {
      return undefined;
    }
  };

  /** 列表自己关闭时，把焦点还给 dock 上的“列表”按钮。 */
  const closeList = useCallback(() => {
    setListOpen(false);
    window.setTimeout(() => listButtonRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current !== undefined) window.clearTimeout(toastTimer.current);
    };
  }, []);

  // 点窗口 X 后桌面壳会拦下关闭并通过事件 / eval 询问；V3 必须接住，否则窗口关不掉。
  useEffect(() => {
    let alive = true;
    let un: (() => void) | undefined;
    const fire = () => {
      setCommandOpen(false);
      setCloseAskBusy(false);
      setCloseAsk(true);
    };
    (window as unknown as Record<string, unknown>).__bintierOnCloseAsk = fire;
    void (async () => {
      try {
        const bridge = await getBridge();
        if (!alive) return;
        un = await bridge.onCloseAsk(fire);
      } catch {
        /* listen 失败时仍有 eval 兜底 */
      }
    })();
    return () => {
      alive = false;
      un?.();
      delete (window as unknown as Record<string, unknown>).__bintierOnCloseAsk;
    };
  }, []);

  useEffect(() => {
    if (selectedId && !selectedDevice) setSelectedId(null);
  }, [selectedDevice, selectedId]);

  useEffect(() => {
    if (instanceWorkspaceId && !data.loading && !workspaceInstance) {
      setInstanceWorkspaceId(null);
    }
  }, [data.loading, instanceWorkspaceId, workspaceInstance]);

  useEffect(() => {
    if (!data.error) {
      lastError.current = null;
      return;
    }
    const text = errorText(data.error);
    if (text !== lastError.current) {
      lastError.current = text;
      notify(text, 'error');
    }
  }, [data.error, notify]);

  useEffect(() => {
    // 只关闭最上层的列表；Inspector / 设置 / 邀请 / 命令自己处理 Esc。
    if (!listOpen || selectedId || settingsOpen || inviteOpen || commandOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeList();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeList, commandOpen, inviteOpen, listOpen, selectedId, settingsOpen]);

  useHotkeys([
    {
      key: 'k',
      mod: true,
      allowInInput: true,
      handler: (event) => {
        event.preventDefault();
        setCommandOpen(true);
      },
    },
  ]);

  const openCommand = () => {
    setCommandOpen(true);
  };

  const openSetup = (mode: NetworkSetupMode) => {
    setSelectedId(null);
    setListOpen(false);
    setSettingsOpen(false);
    setKernelOpen(false);
    setWorkspaceOpen(false);
    setInstanceWorkspaceId(null);
    setInviteOpen(false);
    setSetupMode(mode);
  };

  const openInviteFor = (instanceId: string | null) => {
    const target = instanceId ?? data.primary?.id ?? null;
    if (!target) {
      notify('当前网络没有可分享的实例。先创建或启动一个实例。', 'warning');
      return;
    }
    setInviteInstanceId(target);
    setSelectedId(null);
    setKernelOpen(false);
    setInviteOpen(true);
  };

  const openInvite = () => openInviteFor(data.primary?.id ?? null);

  const openSettings = () => {
    setSelectedId(null);
    setListOpen(false);
    setKernelOpen(false);
    setWorkspaceOpen(false);
    setInstanceWorkspaceId(null);
    setSettingsOpen(true);
  };

  /** 从设置打开时保留设置作为背景栈，关闭内核中心后回到设置。 */
  const openKernelCenter = () => {
    setSelectedId(null);
    setListOpen(false);
    setWorkspaceOpen(false);
    setInstanceWorkspaceId(null);
    setInviteOpen(false);
    setSetupMode(null);
    setKernelOpen(true);
  };

  const openWorkspace = () => {
    if (!data.network) {
      notify('还没有网络。先创建或加入一张网络。', 'warning');
      return;
    }
    setSelectedId(null);
    setListOpen(false);
    setSettingsOpen(false);
    setKernelOpen(false);
    setInstanceWorkspaceId(null);
    setInviteOpen(false);
    setWorkspaceOpen(true);
  };

  const openInstanceWorkspace = (
    instanceId: string,
    tab: InstanceWorkspaceTab = 'traffic',
  ) => {
    // 保留 Inspector / 列表 / 网络工作台作为背景栈：关闭后回到原来的上下文。
    setSettingsOpen(false);
    setKernelOpen(false);
    setInviteOpen(false);
    setInstanceWorkspaceTab(tab);
    setInstanceWorkspaceId(instanceId);
  };

  const toggleList = () => {
    if (listOpen) {
      closeList();
      return;
    }
    setSelectedId(null);
    setListOpen(true);
  };

  const onLegacy = () => {
    window.location.hash = '#/legacy';
  };

  const selectNetwork = (key: string) => {
    setSelectedId(null);
    data.setCurrentKey(key);
  };

  const handleToggleConnection = async () => {
    const wasConnected = data.hub.connected;
    try {
      await data.toggleConnection();
      notify(wasConnected ? '已断开连接' : '已连接网络', wasConnected ? 'info' : 'success');
    } catch (nextError) {
      const message = errorText(nextError);
      if (!wasConnected && data.primary) {
        setStartFailure({
          instanceId: data.primary.id,
          name: data.primary.name,
          message,
          code: errorCode(nextError),
          fault: (await faultForInstance(data.primary.id)) ?? data.primary.fault,
        });
      } else {
        notify(message, 'error');
      }
    }
  };

  const handleHubPrimary = () => {
    if (!data.primary) {
      onLegacy();
      return;
    }
    if (data.hub.connected) openInvite();
    else void handleToggleConnection();
  };

  const runInstance = async (id: string, start: boolean) => {
    try {
      if (start) await data.startInstance(id);
      else await data.stopInstance(id);
      if (start) setStartFailure((current) => (current?.instanceId === id ? null : current));
      notify(start ? '已启动本机实例' : '已停止本机实例', start ? 'success' : 'info');
    } catch (nextError) {
      const message = errorText(nextError);
      if (start) {
        const instance = data.allInstances.find((item) => item.id === id);
        setStartFailure({
          instanceId: id,
          name: instance?.name ?? '实例',
          message,
          code: errorCode(nextError),
          fault: (await faultForInstance(id)) ?? instance?.fault,
        });
      } else {
        notify(message, 'error');
      }
    }
  };

  const handleCopy = async (value: string, label: string) => {
    const ok = await copyText(value);
    notify(ok ? `${label}已复制` : '复制失败，请手动选择', ok ? 'success' : 'error');
  };

  const handleInstanceChanged = () => {
    data.refreshAll();
    void data.loadNetworks();
  };

  const handleDeleteInstance = async (instanceId: string) => {
    await api.remove(instanceId);
    setInstanceWorkspaceId(null);
    setSelectedId(null);
    if (startFailure?.instanceId === instanceId) setStartFailure(null);
    data.refreshAll();
    await data.loadNetworks();
    notify('已删除实例', 'success');
  };

  const handleNetworkCreated = async (
    view: InstanceView,
    startError: string | null,
    startCode: string | null,
  ) => {
    await data.loadNetworks();
    data.setCurrentKey(view.network_name || view.name);
    data.refreshAll();
    if (startError) {
      setStartFailure({
        instanceId: view.id,
        name: view.name,
        message: startError,
        code: startCode,
        fault: (await faultForInstance(view.id)) ?? view.status.fault,
      });
    } else {
      notify(`已创建「${view.name}」`, 'success');
    }
  };

  const retryStartFailure = async () => {
    if (!startFailure || failureBusy) return;
    setFailureBusy(true);
    try {
      await api.start(startFailure.instanceId);
      await data.loadNetworks();
      data.refreshAll();
      notify(`已启动「${startFailure.name}」`, 'success');
      setStartFailure(null);
    } catch (nextError) {
      const message = errorText(nextError);
      const instance = data.allInstances.find((item) => item.id === startFailure.instanceId);
      const fault = (await faultForInstance(startFailure.instanceId)) ?? instance?.fault;
      setStartFailure((current) =>
        current
          ? {
              ...current,
              message,
              code: errorCode(nextError),
              fault: fault ?? current.fault,
            }
          : current,
      );
    } finally {
      setFailureBusy(false);
    }
  };

  const openFailureDetail = (tab: InstanceWorkspaceTab) => {
    if (!startFailure) return;
    const instanceId = startFailure.instanceId;
    setStartFailure(null);
    openInstanceWorkspace(instanceId, tab);
  };

  const openFailureKernels = () => {
    setStartFailure(null);
    openKernelCenter();
  };

  const handleRestartElevated = async () => {
    try {
      await api.restartElevated();
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    }
  };

  const minimizeToTray = async () => {
    setCloseAsk(false);
    try {
      await api.hideMainWindow();
    } catch (nextError) {
      notify(errorText(nextError), 'error');
    }
  };

  const quitAndStopAll = async () => {
    if (closeAskBusy) return;
    setCloseAskBusy(true);
    try {
      await api.quitAndStopAll();
      // 正常路径进程会随之退出；若仍在运行，恢复按钮让用户可重试或取消。
      setCloseAskBusy(false);
    } catch (nextError) {
      setCloseAskBusy(false);
      notify(errorText(nextError), 'error');
    }
  };

  const requestQuit = () => {
    setCloseAskBusy(false);
    setCloseAsk(true);
  };

  const engine = data.detail?.node?.version
    ? `EasyTier ${data.detail.node.version.split('-')[0]}`
    : 'EasyTier';
  const hiddenCount = Math.max(0, data.devices.length - (compact ? 5 : 7));

  const commandItems: FieldCommandItem[] = [
    ...data.devices.map((device) => ({
      id: `device:${device.id}`,
      label: device.name,
      group: '设备',
      hint: `${device.statusLabel} · ${device.path}`,
      keywords: `${device.ip ?? ''} ${device.name} ${device.path} ${device.statusLabel}`,
      icon: <DeviceGlyph type={device.type} />,
      run: () => setSelectedId(device.id),
    })),
    {
      id: 'action-create-network',
      label: '新建网络',
      group: '网络',
      hint: '创建一张新网',
      keywords: '创建 新网 网络',
      icon: <PlusGlyph />,
      run: () => openSetup('create'),
    },
    {
      id: 'action-join-network',
      label: '加入网络',
      group: '网络',
      hint: '粘贴 bin:// 邀请链接',
      keywords: '加入 邀请 bin 链接',
      icon: <ShareGlyph />,
      run: () => openSetup('join'),
    },
    {
      id: 'action-share',
      label: '分享 / 邀请设备',
      group: '操作',
      hint: '邀请链接',
      icon: <ShareGlyph />,
      run: openInvite,
    },
    {
      id: 'action-list',
      label: '设备列表',
      group: '操作',
      hint: '查看全部',
      icon: <ListGlyph />,
      run: () => setListOpen(true),
    },
    {
      id: 'action-workspace',
      label: '网络工作台',
      group: '操作',
      hint: '成员 · 服务 · 安全 · 路由 · 日志',
      keywords: '成员 服务 安全 路由 日志 管理',
      icon: <SlidersGlyph />,
      run: openWorkspace,
    },
    {
      id: 'action-instance-workspace',
      label: '实例工作台',
      group: '操作',
      hint: data.primary ? `${data.primary.name} · 流量 / 路由 / 日志 / 配置` : '先启动一个实例',
      keywords: '实例 流量 路由 日志 配置',
      icon: <PowerGlyph />,
      run: () => {
        if (!data.primary) {
          notify('当前网络没有主实例，先启动一个实例。', 'warning');
          return;
        }
        openInstanceWorkspace(data.primary.id);
      },
    },
    {
      id: 'action-kernels',
      label: '内核中心',
      group: '操作',
      hint: '版本 · 下载 · 默认',
      keywords: '内核 版本 下载 导入 默认 卸载',
      icon: <SlidersGlyph />,
      run: openKernelCenter,
    },
    {
      id: 'action-settings',
      label: '网络设置',
      group: '操作',
      hint: '本机设置',
      icon: <SlidersGlyph />,
      run: openSettings,
    },
    {
      id: 'action-refresh',
      label: '刷新数据',
      group: '操作',
      hint: '立即拉取',
      icon: <RefreshGlyph />,
      run: () => {
        data.refreshAll();
        notify('正在刷新网络现场', 'info');
      },
    },
    {
      id: 'action-theme',
      label: theme.resolved === 'dark' ? '切换到日间主题' : '切换到深夜主题',
      group: '操作',
      hint: '外观',
      icon: theme.resolved === 'dark' ? <SunGlyph /> : <MoonGlyph />,
      run: () => theme.setPref(theme.resolved === 'dark' ? 'light' : 'dark'),
    },
    {
      id: 'action-legacy',
      label: '返回旧界面',
      group: '操作',
      hint: '完整管理',
      icon: <FieldMark />,
      run: onLegacy,
    },
    {
      id: 'action-quit',
      label: '退出 BinTier',
      group: '操作',
      hint: '停止实例并退出',
      keywords: '退出 关闭 quit exit',
      icon: <PowerGlyph />,
      run: requestQuit,
    },
  ];

  return (
    <div className={`ui-v3${listOpen ? ' f3-list-open' : ''}`}>
      <FieldCanvas
        devices={data.devices}
        hub={data.hub}
        selectedId={selectedId}
        loading={data.loading}
        hasNetwork={Boolean(data.network)}
        hasPrimary={Boolean(data.primary)}
        busy={data.busy}
        onSelect={(device) => setSelectedId(device.id)}
        onHubPrimary={handleHubPrimary}
        onToggleConnection={() => void handleToggleConnection()}
        onManage={openWorkspace}
        onCreateNetwork={() => openSetup('create')}
        onJoinNetwork={() => openSetup('join')}
        onRefresh={data.refreshAll}
      />

      <FieldChrome
        network={data.network}
        networks={data.networks}
        currentKey={data.currentKey}
        recentEvents={data.recentEvents}
        hub={data.hub}
        demo={data.demo}
        engine={engine}
        deviceCount={data.devices.length}
        hiddenCount={hiddenCount}
        listOpen={listOpen}
        listButtonRef={listButtonRef}
        themeResolved={theme.resolved}
        onSelectNetwork={selectNetwork}
        onOpenCommand={openCommand}
        onOpenList={toggleList}
        onOpenSettings={openSettings}
        onManage={openWorkspace}
        onCreateNetwork={() => openSetup('create')}
        onJoinNetwork={() => openSetup('join')}
        onShare={openInvite}
        onToggleTheme={() => theme.setPref(theme.resolved === 'dark' ? 'light' : 'dark')}
      />

      <FieldList
        open={listOpen}
        devices={data.devices}
        networkName={data.network?.name ?? '当前网络'}
        onClose={closeList}
        onSelect={(device) => setSelectedId(device.id)}
      />

      <FieldInspector
        device={selectedDevice}
        networkName={data.network?.name ?? '当前网络'}
        detail={data.detail}
        busy={data.busy || data.busyInstanceId !== null}
        onClose={() => setSelectedId(null)}
        onCopy={(value, label) => void handleCopy(value, label)}
        onStart={(id) => void runInstance(id, true)}
        onStop={(id) => void runInstance(id, false)}
        onOpenDetail={openInstanceWorkspace}
      />

      <FieldSettings
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        network={data.network}
        instances={data.currentInstances}
        primary={data.primary}
        theme={theme}
        onOpenWorkspace={openWorkspace}
        onOpenKernelCenter={openKernelCenter}
        onQuit={requestQuit}
        onLegacy={onLegacy}
        onNotify={notify}
      />

      <FieldKernelCenter
        open={kernelOpen}
        onClose={() => setKernelOpen(false)}
        notify={notify}
      />

      <FieldWorkspace
        open={workspaceOpen}
        onClose={() => setWorkspaceOpen(false)}
        network={data.network}
        hub={data.hub}
        instances={data.currentInstances}
        allInstances={data.allInstances}
        primary={data.primary}
        busyInstanceId={data.busyInstanceId}
        onStartInstance={(id) => void runInstance(id, true)}
        onStopInstance={(id) => void runInstance(id, false)}
        onOpenInstance={openInstanceWorkspace}
        onShare={openInvite}
        onNetworkSaved={() => void data.loadNetworks()}
        onLegacy={onLegacy}
        notify={notify}
      />

      <FieldInstanceWorkspace
        open={Boolean(instanceWorkspaceId)}
        initialTab={instanceWorkspaceTab}
        onClose={() => setInstanceWorkspaceId(null)}
        instance={workspaceInstance}
        networkName={data.network?.name ?? '当前网络'}
        busyInstanceId={data.busyInstanceId}
        onStartInstance={(id) => void runInstance(id, true)}
        onStopInstance={(id) => void runInstance(id, false)}
        onShare={openInviteFor}
        onInstanceChanged={handleInstanceChanged}
        onDeleteInstance={handleDeleteInstance}
        onLegacy={onLegacy}
        notify={notify}
      />

      <FieldInvite
        open={inviteOpen}
        onClose={() => setInviteOpen(false)}
        instanceId={inviteInstanceId ?? data.primary?.id ?? null}
        networkName={data.network?.name ?? '当前网络'}
        onNotify={notify}
      />

      <FieldNetworkSetup
        open={setupMode !== null}
        initialMode={setupMode ?? 'create'}
        networks={data.networks}
        onClose={() => setSetupMode(null)}
        onCreated={(view, startError, startCode) =>
          void handleNetworkCreated(view, startError, startCode)
        }
      />

      <FieldStartFailure
        failure={startFailure}
        busy={failureBusy}
        onClose={() => setStartFailure(null)}
        onRetry={() => void retryStartFailure()}
        onOpenDetail={openFailureDetail}
        onOpenKernelCenter={openFailureKernels}
        onRestartElevated={() => void handleRestartElevated()}
      />

      <FieldCommand open={commandOpen} onClose={() => setCommandOpen(false)} items={commandItems} />

      <FieldCloseAsk
        open={closeAsk}
        busy={closeAskBusy}
        onCancel={() => {
          if (!closeAskBusy) setCloseAsk(false);
        }}
        onMinimize={() => void minimizeToTray()}
        onQuit={() => void quitAndStopAll()}
      />

      {toast ? (
        <div
          className={`f3-toast is-open${toast.tone === 'error' ? ' is-error' : ''}`}
          role={toast.tone === 'error' ? 'alert' : 'status'}
        >
          {toast.message}
        </div>
      ) : null}
    </div>
  );
}