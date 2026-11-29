import { test, expect } from '@playwright/test';
import type { Domain } from '@/libraries/config';
import { useRecordLookup, type LookupTarget } from '@/entrypoints/options/use-record-lookup';

/**
 * `useRecordLookup`（ADR-043）：Options 页查询状态机从 RatingTab/LinkedTab 抽出的唯一实现。
 *
 * 钉住旧行为契约（两个页签逐行重复 ~55 行时只靠源码文本锁，行为无人验证）：
 * 1. 空输入 → 重置，不查库；2. 无效解析 → 不查库且不出现「已查」空态；
 * 3. 有效输入 → 自动识别平台后防抖查库一次，结果进 result、hasQueryed=true；
 * 4. 查库返回 null = 库中无记录（hasQueryed 仍为 true）；抛错 = 失败通道，结果态清空；
 * 5. 清空输入 → 结果/已查态重置；6. 类型/片源/平台切换触发重查（片源仅 jav_ids 有意义）。
 */

interface Result {
  ok: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setup(
  impl: (target: LookupTarget) => Promise<Result | null> = async () => null,
  initial?: { platform?: string; domain?: Domain; javSource?: string },
) {
  const calls: LookupTarget[] = [];
  const errors: unknown[] = [];
  const lookup = useRecordLookup<Result>({
    delay: 5,
    initial,
    query: async (target) => {
      calls.push(target);
      return impl(target);
    },
    onError: (error) => errors.push(error),
  });
  return { lookup, calls, errors };
}

test.describe('useRecordLookup — 输入→识别→防抖查库状态机', () => {
  test('空白输入不查库，结果态保持清空', async () => {
    const { lookup, calls } = setup();
    lookup.input.value = '   ';
    await sleep(40);
    expect(calls).toEqual([]);
    expect(lookup.hasQueryed.value).toBe(false);
    expect(lookup.result.value).toBe(null);
  });

  test('有效输入自动识别平台并防抖查库一次（结果/已查态落位）', async () => {
    const { lookup, calls } = setup(async () => ({ ok: 'found' }));
    lookup.input.value = 'https://www.imdb.com/title/tt0111161/';
    await sleep(40);
    expect(lookup.platform.value).toBe('imdb');
    expect(lookup.domain.value).toBe('movie');
    expect(calls).toEqual([{ provider: 'imdb', type: 'movie', providerId: 'tt0111161' }]);
    expect(lookup.result.value).toEqual({ ok: 'found' });
    expect(lookup.hasQueryed.value).toBe(true);
    expect(lookup.isQuerying.value).toBe(false);
  });

  test('无效解析：不查库、不进入已查空态（fail-closed）', async () => {
    const { lookup, calls } = setup();
    lookup.input.value = 'not-a-valid-id';
    await sleep(40);
    expect(calls).toEqual([]);
    expect(lookup.result.value).toBe(null);
    expect(lookup.hasQueryed.value).toBe(false);
  });

  test('库中无记录：result 为 null，但 hasQueryed=true（页面才能区分「查过没有」与「没查」）', async () => {
    const { lookup } = setup(async () => null);
    lookup.input.value = '1292052';
    await sleep(40);
    expect(lookup.result.value).toBe(null);
    expect(lookup.hasQueryed.value).toBe(true);
  });

  test('查库抛错：走失败通道、清空结果/已查态（不冒充空结果）', async () => {
    const { lookup, errors } = setup(async () => {
      throw new Error('indexeddb unavailable');
    });
    lookup.input.value = '1292052';
    await sleep(60);
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toContain('indexeddb unavailable');
    expect(lookup.result.value).toBe(null);
    expect(lookup.hasQueryed.value).toBe(false);
    expect(lookup.isQuerying.value).toBe(false);
  });

  test('清空输入重置结果与已查态（保留输入之外的其它状态）', async () => {
    const { lookup } = setup(async () => ({ ok: 'found' }));
    lookup.input.value = '1292052';
    await sleep(40);
    expect(lookup.hasQueryed.value).toBe(true);
    lookup.input.value = '';
    await sleep(10);
    expect(lookup.result.value).toBe(null);
    expect(lookup.hasQueryed.value).toBe(false);
  });

  test('类型切换触发重查；片源切换在非 jav 平台不触发', async () => {
    const { lookup, calls } = setup(async () => null);
    lookup.input.value = 'https://movie.douban.com/subject/1292052/';
    await sleep(40);
    expect(calls).toHaveLength(1);

    lookup.domain.value = 'tv';
    await sleep(40);
    expect(calls).toHaveLength(2);

    lookup.javSource.value = 'remote';
    await sleep(40);
    expect(calls).toHaveLength(2);
  });

  test('jav_ids 平台：识别保留、查库 target 正确，片源切换触发重查', async () => {
    const { lookup, calls } = setup(async () => null, { platform: 'jav_ids' });
    lookup.input.value = 'ABP-123';
    await sleep(40);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.provider).toBe('jav_ids');

    lookup.javSource.value = 'remote';
    await sleep(40);
    expect(calls).toHaveLength(2);
  });

  test('parse() 与查询共用同一解析结果（保存路径不会二次解析漂移）', async () => {
    const { lookup } = setup(async () => null);
    lookup.input.value = 'https://movie.douban.com/subject/1292052/';
    await sleep(40);
    const parsed = lookup.parse();
    expect(parsed.valid).toBe(true);
    if (parsed.valid) {
      expect(parsed.provider).toBe('douban');
      expect(parsed.providerId).toBe('1292052');
    }
  });
});
