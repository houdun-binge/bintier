import { defaultAdvanced, type AdvancedFlags } from '../types';

/** 与默认值不同的高级项数量，用于折叠区摘要。 */
export function advancedDiffCount(flags: AdvancedFlags): number {
  const base = defaultAdvanced();
  return (Object.keys(base) as (keyof AdvancedFlags)[]).filter(
    (key) => flags[key] !== base[key],
  ).length;
}