import { useMemo, useRef, useState, type ReactNode } from 'react';

import { copyText } from '../lib/clipboard';
import { useHotkeys } from '../lib/hotkeys';
import { useHashRoute } from '../lib/router';
import { useUnsavedChangesGuard } from '../lib/unsaved';
import { Badge, StatusDot } from '../ui/Badge';
import { Button, IconButton } from '../ui/Button';
import { Checkbox } from '../ui/Checkbox';
import { CommandPalette, type CommandItem } from '../ui/CommandPalette';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DataTable, type Column } from '../ui/DataTable';
import { Dialog, Drawer } from '../ui/Dialog';
import { EmptyState, LoadingState } from '../ui/EmptyState';
import { FormField } from '../ui/FormField';
import { Input } from '../ui/Input';
import { MetricTile } from '../ui/MetricTile';
import { Segmented } from '../ui/Segmented';
import { Select } from '../ui/Select';
import { Switch } from '../ui/Switch';
import { Tabs } from '../ui/Tabs';
import { Textarea } from '../ui/Textarea';
import { ToastProvider, useToast } from '../ui/Toast';
import { Shell, type ShellNavGroup, type ShellTheme } from './Shell';

import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/primitives.css';

type LabState = 'running' | 'stopped' | 'fault';

interface LabInstance {
  id: string;
  name: string;
  network: string;
  state: LabState;
  ip: string;
  latency: number | null;
  rate: string;
}

const INSTANCES: LabInstance[] = [
  {
    id: 'home-lan',
    name: 'home-lan',
    network: 'Home LAN',
    state: 'running',
    ip: '10.126.126.10',
    latency: 18,
    rate: '↑ 11.2 · ↓ 42.6 kB/s',
  },
  {
    id: 'game-relay',
    name: 'game-relay',
    network: 'Home LAN',
    state: 'fault',
    ip: '—',
    latency: null,
    rate: '—',
  },
  {
    id: 'office-nas',
    name: 'office-nas',
    network: 'Office',
    state: 'running',
    ip: '10.144.144.8',
    latency: 42,
    rate: '↑ 3.4 · ↓ 18.9 kB/s',
  },
  {
    id: 'lab-proxy',
    name: 'lab-proxy',
    network: 'Lab',
    state: 'stopped',
    ip: '10.200.0.4',
    latency: null,
    rate: '—',
  },
  {
    id: 'macbook',
    name: 'macbook',
    network: 'Home LAN',
    state: 'running',
    ip: '10.126.126.22',
    latency: 24,
    rate: '↑ 6.1 · ↓ 24.0 kB/s',
  },
];

const STATE_META: Record<
  LabState,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  running: { label: '运行中', tone: 'success' },
  stopped: { label: '已停止', tone: 'neutral' },
  fault: { label: '故障', tone: 'danger' },
};

const NETWORKS = [
  {
    id: 'home',
    name: 'Home LAN',
    tone: 'success',
    status: '健康',
    meta: '3/3 运行 · 9 在线',
    detail: '6 直连 · 3 中转',
    note: '家里两台机器 + 公司跳板',
  },
  {
    id: 'office',
    name: 'Office',
    tone: 'warning',
    status: '1 异常',
    meta: '2/3 运行 · 4 在线',
    detail: '2 成员 · 4 服务',
    note: '办公室 NAS、远程桌面与 SSH',
  },
  {
    id: 'lab',
    name: 'Lab',
    tone: 'neutral',
    status: '已停止',
    meta: '0/1 运行 · 0 在线',
    detail: '等待启动',
    note: '临时测试网络',
  },
] as const;

const EVENTS = [
  { id: 'e1', time: '22:45:12', level: 'error', text: 'game-relay：端口 11010 被占用' },
  { id: 'e2', time: '22:44:58', level: 'info', text: 'home-lan：已启动，虚拟地址 10.126.126.10' },
  { id: 'e3', time: '22:41:03', level: 'warning', text: 'office-nas：控制面 3 秒未响应' },
  { id: 'e4', time: '22:38:27', level: 'info', text: 'macbook：加入 Home LAN' },
] as const;

const NAV_GROUPS: ShellNavGroup[] = [
  {
    id: 'work',
    label: '工作台',
    items: [
      { id: 'overview', label: '总览', icon: 'overview' },
      { id: 'networks', label: '网络', icon: 'networks' },
      { id: 'instances', label: '实例', icon: 'instances', badge: 5 },
    ],
  },
  {
    id: 'system',
    label: '系统',
    collapsible: true,
    items: [
      { id: 'kernels', label: '内核', icon: 'kernels' },
      { id: 'servers', label: '地址簿', icon: 'servers' },
      { id: 'settings', label: '设置', icon: 'settings' },
      { id: 'diagnostics', label: '诊断', icon: 'diagnostics' },
    ],
  },
  {
    id: 'lab',
    label: '实验室',
    items: [{ id: 'components', label: '组件库', icon: 'components' }],
  },
];

