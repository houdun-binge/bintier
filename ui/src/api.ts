// 与后端通信的唯一入口。
//
// 两种运行形态：
// 1. **Tauri**（生产）：走 `invoke` / `listen`，不做本地 HTTP —— 从根上不存
//    「任意网页 fetch 127.0.0.1 就能关掉你的 VPN」这个问题（方案 §7.3）。
// 2. **浏览器**（`npm run dev` 单独看界面）：走 `mock.ts` 的内部实现，1Hz 造数据。
//    这条路径只是为了能在没有 MSVC 的机器上把界面看出来，不模拟任何内核行为。

import type {
  AclRuleView,
  AddServerInput,
  AddServiceInput,
  ApplyAclView,
  AppEvent,
  CreateInstanceInput,
  DashboardView,
  DiagnosticsView,
  DownloadKernelInput,
  ImportKernelInput,
  InstanceDetailView,
  InstanceView,
  IpcError,
  KernelProgress,
  KernelView,
  ListenersSection,
  LogTail,
  MemberInviteView,
  MemberView,
  MetricsView,
  NetworkView,
  NodeInfo,
  PreflightReport,
  PurgeEventsView,
  RemoteKernelView,
  RouteInfo,
  ServerView,
  ServiceView,
  SettingsView,
  ShareLinkView,
  SystemView,
  TopologyView,
  UpdateInstanceInput,
  UpdateServerInput,
  UpdateServiceInput,
  UpdateSettingsInput,
  UpsertMemberInput,
  UpsertAclRuleInput,
  UpsertNetworkInput,
  VerifyView,
} from './types';
import { createMockBridge } from './mock';

export const EVENT_CHANNEL = 'bintier://event';
/** 点 X 后桌面壳发来的询问事件：前端据此弹「最小化 / 退出」对话框。 */
export const CLOSE_ASK_EVENT = 'bintier://close-ask';
/** 内核下载进度事件：阶段 + 字节数，内核中心画进度条。 */
export const KERNEL_PROGRESS_EVENT = 'bintier://kernel-progress';

export interface Bridge {
  call<T>(name: string, args?: Record<string, unknown>): Promise<T>;
  listen(handler: (event: AppEvent) => void): Promise<() => void>;
  /** 订阅关窗询问事件。浏览器 mock 永远不会触发，返回空退订。 */
  onCloseAsk(handler: () => void): Promise<() => void>;
  /** 订阅内核下载进度。mock 模式模拟推进，见 `mock.ts`。 */
  onKernelProgress(handler: (progress: KernelProgress) => void): Promise<() => void>;
  /** `true` 表示正在跑 mock（界面右上角会显示 DEMO 角标）。 */
  readonly demo: boolean;
}

/** 判断是否运行在 Tauri webview 里。Tauri 2 注入 `__TAURI_INTERNALS__`。 */
export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

async function makeTauriBridge(): Promise<Bridge> {
  const [{ invoke }, { listen }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ]);

  return {
    demo: false,
    call: <T,>(name: string, args?: Record<string, unknown>) => invoke<T>(name, args),
    listen: async (handler) => {
      const un = await listen<AppEvent>(EVENT_CHANNEL, (e) => handler(e.payload));
      return un;
    },
    onCloseAsk: async (handler) => {
      const un = await listen<null>(CLOSE_ASK_EVENT, () => handler());
      return un;
    },
    onKernelProgress: async (handler) => {
      const un = await listen<KernelProgress>(KERNEL_PROGRESS_EVENT, (e) => handler(e.payload));
      return un;
    },
  };
}

let cached: Promise<Bridge> | null = null;

export function getBridge(): Promise<Bridge> {
  if (!cached) {
    cached = isTauri() ? makeTauriBridge() : Promise.resolve(createMockBridge());
  }
  return cached;
}

// ---------------------------------------------------------------------------
// 类型化的命令封装。名字必须与 `bin_ipc::COMMANDS` 完全一致 ——
// 改错一个字母就会在运行时收到 B1006「未知命令」，而不是编译错误。
// ---------------------------------------------------------------------------

