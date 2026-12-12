import { useEffect, useMemo, useState } from 'react';

import { api, errorText } from '../api';
import type {
  AdvancedFlags,
  CreateInstanceInput,
  InstanceKind,
  InstanceView,
  KernelView,
  ServerView,
  UpdateInstanceInput,
} from '../types';
import { defaultAdvanced } from '../types';
import { decodeShare, isShareLink } from '../share';
import { AdvancedFields } from './AdvancedFields';

interface Props {
  /** `null` = 新建；有值 = 编辑该实例。 */
  instance: InstanceView | null;
  onClose: () => void;
  /** 创建 / 更新成功后回调（返回值是完整的 InstanceView）。 */
  onSaved: (view: InstanceView, opts?: { start?: boolean }) => void;
}

interface FormState {
  name: string;
  networkName: string;
  secret: string;
  /** 组网模式：tun=虚拟网卡（要管理员）/ proxy=无 TUN SOCKS5 / relay=仅中转。 */
  kind: InstanceKind;
  socks5Port: string;
  ipv4: string;
  dhcp: boolean;
  /** 留空 = 承全局默认；否则必须是已安装内核版本。 */
  kernelVersion: string;
  tcp: string;
  udp: string;
  wg: string;
  ws: boolean;
  peers: string;
  proxyNetworks: string;
  advanced: AdvancedFlags;
}

function emptyForm(): FormState {
  return {
    name: '',
    networkName: '',
    secret: '',
    kind: 'tun',
    socks5Port: '1080',
    ipv4: '',
    // 默认 DHCP 自动分配：用户只填名字和服务器就能组网
    dhcp: true,
    kernelVersion: '',
    tcp: '11010',
    udp: '11010',
    wg: '0',
    ws: false,
    peers: '',
    proxyNetworks: '',
    advanced: defaultAdvanced(),
  };
}

function formFromInstance(v: InstanceView): FormState {
  return {
    name: v.name,
    networkName: v.network_name,
    secret: '', // 编辑时不回显密钥；留空 = 不轮换
    kind: v.kind,
    socks5Port: String(v.socks5_port ?? 1080),
    ipv4: v.ipv4 ?? '',
    dhcp: v.dhcp,
    kernelVersion: v.kernel_version ?? '',
    tcp: String(v.listeners.tcp),
    udp: String(v.listeners.udp),
    wg: String(v.listeners.wg),
    ws: v.listeners.ws,
    peers: v.peers.map((p) => p.uri).join('\n'),
    proxyNetworks: v.proxy_networks.map((p) => p.cidr).join('\n'),
    advanced: { ...defaultAdvanced(), ...(v.advanced ?? {}) },
  };
}

function parseLines(text: string): string[] {
  return text
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function parsePort(s: string, fallback: number): number {
  const n = Number(s.trim());
  return Number.isInteger(n) && n >= 0 && n <= 65535 ? n : fallback;
}

/** 粘贴 `bin://` 分享链接并填入表单。 */
function ShareImport({ onApply }: { onApply: (p: ReturnType<typeof decodeShare>) => void }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <div className="share-import">
      <div className="dim small">粘贴分享链接（bin://）快速填入</div>
      <div className="share-import-row">
        <input
          className="mono"
          placeholder="bin://… 或 bineasytier://…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="button"
          disabled={!text.trim()}
          onClick={() => {
            try {
              if (!isShareLink(text)) {
                setMsg('不是 bin:// 链接');
                return;
              }
              onApply(decodeShare(text));
              setMsg('已填入');
            } catch (e) {
              setMsg(e instanceof Error ? e.message : '解析失败');
            }
          }}
        >
          填入
        </button>
      </div>
      {msg && <div className="dim small">{msg}</div>}
    </div>
  );
}

/** 四步向导的步骤名。编辑态不走向导（默认配置已经存在，逐字段改更直接）。 */
const STEPS = ['基础', '网络', '传输', '确认'] as const;

/** 新建前的场景选择：先问「你要做什么」，再决定表单默认值与起始步骤。 */
type Scenario = 'join' | 'create' | 'server' | 'proxy';

