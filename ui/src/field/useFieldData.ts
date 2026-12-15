import { useCallback, useEffect, useMemo, useState } from 'react';

import { api, getBridge } from '../api';
import { useDashboard } from '../hooks/useDashboard';
import type { DashboardInstance, InstanceDetailView, NetworkView, TimelineEntry } from '../types';
import { buildDevices, buildHub, pickDefaultNetwork, type FieldDevice, type FieldHub } from './model';

export interface FieldDetailState {
  detail: InstanceDetailView | null;
  error: unknown;
  refresh: () => Promise<void>;
}

export function useFieldDetail(id: string | null, running: boolean): FieldDetailState {
  const [detail, setDetail] = useState<InstanceDetailView | null>(null);
  const [error, setError] = useState<unknown>(null);

  const pull = useCallback(async () => {
    if (!id) {
      setDetail(null);
      return;
    }
    try {
      const next = await api.detail(id);
      setDetail(next);
      setError(null);
    } catch (nextError) {
      setError(nextError);
    }
  }, [id]);

  useEffect(() => {
    let alive = true;
    setDetail(null);
    setError(null);
    if (!id) return () => { alive = false; };

    const read = async () => {
      if (!alive || document.visibilityState === 'hidden') return;
      try {
        const next = await api.detail(id);
        if (!alive) return;
        setDetail(next);
        setError(null);
      } catch (nextError) {
        if (alive) setError(nextError);
      }
    };

    void read();
    const timer = running ? window.setInterval(() => void read(), 1_500) : undefined;
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void read();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      alive = false;
      if (timer !== undefined) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [id, running]);

  return { detail, error, refresh: pull };
}

export interface FieldData {
  loading: boolean;
  error: unknown;
  demo: boolean;
  recentEvents: TimelineEntry[];
  networks: NetworkView[];
  network: NetworkView | null;
  currentKey: string | null;
  setCurrentKey: (key: string | null) => void;
  currentInstances: DashboardInstance[];
  allInstances: DashboardInstance[];
  primary: DashboardInstance | null;
  detail: InstanceDetailView | null;
  devices: FieldDevice[];
  hub: FieldHub;
  busy: boolean;
  busyInstanceId: string | null;
  toggleConnection: () => Promise<void>;
  startInstance: (id: string) => Promise<void>;
  stopInstance: (id: string) => Promise<void>;
  refreshAll: () => void;
  loadNetworks: () => Promise<void>;
}

export function useFieldData(): FieldData {
  const { view: dashboard, error: dashboardError, refresh: refreshDashboard } = useDashboard(true);
  const [networks, setNetworks] = useState<NetworkView[]>([]);
  const [networksError, setNetworksError] = useState<unknown>(null);
  const [networksLoaded, setNetworksLoaded] = useState(false);
  const [currentKey, setCurrentKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyInstanceId, setBusyInstanceId] = useState<string | null>(null);
  const [demo, setDemo] = useState(false);

  const loadNetworks = useCallback(async () => {
    try {
      const list = await api.networks();
      setNetworks(list);
      setNetworksError(null);
    } catch (nextError) {
      setNetworksError(nextError);
    } finally {
      setNetworksLoaded(true);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void loadNetworks();
    void getBridge()
      .then((bridge) => {
        if (alive) setDemo(bridge.demo);
      })
      .catch(() => {
        /* demo 标记不是关键路径 */
      });
    return () => {
      alive = false;
    };
  }, [loadNetworks]);

  useEffect(() => {
    setCurrentKey((previous) => {
      if (previous && networks.some((network) => network.key === previous)) return previous;
      return pickDefaultNetwork(networks);
    });
  }, [networks]);

  const network = networks.find((item) => item.key === currentKey) ?? null;

  const currentInstances = useMemo(() => {
    if (!network || !dashboard) return [];
    const ids = new Set(network.instance_ids);
    return dashboard.instances.filter((instance) => ids.has(instance.id));
  }, [dashboard, network]);

  const runningInstances = currentInstances.filter((instance) => instance.state === 'running');
  const primary = runningInstances[0] ?? currentInstances[0] ?? null;
  const { detail, error: detailError, refresh: refreshDetail } = useFieldDetail(
    primary?.id ?? null,
    primary?.state === 'running',
  );

  const devices = useMemo(
    () => buildDevices(detail, currentInstances, primary?.id ?? null),
    [detail, currentInstances, primary?.id],
  );

  const hub = useMemo(
    () => buildHub(network, currentInstances, devices, detail, primary),
    [network, currentInstances, devices, detail, primary],
  );

  const toggleConnection = useCallback(async () => {
    if (!primary || busy) return;
    setBusy(true);
    try {
      if (runningInstances.length > 0) {
        await Promise.all(runningInstances.map((instance) => api.stop(instance.id)));
      } else {
        await api.start(primary.id);
      }
      refreshDashboard();
      await loadNetworks();
      await refreshDetail();
    } finally {
      setBusy(false);
    }
  }, [busy, loadNetworks, primary, refreshDashboard, refreshDetail, runningInstances]);

  const startInstance = useCallback(
    async (id: string) => {
      setBusyInstanceId(id);
      try {
        await api.start(id);
        refreshDashboard();
        await loadNetworks();
        await refreshDetail();
      } finally {
        setBusyInstanceId(null);
      }
    },
    [loadNetworks, refreshDashboard, refreshDetail],
  );

  const stopInstance = useCallback(
    async (id: string) => {
      setBusyInstanceId(id);
      try {
        await api.stop(id);
        refreshDashboard();
        await loadNetworks();
        await refreshDetail();
      } finally {
        setBusyInstanceId(null);
      }
    },
    [loadNetworks, refreshDashboard, refreshDetail],
  );

  const refreshAll = useCallback(() => {
    refreshDashboard();
    void loadNetworks();
    void refreshDetail();
  }, [loadNetworks, refreshDashboard, refreshDetail]);

  return {
    loading: (!dashboard && !dashboardError) || !networksLoaded,
    error: dashboardError ?? networksError ?? ((networksLoaded && !dashboard) ? detailError : null),
    demo,
    recentEvents: dashboard?.recent ?? [],
    networks,
    network,
    currentKey,
    setCurrentKey,
    currentInstances,
    allInstances: dashboard?.instances ?? [],
    primary,
    detail,
    devices,
    hub,
    busy,
    busyInstanceId,
    toggleConnection,
    startInstance,
    stopInstance,
    refreshAll,
    loadNetworks,
  };
}