const TITLES: Record<string, string> = {
  overview: '总览',
  networks: '网络',
  instances: '实例',
  kernels: '内核',
  servers: '地址簿',
  settings: '设置',
  diagnostics: '诊断',
  components: '组件库',
};

const CRUMBS: Record<string, string[]> = {
  overview: ['工作台', '总览'],
  networks: ['工作台', '网络'],
  instances: ['工作台', '实例'],
  kernels: ['系统', '内核'],
  servers: ['系统', '地址簿'],
  settings: ['系统', '设置'],
  diagnostics: ['系统', '诊断'],
  components: ['实验室', '组件库'],
};

const NETWORK_TABS = [
  { id: 'overview', label: '概览' },
  { id: 'instances', label: '实例', count: 3 },
  { id: 'members', label: '成员', count: 2 },
  { id: 'services', label: '服务', count: 4 },
  { id: 'acl', label: '安全', count: 6 },
  { id: 'settings', label: '设置' },
] as const;

const THEME_OPTIONS = [
  { value: 'system', label: '跟随系统', icon: 'monitor' },
  { value: 'light', label: '浅色', icon: 'sun' },
  { value: 'dark', label: '深色', icon: 'moon' },
] as const;

const MODE_OPTIONS = [
  { value: 'tun', label: 'TUN 组网' },
  { value: 'proxy', label: '无 TUN 代理' },
  { value: 'relay', label: '仅中转' },
] as const;

const FILTER_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'running', label: '运行中' },
  { value: 'fault', label: '需处理' },
] as const;

const SWATCHES = [
  ['背景', '--v2-bg'],
  ['卡片', '--v2-surface-1'],
  ['强调', '--v2-accent'],
  ['成功', '--v2-success'],
  ['警告', '--v2-warning'],
  ['危险', '--v2-danger'],
  ['主文本', '--v2-text-1'],
] as const;

function nextTheme(theme: ShellTheme): ShellTheme {
  if (theme === 'system') return 'light';
  if (theme === 'light') return 'dark';
  return 'system';
}

function Section({
  title,
  desc,
  actions,
  children,
}: {
  title: string;
  desc?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="v2-card v2-lab__section">
      <header className="v2-card__head">
        <div>
          <h2 className="v2-card__title">{title}</h2>
          {desc ? <p className="v2-card__desc">{desc}</p> : null}
        </div>
        {actions ? <div>{actions}</div> : null}
      </header>
      <div className="v2-card__body">{children}</div>
    </section>
  );
}

function NetworkCard({
  network,
  onOpen,
  onShare,
}: {
  network: (typeof NETWORKS)[number];
  onOpen: () => void;
  onShare: () => void;
}) {
  return (
    <article className="v2-net-card">
      <div className="v2-net-card__top">
        <Badge tone={network.tone} dot>
          {network.status}
        </Badge>
        <span className="v2-net-card__name">{network.name}</span>
      </div>
      <div className="v2-net-card__meta">
        <span>{network.meta}</span>
        <span>{network.detail}</span>
      </div>
      <p className="v2-lab__muted">{network.note}</p>
      <div className="v2-net-card__foot">
        <Button size="sm" onClick={onOpen}>
          进入
        </Button>
        <Button size="sm" variant="ghost" onClick={onShare}>
          分享
        </Button>
      </div>
    </article>
  );
}

export function UiLab() {
  const [theme, setTheme] = useState<ShellTheme>('system');

  return (
    <div className="ui-v2" data-v2-theme={theme === 'system' ? undefined : theme}>
      <ToastProvider>
        <LabInner theme={theme} onThemeChange={setTheme} />
      </ToastProvider>
    </div>
  );
}