export const api = {
  systemInfo: () => call<SystemView>('system_info'),
  /** 设置页：全局开关 + 只读环境信息。 */
  settings: () => call<SettingsView>('get_settings'),
  /** 增量保存设置；返回保存后的完整设置。 */
  updateSettings: (input: UpdateSettingsInput) =>
    call<SettingsView>('update_settings', { input }),
  /** 生成分享链接。`includeSecret` 为真时由后端读凭据，明文不经过前端。 */
  shareInstance: (instanceId: string, includeSecret = false) =>
    call<ShareLinkView>('share_instance', { instanceId, includeSecret }),
  /** 总览聚合。`fast` 只读缓存不采样，用于首屏。 */
  dashboard: (fast = false) => call<DashboardView>('dashboard_summary', { fast }),
  listenerDefaults: () => call<ListenersSection>('listener_defaults'),
  /** 按网络名聚合，供总览左侧网络栏使用。 */
  networks: () => call<NetworkView[]>('list_networks'),
  /** 写网络档案（备注/网段），返回刷新后的整张网络列表。 */
  upsertNetwork: (input: UpsertNetworkInput) =>
    call<NetworkView[]>('upsert_network', { input }),
  /** 全部服务器节点（对端地址簿）。 */
  listServers: () => call<ServerView[]>('list_servers'),
  /** 批量 TCP 建连探测：只做三次握手，用于服务与地址簿的在线状态。 */
  probeEndpoints: (targets: { id: string; host: string; port: number }[]) =>
    call<{ id: string; ok: boolean; latency_ms: number }[]>('probe_endpoints', { targets }),
  /** 新增服务器节点，返回刷新后的整张列表。 */
  addServer: (input: AddServerInput) => call<ServerView[]>('add_server', { input }),
  /** 按 id 更新服务器节点，返回刷新后的整张列表。 */
  updateServer: (serverId: string, input: UpdateServerInput) =>
    call<ServerView[]>('update_server', { serverId, input }),
  /** 按 id 删除服务器节点，返回刷新后的整张列表。 */
  removeServer: (serverId: string) => call<ServerView[]>('remove_server', { serverId }),
  /** 全部服务（虚拟网内端点书签）。 */
  listServices: () => call<ServiceView[]>('list_services'),
  addService: (input: AddServiceInput) => call<ServiceView[]>('add_service', { input }),
  updateService: (serviceId: string, input: UpdateServiceInput) =>
    call<ServiceView[]>('update_service', { serviceId, input }),
  removeService: (serviceId: string) => call<ServiceView[]>('remove_service', { serviceId }),
  /** 用系统客户端打开服务，返回一句结果说明。 */
  openService: (serviceId: string) => call<string>('open_service', { serviceId }),
  /** 「复制地址」的文本（与打开逻辑同源）。 */
  serviceCopyText: (serviceId: string) => call<string>('service_copy_text', { serviceId }),
  /** 全部 ACL 规则。 */
  aclRules: () => call<AclRuleView[]>('list_acl_rules'),
  /** 新增（ruleId 省略）或更新规则，返回刷新后的整表。 */
  upsertAclRule: (input: UpsertAclRuleInput, ruleId?: string) =>
    call<AclRuleView[]>('upsert_acl_rule', { ruleId, input }),
  removeAclRule: (ruleId: string) => call<AclRuleView[]>('remove_acl_rule', { ruleId }),
  /** 预览将执行的 PowerShell（不改系统）。 */
  previewAcl: () => call<string>('preview_acl'),
  /** 应用到本机 Windows 防火墙，需要管理员权限。 */
  applyAcl: () => call<ApplyAclView>('apply_acl'),
  /** 本地成员簿。 */
  members: () => call<MemberView[]>('list_members'),
  upsertMember: (input: UpsertMemberInput, memberId?: string) =>
    call<MemberView[]>('upsert_member', { memberId, input }),
  removeMember: (memberId: string) => call<MemberView[]>('remove_member', { memberId }),
  /** 生成邀请链接（可含密钥），并把最近邀请时间写回成员档案。 */
  inviteMember: (memberId: string, instanceId: string, includeSecret = false) =>
    call<MemberInviteView>('invite_member', { memberId, instanceId, includeSecret }),
  /** 导出诊断包（zip，不含密钥）。 */
  exportDiagnostics: () => call<DiagnosticsView>('export_diagnostics'),
  /** 在资源管理器里打开诊断包目录。 */
  openDiagnosticsDir: () => call<null>('open_diagnostics_dir'),
  /** 打开应用日志目录。 */
  openLogsDir: () => call<null>('open_logs_dir'),
  /** 清掉指向已删除实例的事件；活实例的历史不动。 */
  purgeEvents: () => call<PurgeEventsView>('purge_events'),
  listInstances: () => call<InstanceView[]>('list_instances'),
  getInstance: (instanceId: string) => call<InstanceView>('get_instance', { instanceId }),
  preflight: (instanceId: string) => call<PreflightReport>('preflight_instance', { instanceId }),
  start: (instanceId: string) => call<InstanceView>('start_instance', { instanceId }),
  stop: (instanceId: string) => call<InstanceView>('stop_instance', { instanceId }),
  restart: (instanceId: string) => call<InstanceView>('restart_instance', { instanceId }),
  remove: (instanceId: string) => call<null>('remove_instance', { instanceId }),
  create: (input: CreateInstanceInput) => call<InstanceView>('create_instance', { input }),
  update: (instanceId: string, patch: UpdateInstanceInput) =>
    call<InstanceView>('update_instance', { instanceId, patch }),
  metrics: (instanceId: string) => call<MetricsView>('instance_metrics', { instanceId }),
  topology: (instanceId: string) => call<TopologyView>('instance_topology', { instanceId }),
  node: (instanceId: string) => call<NodeInfo | null>('instance_node', { instanceId }),
  /**
   * 详情页一次拿全（指标 + 拓扑 + 本机）。后端在同一把锁里只采一次样，
   * 避免 metrics/topology 分两次采样导致 peer 数与吞吐对不上。
   */
  detail: (instanceId: string) =>
    call<InstanceDetailView>('instance_detail', { instanceId }),
  routes: (instanceId: string) => call<RouteInfo[]>('instance_routes', { instanceId }),
  log: (instanceId: string, lines = 200) => call<LogTail>('instance_log', { instanceId, lines }),
  kernels: () => call<KernelView[]>('list_kernels'),
  importKernel: (input: ImportKernelInput) => call<KernelView>('import_kernel', { input }),
  verifyKernel: (version: string) => call<VerifyView>('verify_kernel', { version }),
  probeKernel: (version: string) => call<KernelView>('probe_kernel', { version }),
  /** 方 releases 可下载列表。会走网络，失败抛 `IpcError`。 */
  remoteKernels: () => call<RemoteKernelView[]>('list_remote_kernels'),
  /** 下载并安装指定版本（已装则覆盖重装）。 */
  downloadKernel: (input: DownloadKernelInput) => call<KernelView>('download_kernel', { input }),
  /** 设为全局默认内核（新建实例继承），返回刷新后的系统视图。 */
  setDefaultKernel: (version: string) => call<SystemView>('set_default_kernel', { version }),
  /** 卸载内核（bundled / 默认 / 被占用时拒绝），返回刷新后的内核列表。 */
  uninstallKernel: (version: string) => call<KernelView[]>('uninstall_kernel', { version }),
  /** 以管理员重启（UAC）。成功后当前进程会自行退出。 */
  restartElevated: () => call<null>('restart_elevated'),
  /** 退出程序（与托盘菜单「退出」同一条路径：先停实例再退）。 */
  quitApp: () => call<null>('quit_app'),
  /** 关窗询问框：最小化到托盘（实例照跑）。 */
  hideMainWindow: () => call<null>('hide_main_window'),
  /** 关窗询问框：退出并关闭所有实例（优雅停止后退出）。 */
  quitAndStopAll: () => call<null>('quit_and_stop_all'),
};

