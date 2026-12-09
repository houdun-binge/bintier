import type { PeerSnapshot, TopologyDiff } from './types';

/**
 * 把增量 diff 合进本地 peer 表。
 *
 * 为什么要前端自己合：后端只发 diff（变化才发），不发全量——1Hz 全量推送在
 * 几百个 peer 的网络里会把 IPC 打满。合并规则必须与后端 `TopologyDiff::absorb`
 * 完全一致，否则会出现「后端说在线 3 个、界面只画出 2 个」。
 */
export function applyDiff(peers: PeerSnapshot[], diff: TopologyDiff): PeerSnapshot[] {
  const next = peers.slice();

  for (const snap of diff.upserts) {
    const i = next.findIndex((p) => p.key === snap.key);
    if (i >= 0) next[i] = snap;
    else next.push(snap);
  }

  const removed = new Set(diff.removed);
  // 先下线又上线：diff.upserts 里有的 key 不能删。
  for (const snap of diff.upserts) removed.delete(snap.key);

  return next.filter((p) => !removed.has(p.key));
}
