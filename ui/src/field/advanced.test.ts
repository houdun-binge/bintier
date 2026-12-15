import { describe, expect, it } from 'vitest';

import { defaultAdvanced } from '../types';
import { advancedDiffCount } from './advanced';

describe('advancedDiffCount', () => {
  it('返回 0 当所有项等于默认值', () => {
    expect(advancedDiffCount(defaultAdvanced())).toBe(0);
  });

  it('按字段值而不是对象引用计数', () => {
    expect(advancedDiffCount({ ...defaultAdvanced() })).toBe(0);
  });

  it('同时统计布尔、数字和字符串字段的变化', () => {
    const flags = {
      ...defaultAdvanced(),
      latency_first: true,
      mtu: 1280,
      encryption_algorithm: 'chacha20-poly1305',
    };

    expect(Object.keys(flags)).toHaveLength(Object.keys(defaultAdvanced()).length);
    expect(advancedDiffCount(flags)).toBe(3);
  });
});