const SCENARIOS: {
  id: Scenario;
  glyph: string;
  title: string;
  desc: string;
  hint: string;
}[] = [
  {
    id: 'join',
    glyph: '↪',
    title: '加入已有网络',
    desc: '朋友发来一条 bin:// 链接，粘贴即可入网。',
    hint: '推荐先选这个',
  },
  {
    id: 'create',
    glyph: '＋',
    title: '创建新网络',
    desc: '当第一台节点：定好网络名与密钥，再让其他人加入。',
    hint: '',
  },
  {
    id: 'server',
    glyph: '◎',
    title: '连接服务器节点',
    desc: '已有公网服务器 / 中转节点，填地址后通过 TUN 组网。',
    hint: '',
  },
  {
    id: 'proxy',
    glyph: '◌',
    title: '仅开 SOCKS5 代理',
    desc: '不创建虚拟网卡、不需要管理员；本机应用走代理进虚拟网。',
    hint: '免提权',
  },
];

/** 与默认值不同的高级项数量——确认页用它回答「我到底改了什么」。 */
function advancedDiffCount(a: AdvancedFlags): number {
  const base = defaultAdvanced();
  return (Object.keys(base) as (keyof AdvancedFlags)[]).filter((k) => a[k] !== base[k]).length;
}

/**
 * 新建 / 编辑实例。
 *
 * 关键约定：
 * - 新建走**四步向导**：一次只看一类决策（我是谁 → 连到哪 → 怎么连 → 核对）。
 *   初版把 14 个字段堆在一屏，用户必须先读懂 TCP/UDP/WS 才能填第一格。
 * - 编辑仍是单页表单：改一个字段要翻四步是反人类。
 * - 密钥只进不出：编辑态留空表示「不轮换」，绝不回显；
 * - peers / 代理网段是**整体替换**（后端语义），文本框按行输入；
 * - 运行中禁止改网络标识类字段（后端会拒，这里提前禁用并提示）。
 */