async function call<T>(name: string, args?: Record<string, unknown>): Promise<T> {
  const bridge = await getBridge();
  return bridge.call<T>(name, args);
}

/** 取出结构化错误码（如 `E5001`）；非结构化错误返回 `null`。 */
export function errorCode(e: unknown): string | null {
  if (typeof e === 'object' && e !== null && 'code' in e) {
    return String((e as { code: unknown }).code);
  }
  return null;
}

/** 统一把 `IpcError` / 网络错误转成可展示的一句话。 */
export function errorText(e: unknown): string {
  if (typeof e === 'object' && e !== null && 'code' in e) {
    const err = e as { code: string; message?: string; hint?: string; detail?: string };
    const tail = err.hint ? ` — ${err.hint}` : '';
    return `${err.code} ${err.message ?? ''}${tail}`;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}

/** 把任意异常收敛成结构化错误，供故障人话卡使用。 */
export function asIpcError(e: unknown): IpcError {
  if (typeof e === 'object' && e !== null && 'code' in e) {
    const err = e as Partial<IpcError> & { code: unknown };
    return {
      code: String(err.code),
      message: err.message ? String(err.message) : '',
      hint: err.hint ? String(err.hint) : '',
      detail: err.detail ? String(err.detail) : undefined,
    };
  }
  return {
    code: 'B1900',
    message: e instanceof Error ? e.message : String(e),
    hint: '重试一次；若持续出现请展开技术细节并导出日志',
  };
}

/** 打开 GitHub Releases 页面（外部浏览器）。 */
export async function openReleasesPage(): Promise<void> {
  await call<null>('open_releases_page');
}

export async function updaterEnabled(): Promise<boolean> {
  if (!isTauri()) return false;
  return call<boolean>('updater_enabled');
}

export interface UpdateNotice {
  version: string;
  currentVersion: string;
  notes: string;
}

export async function checkForUpdate(): Promise<UpdateNotice | null> {
  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check();
  if (!update) return null;
  return {
    version: update.version,
    currentVersion: update.currentVersion,
    notes: update.body ?? '',
  };
}

export async function installUpdate(): Promise<void> {
  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check();
  if (!update) return;
  await update.downloadAndInstall();
}
