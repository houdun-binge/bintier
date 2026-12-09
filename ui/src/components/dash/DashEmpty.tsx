import { useEffect, useState } from 'react';

import { api } from '../../api';
import type { SystemView } from '../../types';

interface Props {
  system: SystemView | null;
  onOpenKernel: () => void;
  onCreate: () => void;
}

/**
 * 空态引导。
 *
 * 不用静态三步图：第 1 步的状态是**可查的**（`list_kernels`），查出来标绿，
 * 用户一眼知道卡在哪一步。空库时多一次调用完全可以接受。
 */
export function DashEmpty({ system, onOpenKernel, onCreate }: Props) {
  const [kernelCount, setKernelCount] = useState<number | null>(null);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const list = await api.kernels();
        if (alive) setKernelCount(list.length);
      } catch {
        if (alive) setKernelCount(0);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const hasKernel = (kernelCount ?? 0) > 0;
  const checking = kernelCount === null;

  return (
    <section className="dash-empty panel">
      <h1>把不同地方的设备接进同一个网络</h1>
      <p className="dim">
        三步就能组网。内核不随安装包分发，第一步先把它导进来（推荐 EasyTier{' '}
        {system?.default_kernel_version ?? '2.6.4'}）。
      </p>

      <ol className="steps">
        <li className={`step ${hasKernel ? 'is-done' : 'is-todo'}`}>
          <span className="step-no">{hasKernel ? '✓' : '1'}</span>
          <div className="step-body">
            <b>导入内核</b>
            <span className="dim">
              {checking
                ? '检查中…'
                : hasKernel
                  ? `已就绪：${kernelCount} 个版本`
                  : '还没有可用的 easytier-core / easytier-cli'}
            </span>
          </div>
          <button className={hasKernel ? 'ghost small' : 'small'} onClick={onOpenKernel}>
            {hasKernel ? '管理' : '去导入'}
          </button>
        </li>

        <li className="step is-todo">
          <span className="step-no">2</span>
          <div className="step-body">
            <b>新建实例</b>
            <span className="dim">一个实例 = 网络里的一台设备，填密钥和服务器地址即可</span>
          </div>
          <button className="small" onClick={onCreate}>
            新建实例
          </button>
        </li>

        <li className="step">
          <span className="step-no">3</span>
          <div className="step-body">
            <b>启动组网</b>
            <span className="dim">TUN 组网需要管理员权限；仅中转节点不需要</span>
          </div>
        </li>
      </ol>

      {!system?.elevated && (
        <p className="hint-inline">
          当前未提权：可以先用「仅中转」验证连通性，再以管理员身份重启创建虚拟网卡。
        </p>
      )}
    </section>
  );
}