function LabInner({
  theme,
  onThemeChange,
}: {
  theme: ShellTheme;
  onThemeChange: (theme: ShellTheme) => void;
}) {
  const toast = useToast();
  const { path, navigate } = useHashRoute();
  const rawSection = path.startsWith('/lab/') ? path.slice(5) : 'overview';
  const active = TITLES[rawSection] ? rawSection : 'overview';

  const [filter, setFilter] = useState<LabState | 'all'>('all');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('overview');
  const [mode, setMode] = useState('tun');

  const [createOpen, setCreateOpen] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createSecret, setCreateSecret] = useState('');
  const [createStart, setCreateStart] = useState(true);
  const [createError, setCreateError] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [discardOpen, setDiscardOpen] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  const [deleteTarget, setDeleteTarget] = useState<LabInstance | null>(null);
  const [demoConfirmOpen, setDemoConfirmOpen] = useState(false);
  const [selected, setSelected] = useState<LabInstance | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);

  const [autoStart, setAutoStart] = useState(true);
  const [resume, setResume] = useState(true);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [checked, setChecked] = useState(true);
  const [days, setDays] = useState('7');
  const [formName, setFormName] = useState('');
  const [formError, setFormError] = useState('');
  const [serverName, setServerName] = useState('');

  const dirty = createName.trim() !== '' || createSecret.trim() !== '';
  useUnsavedChangesGuard(createOpen && dirty);

  useHotkeys([
    {
      key: 'k',
      mod: true,
      handler: (event) => {
        event.preventDefault();
        setPaletteOpen(true);
      },
    },
    {
      key: 'n',
      mod: true,
      handler: (event) => {
        event.preventDefault();
        setCreateOpen(true);
      },
    },
  ]);

  const visibleRows = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return INSTANCES.filter((row) => {
      if (filter !== 'all' && row.state !== filter) return false;
      if (!keyword) return true;
      return `${row.name} ${row.network} ${row.ip}`.toLowerCase().includes(keyword);
    });
  }, [filter, search]);

  const closeCreate = () => {
    setCreateOpen(false);
    setCreateName('');
    setCreateSecret('');
    setCreateStart(true);
    setCreateError('');
    setCreateBusy(false);
  };

  const requestCreateClose = () => {
    if (createBusy) return;
    if (dirty) {
      setDiscardOpen(true);
      return;
    }
    closeCreate();
  };

  const saveCreate = () => {
    const name = createName.trim();
    if (!name) {
      setCreateError('请填写实例名称');
      nameRef.current?.focus();
      return;
    }

    setCreateBusy(true);
    window.setTimeout(() => {
      setCreateBusy(false);
      setCreateOpen(false);
      setCreateName('');
      setCreateSecret('');
      setCreateStart(true);
      setCreateError('');
      toast.push({
        title: '已创建（Demo）',
        description: `实例「${name}」已写入演示数据。`,
        tone: 'success',
      });
    }, 650);
  };

  const copyWithToast = async (text: string, label: string) => {
    const ok = await copyText(text);
    toast.push({
      title: ok ? `已复制${label}` : '复制失败',
      description: ok ? text : '剪贴板权限可能被系统拒绝。',
      tone: ok ? 'success' : 'error',
    });
  };

  const columns: Column<LabInstance>[] = [
    {
      key: 'name',
      header: '实例',
      sortValue: (row) => row.name,
      render: (row) => (
        <div>
          <div className="v2-strong">{row.name}</div>
          <div className="v2-small v2-dim">{row.network}</div>
        </div>
      ),
    },
    {
      key: 'state',
      header: '状态',
      render: (row) => (
        <Badge tone={STATE_META[row.state].tone} dot>
          {STATE_META[row.state].label}
        </Badge>
      ),
    },
    {
      key: 'ip',
      header: '虚拟 IP',
      render: (row) => <span className="v2-mono">{row.ip}</span>,
    },
    {
      key: 'latency',
      header: '延迟',
      align: 'right',
      sortValue: (row) => row.latency ?? 9999,
      render: (row) => (
        <span className="v2-mono">{row.latency == null ? '—' : `${row.latency} ms`}</span>
      ),
    },
    {
      key: 'rate',
      header: '吞吐',
      align: 'right',
      render: (row) => <span className="v2-mono">{row.rate}</span>,
    },
    {
      key: 'actions',
      header: '操作',
      align: 'right',
      render: (row) => (
        <div className="v2-lab__row" onClick={(event) => event.stopPropagation()}>
          <Button size="sm" variant="ghost" onClick={() => setSelected(row)}>
            详情
          </Button>
          <Button size="sm" variant="ghost-danger" onClick={() => setDeleteTarget(row)}>
            删除
          </Button>
        </div>
      ),
    },
  ];

  const commands: CommandItem[] = [
    { id: 'overview', label: '总览', group: '导航', icon: 'overview', hint: '工作台', run: () => navigate('/lab/overview') },
    { id: 'networks', label: '网络', group: '导航', icon: 'networks', hint: '工作台', run: () => navigate('/lab/networks') },
    { id: 'instances', label: '实例', group: '导航', icon: 'instances', hint: '工作台', run: () => navigate('/lab/instances') },
    { id: 'kernels', label: '内核', group: '导航', icon: 'kernels', hint: '系统', run: () => navigate('/lab/kernels') },
    { id: 'settings', label: '设置', group: '导航', icon: 'settings', hint: '系统', run: () => navigate('/lab/settings') },
    { id: 'components', label: '组件库', group: '导航', icon: 'components', hint: '实验室', run: () => navigate('/lab/components') },
    {
      id: 'new-instance',
      label: '新建实例',
      group: '动作',
      icon: 'plus',
      hint: 'Ctrl N',
      keywords: 'create new instance',
      run: () => setCreateOpen(true),
    },
    {
      id: 'theme',
      label: '切换主题',
      group: '动作',
      icon: 'moon',
      run: () => onThemeChange(nextTheme(theme)),
    },
    {
      id: 'activity',
      label: '打开活动中心',
      group: '动作',
      icon: 'bell',
      run: () => setActivityOpen(true),
    },
    {
      id: 'legacy',
      label: '返回旧界面',
      group: '动作',
      icon: 'arrowLeft',
      run: () => {
        window.location.hash = '#/legacy';
      },
    },
  ];

  const renderActions = (): ReactNode => {
    if (active === 'overview' || active === 'instances') {
      return (
        <Button variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
          新建实例
        </Button>
      );
    }
    if (active === 'networks') {
      return (
        <Button
          variant="primary"
          icon="plus"
          onClick={() => toast.push({ title: '新建网络将在 Phase 2 接入', tone: 'info' })}
        >
          新建网络
        </Button>
      );
    }
    if (active === 'components') {
      return (
        <Button variant="secondary" icon="terminal" onClick={() => setPaletteOpen(true)}>
          命令面板
        </Button>
      );
    }
    if (active === 'settings') {
      return (
        <Button variant="primary" onClick={() => toast.push({ title: '设置已保存（Demo）', tone: 'success' })}>
          保存设置
        </Button>
      );
    }
    return undefined;
  };

  const renderSection = (): ReactNode => {
    switch (active) {
      case 'overview':
        return (
          <>
            <div className="v2-kpi-grid">
              <MetricTile label="网络" value="3/3" suffix="正常" foot="2 张有运行实例" tone="success" />
              <MetricTile
                label="实例"
                value="4/5"
                suffix="运行"
                foot="1 个需处理"
                tone="accent"
                onClick={() => navigate('/lab/instances')}
              />
              <MetricTile label="在线节点" value="14" foot="9 直连 · 5 中转" />
              <MetricTile label="总吞吐" value="≈ 128 kB/s" foot="↑ 42.6 · ↓ 85.4" tone="accent" />
            </div>

            <Section
              title="网络"
              desc="Phase 1 会用网络卡替代旧的网络侧栏 + 实例网格；网络是总览的第一层对象。"
              actions={
                <Button size="sm" variant="ghost" onClick={() => navigate('/lab/networks')}>
                  查看全部
                </Button>
              }
            >
              <div className="v2-lab__grid v2-lab__grid--cards">
                {NETWORKS.map((network) => (
                  <NetworkCard
                    key={network.id}
                    network={network}
                    onOpen={() => navigate('/lab/networks')}
                    onShare={() =>
                      toast.push({
                        title: `分享「${network.name}」`,
                        description: '分享流程将在 Phase 1 接入。',
                        tone: 'info',
                      })
                    }
                  />
                ))}
              </div>
            </Section>

            <Section
              title="所有实例"
              desc="跨网络实例表：点击行打开 Inspector，操作按钮不触发行跳转。"
              actions={
                <div className="v2-lab__row">
                  <Segmented
                    options={FILTER_OPTIONS}
                    value={filter}
                    onChange={(value) => setFilter(value as LabState | 'all')}
                    ariaLabel="实例状态筛选"
                  />
                  <Input
                    className="v2-lab__search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索名称 / 网络 / IP"
                    aria-label="搜索实例"
                  />
                </div>
              }
            >
              <DataTable
                columns={columns}
                rows={visibleRows}
                rowKey={(row) => row.id}
                onRowClick={setSelected}
                ariaLabel="所有实例"
                empty={<EmptyState title="没有匹配的实例" description="调整筛选或搜索词后再试。" />}
              />
            </Section>
          </>
        );

      case 'networks':
        return (
          <>
            <Section
              title="网络工作台"
              desc="成员 / 服务 / 安全从一级导航迁入网络的标签页；Phase 2 完成迁移。"
            >
              <Tabs
                items={NETWORK_TABS}
                value={tab}
                onChange={setTab}
                ariaLabel="网络工作台标签"
                idPrefix="net"
              />
              <div
                id={`net-panel-${tab}`}
                role="tabpanel"
                aria-labelledby={`net-${tab}`}
                className="v2-lab__tabpanel"
              >
                {tab === 'overview' ? (
                  <dl className="v2-lab__kv">
                    <dt>网络</dt>
                    <dd>Home LAN</dd>
                    <dt>状态</dt>
                    <dd>
                      <Badge tone="success" dot>
                        健康
                      </Badge>
                    </dd>
                    <dt>运行</dt>
                    <dd>3/3 实例 · 9 在线节点</dd>
                    <dt>备注</dt>
                    <dd>家里两台机器 + 公司跳板</dd>
                  </dl>
                ) : tab === 'instances' ? (
                  <DataTable
                    columns={columns}
                    rows={INSTANCES}
                    rowKey={(row) => row.id}
                    onRowClick={setSelected}
                    ariaLabel="Home LAN 实例"
                  />
                ) : (
                  <EmptyState
                    title={`「${NETWORK_TABS.find((item) => item.id === tab)?.label ?? tab}」将在 Phase 2 迁入`}
                    description="Phase 0 只验证标签页的键盘操作、布局与样式一致性。"
                    icon="components"
                  />
                )}
              </div>
            </Section>

            <Section title="全部网络" desc="网络卡是总览与网络页共用的对象。">
              <div className="v2-lab__grid v2-lab__grid--cards">
                {NETWORKS.map((network) => (
                  <NetworkCard
                    key={network.id}
                    network={network}
                    onOpen={() => setTab('overview')}
                    onShare={() =>
                      toast.push({ title: `分享「${network.name}」`, tone: 'info' })
                    }
                  />
                ))}
              </div>
            </Section>
          </>
        );

      case 'instances':
        return (
          <>
            <Section
              title="实例"
              desc="点击行打开 Inspector；窄窗下 Inspector 变成右侧抽屉。"
              actions={
                <div className="v2-lab__row">
                  <Segmented
                    options={FILTER_OPTIONS}
                    value={filter}
                    onChange={(value) => setFilter(value as LabState | 'all')}
                    ariaLabel="实例状态筛选"
                  />
                  <Input
                    className="v2-lab__search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索名称 / 网络 / IP"
                    aria-label="搜索实例"
                  />
                </div>
              }
            >
              <DataTable
                columns={columns}
                rows={visibleRows}
                rowKey={(row) => row.id}
                onRowClick={setSelected}
                ariaLabel="实例列表"
                empty={<EmptyState title="没有匹配的实例" description="调整筛选或搜索词后再试。" />}
              />
            </Section>

            <Section title="空态" desc="空态必须给出下一步，而不是只写“暂无数据”。">
              <EmptyState
                title="还没有服务"
                description="把 NAS 管理页、远程桌面或 SSH 存成书签，进网后一键打开。"
                icon="components"
                action={
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => toast.push({ title: '新建服务将在 Phase 2 接入', tone: 'info' })}
                  >
                    新建第一个服务
                  </Button>
                }
              />
            </Section>
          </>
        );

      case 'kernels':
        return (
          <Section title="内核中心" desc="Phase 1 会把卡片列表迁移成可筛选表格 + 安装向导。">
            <div className="v2-lab__stack">
              <FormField label="版本号" required hint="只列已安装版本；在线下载与本地导入分开。">
                <Input defaultValue="2.6.4" className="v2-mono" />
              </FormField>
              <FormField
                label="core.exe 路径"
                hint="Phase 3 接入文件选择/拖放；现在保留手输作为高级项。"
              >
                <Input placeholder="D:\\tools\\easytier\\core.exe" className="v2-mono" />
              </FormField>
              <div className="v2-lab__row">
                <Button
                  variant="primary"
                  icon="download"
                  onClick={() =>
                    toast.push({
                      title: '下载流程将在 Phase 3 接入',
                      description: '这里只验证表单与原语。',
                      tone: 'info',
                    })
                  }
                >
                  安装内核
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => toast.push({ title: '已校验（Demo）', tone: 'success' })}
                >
                  校验
                </Button>
              </div>
            </div>
          </Section>
        );

      case 'servers':
        return (
          <Section title="地址簿" desc="旧版是导航项 + 弹窗；Phase 1 改成系统页 + 编辑抽屉。">
            <div className="v2-lab__stack">
              <FormField label="名称" required>
                <Input
                  value={serverName}
                  onChange={(event) => setServerName(event.target.value)}
                  placeholder="例如：家里 NAS"
                />
              </FormField>
              <FormField label="地址" hint="tcp://host:port；Phase 1 会做多选插入。">
                <Input placeholder="tcp://192.168.1.10:11010" className="v2-mono" />
              </FormField>
              <div className="v2-lab__row">
                <Button
                  variant="primary"
                  icon="plus"
                  onClick={() => {
                    if (!serverName.trim()) {
                      toast.push({ title: '请先填写名称', tone: 'warning' });
                      return;
                    }
                    toast.push({
                      title: '已添加（Demo）',
                      description: `「${serverName.trim()}」已加入演示地址簿。`,
                      tone: 'success',
                    });
                    setServerName('');
                  }}
                >
                  添加服务器
                </Button>
              </div>
            </div>
          </Section>
        );

      case 'settings':
        return (
          <Section title="应用设置" desc="显式保存 + dirty 保护；Phase 1 会迁移完整设置页。">
            <div className="v2-lab__stack">
              <Switch
                checked={autoStart}
                onChange={setAutoStart}
                label="开机时自动启动 BinTier"
                description="登录 Windows 后自动打开；实例是否随之启动由下一项决定。"
              />
              <Switch
                checked={resume}
                onChange={setResume}
                label="启动时恢复上次运行的实例"
                description="退出前记下正在运行的实例，下次打开时自动拉起。"
              />
              <Switch
                checked={reduceMotion}
                onChange={setReduceMotion}
                label="减弱动效"
                description="Phase 1 会真正写入偏好；当前只演示控件。"
              />
              <div className="v2-lab__row">
                <span className="v2-field__label">明暗主题</span>
                <Segmented
                  options={THEME_OPTIONS}
                  value={theme}
                  onChange={(value) => onThemeChange(value as ShellTheme)}
                  ariaLabel="明暗主题"
                />
              </div>
              <FormField label="日志保留天数" hint="1–365 天；超过天数的 core 日志会在启动时清理。">
                <Input
                  inputMode="numeric"
                  value={days}
                  onChange={(event) => setDays(event.target.value.replace(/\D/g, ''))}
                  className="v2-mono"
                />
              </FormField>
              <div className="v2-lab__row">
                <Button
                  variant="primary"
                  onClick={() => toast.push({ title: '设置已保存（Demo）', tone: 'success' })}
                >
                  保存设置
                </Button>
              </div>
            </div>
          </Section>
        );

      case 'diagnostics':
        return (
          <Section title="诊断" desc="Phase 3 接入诊断包导出与环境信息。">
            <EmptyState
              title="诊断中心尚未迁移"
              description="Phase 0 已准备好 Dialog / Drawer / Toast / DataTable 原语。"
              icon="diagnostics"
              action={
                <Button
                  onClick={() =>
                    toast.push({ title: '导出流程将在 Phase 3 接入', tone: 'info' })
                  }
                >
                  模拟导出
                </Button>
              }
            />
          </Section>
        );

      case 'components':
        return (
          <>
            <Section title="按钮" desc="默认 32px，紧凑 28px；每屏只留一个 primary。">
              <div className="v2-lab__row">
                <Button variant="primary" icon="plus">
                  主操作
                </Button>
                <Button>次操作</Button>
                <Button variant="ghost">幽灵</Button>
                <Button variant="ghost-danger" icon="trash">
                  危险幽灵
                </Button>
                <Button variant="danger" icon="trash">
                  危险
                </Button>
                <Button loading>加载中</Button>
                <Button disabled>禁用</Button>
                <Button size="sm" variant="ghost" icon="copy" onClick={() => void copyWithToast('10.126.126.10', '地址')}>
                  复制
                </Button>
              </div>
            </Section>

            <Section title="状态" desc="状态颜色永远配文字或图标，不单独用颜色传达。">
              <div className="v2-lab__row">
                <Badge tone="success" dot>
                  运行中
                </Badge>
                <Badge tone="warning" dot>
                  中转
                </Badge>
                <Badge tone="danger" dot>
                  故障
                </Badge>
                <Badge tone="accent" dot>
                  选中
                </Badge>
                <Badge>未知</Badge>
                <StatusDot tone="success" label="健康" />
              </div>
            </Section>

            <Section title="表单" desc="可见 label、字段级错误、22px 开关轨道。">
              <div className="v2-lab__stack">
                <FormField label="实例名称" required hint="例如 home-lan" error={formError}>
                  <Input
                    value={formName}
                    onChange={(event) => {
                      setFormName(event.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="home-lan"
                  />
                </FormField>
                <FormField label="组网模式" hint="TUN 需要管理员权限；代理与中转不需要。">
                  <Select defaultValue="tun">
                    <option value="tun">TUN 组网</option>
                    <option value="proxy">无 TUN 代理</option>
                    <option value="relay">仅中转</option>
                  </Select>
                </FormField>
                <FormField label="服务器地址" hint="每行一个；Phase 1 会从地址簿多选。">
                  <Textarea rows={2} placeholder={'tcp://server:11010'} />
                </FormField>
                <div className="v2-lab__row">
                  <Segmented
                    options={MODE_OPTIONS}
                    value={mode}
                    onChange={setMode}
                    ariaLabel="组网模式"
                  />
                </div>
                <Switch
                  checked={autoStart}
                  onChange={setAutoStart}
                  label="创建后立即启动"
                  description="会先跑前置检查（内核 / 密钥 / 端口 / 地址冲突）。"
                />
                <Checkbox checked={checked} onChange={setChecked} label="记住这个选择" />
                <div className="v2-lab__row">
                  <Button
                    variant="primary"
                    onClick={() => {
                      if (!formName.trim()) {
                        setFormError('请填写实例名称');
                        return;
                      }
                      setFormError('');
                      toast.push({ title: '校验通过（Demo）', tone: 'success' });
                    }}
                  >
                    提交
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setFormName('');
                      setFormError('');
                    }}
                  >
                    重置
                  </Button>
                </div>
              </div>
            </Section>

            <Section title="浮层与反馈" desc="Dialog 自带焦点陷阱、Esc、焦点恢复；Drawer 用于上下文详情。">
              <div className="v2-lab__row">
                <Button onClick={() => setCreateOpen(true)}>打开 Dialog</Button>
                <Button onClick={() => setDemoConfirmOpen(true)}>打开确认框</Button>
                <Button onClick={() => setSelected(INSTANCES[0])}>打开 Inspector</Button>
                <Button onClick={() => setActivityOpen(true)}>打开 Drawer</Button>
                <Button
                  onClick={() =>
                    toast.push({
                      title: '操作成功',
                      description: 'Toast 4 秒后自动消失。',
                      tone: 'success',
                    })
                  }
                >
                  成功 Toast
                </Button>
                <Button
                  onClick={() =>
                    toast.push({
                      title: '检查更新失败',
                      description: '网络不可达；错误 Toast 不会自动消失。',
                      tone: 'error',
                      action: {
                        label: '重试',
                        onClick: () => toast.push({ title: '正在重试…', tone: 'info' }),
                      },
                    })
                  }
                >
                  错误 Toast
                </Button>
              </div>
            </Section>

            <Section title="空态与加载" desc="空态给下一步；加载态给明确动作。">
              <div className="v2-lab__grid v2-lab__grid--cards">
                <EmptyState
                  title="还没有服务"
                  description="把常用入口存成书签，进网后一键打开。"
                  icon="components"
                  action={
                    <Button size="sm" variant="primary">
                      新建服务
                    </Button>
                  }
                />
                <LoadingState label="正在读取实例总览…" />
              </div>
            </Section>

            <Section title="颜色 token" desc="所有颜色只从 token 取；新增颜色先实测 4.5:1。">
              <div className="v2-lab__swatches">
                {SWATCHES.map(([label, token]) => (
                  <span key={token} className="v2-swatch">
                    <i style={{ background: `var(${token})` }} aria-hidden="true" />
                    {label}
                  </span>
                ))}
              </div>
            </Section>
          </>
        );

      default:
        return null;
    }
  };

  const inspector = selected ? (
    <>
      <div className="v2-inspector__head">
        <span className="v2-inspector__title">{selected.name}</span>
        <IconButton
          size="sm"
          variant="ghost"
          label="关闭详情"
          icon="x"
          onClick={() => setSelected(null)}
        />
      </div>
      <div className="v2-inspector__body">
        <Badge tone={STATE_META[selected.state].tone} dot>
          {STATE_META[selected.state].label}
        </Badge>
        <dl className="v2-lab__kv">
          <dt>网络</dt>
          <dd>{selected.network}</dd>
          <dt>虚拟 IP</dt>
          <dd className="v2-mono">{selected.ip}</dd>
          <dt>延迟</dt>
          <dd className="v2-mono">
            {selected.latency == null ? '—' : `${selected.latency} ms`}
          </dd>
          <dt>吞吐</dt>
          <dd className="v2-mono">{selected.rate}</dd>
        </dl>
        <div className="v2-lab__row">
          <Button
            variant="primary"
            icon="play"
            onClick={() =>
              toast.push({ title: `已启动 ${selected.name}（Demo）`, tone: 'success' })
            }
          >
            启动
          </Button>
          <Button
            variant="ghost"
            icon="copy"
            onClick={() => void copyWithToast(selected.name, '名称')}
          >
            复制名称
          </Button>
        </div>
        <p className="v2-lab__muted">
          Phase 1 会把本机信息、路由、日志拆成实例工作台标签页；窄窗下 Inspector 直接变抽屉。
        </p>
      </div>
    </>
  ) : undefined;

  return (
    <>
      <Shell
        groups={NAV_GROUPS}
        active={active}
        onNavigate={(id) => navigate(`/lab/${id}`)}
        breadcrumbs={CRUMBS[active]}
        title={TITLES[active]}
        meta={active === 'overview' ? '3 张网络 · 5 个实例' : 'Phase 0 · 基础层验证'}
        actions={renderActions()}
        onCommand={() => setPaletteOpen(true)}
        health={{
          tone: 'warn',
          label: '3/5 运行 · 1 异常',
          onClick: () =>
            toast.push({
              title: '1 个实例需处理',
              description: 'game-relay：端口 11010 被占用。',
              tone: 'warning',
            }),
        }}
        unread={2}
        onNotifications={() => setActivityOpen(true)}
        theme={theme}
        onThemeChange={onThemeChange}
        extraTopbar={
          <Button
            size="sm"
            variant="ghost"
            icon="arrowLeft"
            onClick={() => {
              window.location.hash = '#/legacy';
            }}
          >
            返回旧界面
          </Button>
        }
        status={{
          left: '最近事件 22:45 home-lan 已启动',
          center: '数据刷新于 2 秒前',
          right: '↑ 11.2 kB/s · ↓ 42.6 kB/s',
        }}
        inspector={inspector}
        onInspectorClose={() => setSelected(null)}
      >
        {renderSection()}
      </Shell>

      <Dialog
        open={createOpen}
        onClose={requestCreateClose}
        title="新建实例"
        description="Phase 0 演示 Dialog、焦点陷阱、未保存拦截与 Toast。"
        dismissible={!createBusy}
        initialFocusRef={nameRef}
        footer={
          <>
            <Button variant="ghost" onClick={requestCreateClose} disabled={createBusy}>
              取消
            </Button>
            <Button variant="primary" loading={createBusy} onClick={saveCreate}>
              创建
            </Button>
          </>
        }
      >
        <FormField label="实例名称" required hint="例如 home-lan" error={createError}>
          <Input
            ref={nameRef}
            value={createName}
            onChange={(event) => {
              setCreateName(event.target.value);
              if (createError) setCreateError('');
            }}
            placeholder="home-lan"
          />
        </FormField>
        <FormField label="网络密钥" hint="Phase 1 会加显示/隐藏；当前只验证表单结构。">
          <Input
            type="password"
            value={createSecret}
            onChange={(event) => setCreateSecret(event.target.value)}
            placeholder="网络密钥"
          />
        </FormField>
        <Segmented
          options={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
          ariaLabel="组网模式"
          block
        />
        <Switch
          checked={createStart}
          onChange={setCreateStart}
          label="创建后立即启动"
          description="会先跑前置检查（内核 / 密钥 / 端口 / 地址冲突）。"
        />
      </Dialog>

      <ConfirmDialog
        open={discardOpen}
        title="放弃未保存的修改？"
        description="当前表单有未保存内容，关闭后会丢失。"
        confirmLabel="放弃修改"
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => {
          setDiscardOpen(false);
          closeCreate();
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={`删除实例「${deleteTarget?.name ?? ''}」？`}
        description="Phase 0 只演示确认框；Phase 1 接真实删除流程。"
        confirmLabel="删除"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          const name = deleteTarget?.name;
          setDeleteTarget(null);
          if (name) {
            toast.push({
              title: '已删除（Demo）',
              description: `「${name}」不会真的从仓库数据中移除。`,
              tone: 'info',
            });
          }
        }}
      />

      <ConfirmDialog
        open={demoConfirmOpen}
        title="删除示例实例？"
        description="这是组件库里的确认框演示，不会真的删除数据。"
        onCancel={() => setDemoConfirmOpen(false)}
        onConfirm={() => {
          setDemoConfirmOpen(false);
          toast.push({ title: '已确认（Demo）', tone: 'success' });
        }}
      />

      <Drawer
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
        title="活动"
        description="Phase 3 会把事件中心做成常驻抽屉。"
        footer={
          <Button
            variant="ghost"
            onClick={() => toast.push({ title: '清理将在 Phase 3 接入', tone: 'info' })}
          >
            清理失效事件
          </Button>
        }
      >
        <div className="v2-lab__stack">
          {EVENTS.map((event) => (
            <div key={event.id} className="v2-lab__row">
              <Badge tone={event.level === 'error' ? 'danger' : 'warning'} dot>
                {event.time}
              </Badge>
              <span className="v2-lab__muted">{event.text}</span>
            </div>
          ))}
        </div>
      </Drawer>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={commands}
      />
    </>
  );
}