export function InstanceDialog({ instance, onClose, onSaved }: Props) {
  const editing = instance !== null;
  const running = instance?.status.state === 'running';
  const [form, setForm] = useState<FormState>(() =>
    instance ? formFromInstance(instance) : emptyForm(),
  );
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [touchedNet, setTouchedNet] = useState(editing);
  const [advOpen, setAdvOpen] = useState(false);
  const [step, setStep] = useState(0);
  /** 新建时的场景；`null` = 还在选场景。编辑态恒为 null 且不展示。 */
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const [startAfter, setStartAfter] = useState(true);
  const [installedKernels, setInstalledKernels] = useState<KernelView[]>([]);
  /** 服务器节点地址簿（顶栏「服务器」页维护），供 peers 下拉快选。 */
  const [servers, setServers] = useState<ServerView[]>([]);

  // 核列表：编辑/新建都要选版本，静默失败即可（下拉退化成「默认」）。
  useEffect(() => {
    let alive = true;
    void api
      .kernels()
      .then((list) => {
        if (alive) setInstalledKernels(list);
      })
      .catch(() => {
        if (alive) setInstalledKernels([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  // 服务器地址簿：peers 下拉用，静默失败（退化成手填，和旧行为一致）。
  useEffect(() => {
    let alive = true;
    void api
      .listServers()
      .then((list) => {
        if (alive) setServers(list);
      })
      .catch(() => {
        if (alive) setServers([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  // 新建时 networkName 默认跟随 name；用户自己改过 networkName 脱钩。
  useEffect(() => {
    if (editing || touchedNet) return;
    setForm((f) => (f.networkName === f.name ? f : { ...f, networkName: f.name }));
  }, [form.name, editing, touchedNet]);

  const nameOk = form.name.trim().length > 0;
  const secretOk = editing || form.secret.trim().length > 0;
  const canSave = nameOk && secretOk && !busy;

  const peersPreview = useMemo(() => parseLines(form.peers), [form.peers]);
  const proxyPreview = useMemo(() => parseLines(form.proxyNetworks), [form.proxyNetworks]);
  const kind = form.kind;

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  /**
   * 选场景 = 把「最常用的一组默认值」填好，并直接跳到最相关的一步。
   *
   * 只改与场景相关的字段，名称/密钥留给用户填；重复选择场景会重置成
   * 该场景的干净默认值，避免上一场景的端口/模式残留。
   */
  const applyScenario = (s: Scenario) => {
    const firstServer = servers[0]?.addr ?? '';
    setScenario(s);
    setErr(null);
    if (s === 'join') {
      setForm({ ...emptyForm(), kind: 'tun', dhcp: true, peers: '' });
      setTouchedNet(false);
      setStep(0);
      return;
    }
    if (s === 'create') {
      setForm({ ...emptyForm(), kind: 'tun', dhcp: true, peers: '' });
      setTouchedNet(false);
      setStep(0);
      return;
    }
    if (s === 'server') {
      setForm({ ...emptyForm(), kind: 'tun', dhcp: true, peers: firstServer });
      setTouchedNet(false);
      // 名称与密钥在第一步，跳过去会留下一个无法提交的表单。
      // 服务器地址已经预填，用户在第二步核对即可。
      setStep(0);
      return;
    }
    setForm({
      ...emptyForm(),
      kind: 'proxy',
      dhcp: true,
      socks5Port: '1080',
      peers: firstServer,
    });
    setTouchedNet(false);
    setStep(0);
  };

  async function submit() {
    if (!canSave) return;
    setBusy(true);
    setErr(null);
    try {
      const listeners = {
        tcp: parsePort(form.tcp, 11010),
        udp: parsePort(form.udp, 11010),
        wg: parsePort(form.wg, 0),
        ws: form.ws,
      };
      const peers = parseLines(form.peers);
      const proxyNetworks = parseLines(form.proxyNetworks);
      const advanced = form.advanced;

      // proxy 的 SOCKS5 端口；非 proxy 传 0 = 后端清除。
      const socks5Port = kind === 'proxy' ? parsePort(form.socks5Port, 1080) : 0;
      const wantsAddr = (kind === 'tun' || kind === 'proxy') && !form.dhcp;

      if (editing && instance) {
        const patch: UpdateInstanceInput = {
          name: form.name.trim(),
          networkName: form.networkName.trim() || form.name.trim(),
          kind,
          // relay 必须清空 ipv4；DHCP 模式不写死地址
          ipv4: wantsAddr ? form.ipv4.trim() : '',
          dhcp: kind !== 'relay' && form.dhcp,
          socks5Port,
          kernelVersion: form.kernelVersion.trim() || undefined,
          listeners,
          peers,
          proxyNetworks,
          advanced,
        };
        const secret = form.secret.trim();
        if (secret) patch.secret = secret;
        onSaved(await api.update(instance.id, patch));
      } else {
        const input: CreateInstanceInput = {
          name: form.name.trim(),
          networkName: form.networkName.trim() || form.name.trim(),
          secret: form.secret.trim(),
          kind,
          ipv4: wantsAddr ? form.ipv4.trim() || undefined : undefined,
          dhcp: kind !== 'relay' && form.dhcp,
          socks5Port,
          kernelVersion: form.kernelVersion.trim() || undefined,
          listeners,
          peers,
          proxyNetworks,
          advanced,
        };
        onSaved(await api.create(input), { start: startAfter });
      }
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  // 第 0 步没过就不放行：名称/密钥是后端必填，早卡住比提交后报 E2xxx 好。
  const stepOk = step === 0 ? nameOk && secretOk : true;
  const lastStep = step === STEPS.length - 1;

  const fieldName = (
    <label className="field" key="name">
      <span>名称 *</span>
      <input
        value={form.name}
        onChange={(e) => set('name', e.target.value)}
        placeholder="home-lan"
        autoFocus
      />
    </label>
  );

  const fieldNetName = (
    <label className="field" key="netname">
      <span>network_name</span>
      <input
        value={form.networkName}
        onChange={(e) => {
          setTouchedNet(true);
          set('networkName', e.target.value);
        }}
        placeholder="默认与名称相同"
      />
      <span className="dim small">
        同一网络名 + 同一密钥的节点才能互相发现；不同名就是两张网。
      </span>
    </label>
  );

  const fieldSecret = (
    <label className="field field-wide" key="secret">
      <span>密钥 {editing ? '（留空不轮换）' : '*'}</span>
      <input
        type="password"
        value={form.secret}
        onChange={(e) => set('secret', e.target.value)}
        placeholder={editing ? '不修改' : '网络密钥'}
        autoComplete="new-password"
      />
      <span className="dim small">
        {editing ? '留空表示保持原密钥不变' : '与其它节点约定同一个字符串，长度不限'}
      </span>
    </label>
  );

  const fieldKernel = (
    <label className="field" key="kernelVersion">
      <span>内核版本</span>
      <select
        value={form.kernelVersion}
        onChange={(e) => set('kernelVersion', e.target.value)}
      >
        {editing ? (
          // 编辑态：只列已装内核，当前值必在其中；不给「空」——那会变成「不改」。
          installedKernels.map((k) => (
            <option key={k.version} value={k.version}>
              {k.version}
              {k.is_stable ? '（stable）' : `（${k.channel}）`}
            </option>
          ))
        ) : (
          <>
            <option value="">默认（随全局）</option>
            {installedKernels.map((k) => (
              <option key={k.version} value={k.version}>
                {k.version}
                {k.is_stable ? '（stable）' : `（${k.channel}）`}
              </option>
            ))}
          </>
        )}
      </select>
      <span className="dim small">
        切换后下次启动生效；只列本机已安装的内核
      </span>
    </label>
  );

  const fieldAddr = (
    <label className="field" key="addr">
      <span>虚拟地址</span>
      <div className="seg">
        <button
          type="button"
          className={form.dhcp ? 'is-on' : 'ghost'}
          onClick={() => set('dhcp', true)}
        >
          自动分配（DHCP）
        </button>
        <button
          type="button"
          className={!form.dhcp ? 'is-on' : 'ghost'}
          onClick={() => set('dhcp', false)}
        >
          手动指定
        </button>
      </div>
      <span className="dim small">
        {form.dhcp
          ? '由网络内已有节点分配地址，适合第一次加入'
          : '固定地址便于写进路由与防火墙规则'}
      </span>
    </label>
  );

  const fieldStaticIp = (!form.dhcp || kind === 'relay') && (
    <label className="field" key="static">
      <span>静态 IPv4</span>
      <input
        value={form.ipv4}
        onChange={(e) => set('ipv4', e.target.value)}
        placeholder={
          kind === 'relay'
            ? '仅中转不填虚拟地址'
            : '10.144.144.2（本机在虚拟网里的身份）'
        }
        className="mono"
      />
    </label>
  );

  // proxy 模式专属：本机 SOCKS5 监听端口（免管理员，流量经此端口进虚拟网）。
  const fieldSocks5 = kind === 'proxy' && (
    <label className="field" key="socks5">
      <span>SOCKS5 端口</span>
      <input
        value={form.socks5Port}
        onChange={(e) => set('socks5Port', e.target.value.replace(/\D/g, ''))}
        placeholder="1080"
        className="mono"
        inputMode="numeric"
      />
      <span className="dim small">
        本机应用把代理指向 127.0.0.1:{form.socks5Port.trim() || '1080'} 即可进虚拟网；
        免管理员权限，但 ping / 无法配代理的软件不通
      </span>
    </label>
  );

  const fieldKind = (
    <label className="field field-wide" key="kind">
      <span>组网模式</span>
      <div className="seg seg-view seg-kind" role="radiogroup" aria-label="组网模式">
        <button
          type="button"
          className={kind === 'tun' ? 'is-on' : ''}
          onClick={() => set('kind', 'tun')}
        >
          TUN 组网
        </button>
        <button
          type="button"
          className={kind === 'proxy' ? 'is-on' : ''}
          onClick={() => set('kind', 'proxy')}
        >
          无 TUN 代理
        </button>
        <button
          type="button"
          className={kind === 'relay' ? 'is-on' : ''}
          onClick={() => set('kind', 'relay')}
        >
          仅中转
        </button>
      </div>
      <span className="dim small">
        {kind === 'tun'
          ? '创建虚拟网卡，任何软件都能直连虚拟网；需要管理员权限'
          : kind === 'proxy'
            ? '免管理员：应用经本机 SOCKS5 端口进虚拟网；ping / 游戏等不通'
            : '免管理员：不进虚拟网，只给其他节点做转发'}
      </span>
    </label>
  );

  const fieldPeers = (
    <label className="field" key="peers">
      <span>服务器地址（每行一个）</span>
      <textarea
        rows={3}
        value={form.peers}
        onChange={(e) => set('peers', e.target.value)}
        placeholder={'tcp://your-server.example:11010\ntcp://10.0.0.1:11010'}
        className="mono"
      />
      {servers.length > 1 && (
        <button
          type="button"
          className="ghost small server-insert-all"
          onClick={() => {
            const lines = form.peers.split('\n').map((l) => l.trim()).filter(Boolean);
            for (const s of servers) {
              if (!lines.includes(s.addr)) lines.push(s.addr);
            }
            set('peers', lines.join('\n'));
          }}
        >
          插入全部地址（{servers.length}）
        </button>
      )}
      {servers.length > 0 && (
        <select
          value=""
          className="server-picker"
          onChange={(e) => {
            const picked = servers.find((s) => s.id === e.target.value);
            if (!picked) return;
            const lines = form.peers.split('\n').map((l) => l.trim()).filter(Boolean);
            if (!lines.includes(picked.addr)) {
              set('peers', [...lines, picked.addr].join('\n'));
            }
          }}
        >
          <option value="" disabled>
            ＋ 从服务器列表插入（已保存 {servers.length} 个）
          </option>
          {servers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {s.addr}
            </option>
          ))}
        </select>
      )}
      <span className="dim small">
        {peersPreview.length > 0
          ? `将连接 ${peersPreview.length} 个服务器`
          : '填 EasyTier 服务器或中转节点，可留空'}
        {servers.length === 0 && '；常用地址可在顶栏「服务器」里保存'}
      </span>
    </label>
  );

  const fieldProxy = (
    <label className="field" key="proxy">
      <span>代理网段（每行一个 CIDR）</span>
      <textarea
        rows={2}
        value={form.proxyNetworks}
        onChange={(e) => set('proxyNetworks', e.target.value)}
        placeholder="192.168.1.0/24"
        className="mono"
      />
    </label>
  );

  const fieldPorts = (
    <div className="form-grid" key="ports">
      <label className="field">
        <span>TCP 监听</span>
        <input value={form.tcp} onChange={(e) => set('tcp', e.target.value)} className="mono" />
      </label>
      <label className="field">
        <span>UDP 监听</span>
        <input value={form.udp} onChange={(e) => set('udp', e.target.value)} className="mono" />
      </label>
      <label className="field">
        <span>WireGuard（0=关）</span>
        <input value={form.wg} onChange={(e) => set('wg', e.target.value)} className="mono" />
      </label>
      <label className="field field-check">
        <input type="checkbox" checked={form.ws} onChange={(e) => set('ws', e.target.checked)} />
        <span>WebSocket 监听</span>
      </label>
    </div>
  );

  const fieldToggles = (
    <div className="form-grid" key="toggles">
      <label className="field field-check">
        <input
          type="checkbox"
          checked={form.advanced.latency_first}
          onChange={(e) => set('advanced', { ...form.advanced, latency_first: e.target.checked })}
        />
        <span>低延迟优先</span>
      </label>
      <label className="field field-check">
        <input
          type="checkbox"
          checked={form.advanced.private_mode}
          onChange={(e) => set('advanced', { ...form.advanced, private_mode: e.target.checked })}
        />
        <span>私有模式</span>
      </label>
    </div>
  );

  const advToggle = (
    <div className="adv-toggle-row" key="adv">
      <button type="button" className="ghost" onClick={() => setAdvOpen((v) => !v)}>
        {advOpen ? '收起高级设置 ↑' : '更多高级设置 ↓'}
      </button>
      <span className="dim small">传输 / P2P / 性能 / 网络服务 / 安全</span>
    </div>
  );

  /** 先选场景：四张卡片各回答一种「我要做什么」。 */
  function renderScenarioPicker() {
    return (
      <div className="scenario-picker">
        <p className="scenario-lead">
          你这次想做什么？选一个，下面只填这个场景真正需要的字段。
        </p>
        <div className="scenario-grid">
          {SCENARIOS.map((s) => (
            <button
              type="button"
              key={s.id}
              className="scenario-card"
              onClick={() => applyScenario(s.id)}
            >
              <span className="scenario-glyph" aria-hidden>
                {s.glyph}
              </span>
              <span className="scenario-body">
                <span className="scenario-title">
                  {s.title}
                  {s.hint && <em className="scenario-hint">{s.hint}</em>}
                </span>
                <span className="scenario-desc">{s.desc}</span>
              </span>
            </button>
          ))}
        </div>
        <p className="dim small scenario-foot">
          不确定选哪个？第一次用就选「加入已有网络」，把对方发来的链接粘贴进来即可。
        </p>
      </div>
    );
  }

  /** 逐步渲染：每步只放这一类决策需要的字段。 */
  function renderStep() {
    if (step === 0) {
      return (
        <>
          {scenario === 'join' && (
            <>
              <div className="scenario-tip">
                把朋友发来的 <span className="mono">bin://</span> 链接粘到下面，名称、网络名、
                服务器会自动填好；链接不含密钥时再向对方要密钥。
              </div>
              <ShareImport
                onApply={(p) => {
                  setForm((f) => ({
                    ...f,
                    name: p.name || f.name,
                    networkName: p.network_name || p.name || f.networkName,
                    secret: p.secret ?? f.secret,
                    ipv4: p.ipv4 ?? '',
                    dhcp: p.dhcp ?? true,
                    tcp: String(p.listeners?.tcp ?? 11010),
                    udp: String(p.listeners?.udp ?? 11010),
                    wg: String(p.listeners?.wg ?? 0),
                    ws: !!p.listeners?.ws,
                    peers: (p.peers ?? []).join('\n'),
                    proxyNetworks: (p.proxy_networks ?? []).join('\n'),
                  }));
                  setTouchedNet(true);
                }}
              />
            </>
          )}
          {scenario === 'server' && (
            <div className="scenario-tip">
              先给实例起个名字并填好网络密钥；服务器地址已从地址簿预填，下一步核对即可。
            </div>
          )}
          {scenario === 'proxy' && (
            <div className="scenario-tip">
              免提权模式：先填名称和网络密钥，下一步确认 SOCKS5 端口与服务器地址。
            </div>
          )}
          <div className="form-grid">
            {fieldName}
            {fieldNetName}
            {fieldSecret}
            {fieldKernel}
          </div>
        </>
      );
    }
    if (step === 1) {
      return (
        <>
          <div className="form-grid">
            {fieldAddr}
            {fieldStaticIp}
            {fieldKind}
            {fieldSocks5}
          </div>
          {fieldPeers}
          {fieldProxy}
        </>
      );
    }
    if (step === 2) {
      return (
        <>
          {fieldPorts}
          {fieldToggles}
          {advToggle}
          {advOpen && (
            <AdvancedFields value={form.advanced} onChange={(next) => set('advanced', next)} />
          )}
        </>
      );
    }
    return (
      <div className="wizard-review">
        <dl className="kv">
          <dt>名称</dt>
          <dd className="mono">{form.name.trim() || '—'}</dd>
          <dt>网络名</dt>
          <dd className="mono">{form.networkName.trim() || form.name.trim() || '—'}</dd>
          <dt>密钥</dt>
          <dd>{form.secret.trim() ? '已设置（不回显）' : '未设置'}</dd>
          <dt>内核</dt>
          <dd className="mono">{form.kernelVersion.trim() || '默认（随全局）'}</dd>
          <dt>组网</dt>
          <dd>
            {kind === 'tun' ? 'TUN 组网' : kind === 'proxy' ? '无 TUN 代理' : '仅中转'}
            <span className="dim small">
              {kind === 'tun'
                ? form.dhcp
                  ? ' · DHCP 自动分配地址'
                  : ` · 固定 ${form.ipv4.trim() || '未填（将退化为仅中转）'}`
                : kind === 'proxy'
                  ? ` · SOCKS5 127.0.0.1:${form.socks5Port.trim() || '1080'} · 免管理员`
                  : ' · 不创建虚拟网卡'}
            </span>
          </dd>
          <dt>服务器</dt>
          <dd className="mono">
            {peersPreview.length > 0 ? peersPreview.join('  ') : '未填（只能等别人连进来）'}
          </dd>
          <dt>代理网段</dt>
          <dd className="mono">
            {proxyPreview.length > 0 ? proxyPreview.join('  ') : '无'}
          </dd>
          <dt>监听</dt>
          <dd className="mono">
            TCP {parsePort(form.tcp, 11010)} · UDP {parsePort(form.udp, 11010)}
            {parsePort(form.wg, 0) > 0 ? ` · WG ${parsePort(form.wg, 0)}` : ''}
            {form.ws ? ' · WS' : ''}
          </dd>
          <dt>高级</dt>
          <dd className="dim">
            {advancedDiffCount(form.advanced) === 0
              ? '全部默认值'
              : `${advancedDiffCount(form.advanced)} 项已调整（详见高级设置）`}
          </dd>
        </dl>
        <label className="field field-check wizard-start">
          <input
            type="checkbox"
            checked={startAfter}
            onChange={(e) => setStartAfter(e.target.checked)}
          />
          <span>
            创建后立即启动
            <span className="dim small">
              {' '}
              会先跑一遍前置检查（内核 / 密钥 / 端口 / 虚拟 IP 冲突）
            </span>
          </span>
        </label>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        // 向导要横向放四步 + 两列字段，560px 会把 textarea 和分段控件挤成两条缝。
        className={editing ? 'modal' : 'modal modal-wide'}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !busy) onClose();
        }}
      >
        <header className="modal-head">
          <h2>{editing ? `编辑 ${instance!.name}` : '新建实例'}</h2>
          {!editing && (
            <span className="dim small wizard-progress">
              {scenario === null
                ? '先选场景'
                : `${SCENARIOS.find((s) => s.id === scenario)?.title ?? ''} · 第 ${step + 1} / ${STEPS.length} 步`}
            </span>
          )}
          <div className="flex-1" />
          {!editing && scenario !== null && (
            <button
              className="ghost small"
              onClick={() => {
                setScenario(null);
                setStep(0);
                setErr(null);
              }}
              disabled={busy}
              title="回到场景选择（已填内容会在选择新场景后重置）"
            >
              重选场景
            </button>
          )}
          <button className="ghost small" onClick={onClose} disabled={busy}>
            关闭
          </button>
        </header>

        {!editing && scenario !== null && (
          <ol className="wizard-steps">
            {STEPS.map((label, i) => (
              <li
                key={label}
                className={
                  i === step ? 'is-current' : i < step ? 'is-done' : ''
                }
              >
                <button
                  type="button"
                  onClick={() => {
                    // 只允许回退到已完成的步骤：跳过必填项没有意义。
                    if (i < step) setStep(i);
                  }}
                  disabled={i >= step}
                >
                  <i>{i < step ? '✓' : i + 1}</i>
                  <span>{label}</span>
                </button>
              </li>
            ))}
          </ol>
        )}

        {running && (
          <div className="banner banner-info" style={{ margin: '0 16px' }}>
            实例运行中：网络标识（名称 / 密钥 / 监听端口）改动会在下次启动生效。
          </div>
        )}

        <div className="modal-body">
          {editing ? (
            <>
              <div className="form-grid">
                {fieldName}
                {fieldNetName}
                {fieldSecret}
                {fieldKernel}
                {fieldAddr}
                {fieldStaticIp}
                {fieldKind}
                {fieldSocks5}
              </div>
              {fieldPeers}
              {fieldProxy}
              {fieldPorts}
              {fieldToggles}
              {advToggle}
              {advOpen && (
                <AdvancedFields value={form.advanced} onChange={(next) => set('advanced', next)} />
              )}
            </>
          ) : scenario === null ? (
            renderScenarioPicker()
          ) : (
            renderStep()
          )}
        </div>

        {err && <div className="banner banner-error modal-err">{err}</div>}

        <footer className="modal-foot">
          <button className="ghost" onClick={onClose} disabled={busy}>
            取消
          </button>
          <div className="flex-1" />
          {!editing && scenario !== null && step > 0 && (
            <button className="ghost" onClick={() => setStep(step - 1)} disabled={busy}>
              上一步
            </button>
          )}
          {!editing && scenario === null ? null : editing || lastStep ? (
            <button onClick={submit} disabled={!canSave}>
              {busy ? '保存中…' : editing ? '保存修改' : startAfter ? '创建并启动' : '创建'}
            </button>
          ) : (
            <button onClick={() => setStep(step + 1)} disabled={!stepOk || busy}>
              下一步
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
