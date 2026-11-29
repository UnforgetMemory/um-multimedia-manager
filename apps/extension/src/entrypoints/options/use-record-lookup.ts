/**
 * Options 页「输入 → 平台自动识别 → 防抖查库 → 结果/加载/已查」的唯一实现。
 *
 * 背景（ADR-043）：RatingTab 与 LinkedTab 此前各自手写同一套状态机（输入 watch + autoDetect +
 * 三个重查 watch + useDebouncedQuery + onError 清空），逐行重复约 55 行；两者差异只在
 * **查库回调**（单条 dbGet vs 关联记录 dbGetBulk）。抽到本 composable 后，页签只提供 `query`
 * 与失败通道，状态语义（空输入清空、无效解析不查库、失败不冒充空结果）只有一份。
 *
 * 位置说明：依赖 `record-input-parser`（options 入口层）与 provider 的 auto-detect，
 * 属 options 入口的应用编排，故与 parser 同目录而非 `feature/composables/`（分层守卫）。
 */
import { ref, watch, type Ref } from 'vue';
import type { Domain } from '@/libraries/config';
import { autoDetectPlatform } from '@/provider/adult-av/auto-detect';
import { useDebouncedQuery } from '@/feature/composables/use-debounced-query';
import { parseRecordInput, type ParseResult, type RecordProvider } from './record-input-parser';

/** 校验通过后的查库目标（失败/无效输入不会进入 query 回调）。 */
export interface LookupTarget {
  provider: RecordProvider;
  type: string;
  providerId: string;
}

export interface RecordLookupOptions<Result> {
  /** 查库回调：只有 parse 成功的目标会进来；返回 null 表示「库里没有」。 */
  query: (target: LookupTarget) => Promise<Result | null>;
  /** 失败通道（页面各自决定可见形式，如 SPA toast）；composable 已负责清空结果态。 */
  onError: (error: unknown) => void;
  /** 防抖窗口覆盖（测试用短值；默认沿用 useDebouncedQuery 的 500ms）。 */
  delay?: number;
  initial?: { platform?: string; domain?: Domain; javSource?: string };
}

export interface RecordLookup<Result> {
  input: Ref<string>;
  platform: Ref<string>;
  domain: Ref<Domain>;
  javSource: Ref<string>;
  result: Ref<Result | null>;
  isQuerying: Ref<boolean>;
  hasQueryed: Ref<boolean>;
  /** 按当前输入/选择解析（保存路径复用同一解析结果）。 */
  parse: () => ParseResult;
  /** 清空结果与已查标记（保留输入）。 */
  reset: () => void;
}

export function useRecordLookup<Result>(
  options: RecordLookupOptions<Result>,
): RecordLookup<Result> {
  const input = ref('');
  const platform = ref<string>(options.initial?.platform ?? 'douban');
  const domain = ref<Domain>(options.initial?.domain ?? 'movie');
  const javSource = ref<string>(options.initial?.javSource ?? 'local');
  const result = ref(null) as Ref<Result | null>;
  const isQuerying = ref(false);
  const hasQueryed = ref(false);

  const parse = (): ParseResult =>
    parseRecordInput(input.value, platform.value as RecordProvider, domain.value, javSource.value);

  const reset = (): void => {
    result.value = null;
    hasQueryed.value = false;
  };

  const runQuery = async (): Promise<void> => {
    const parsed = parse();
    // WHY：valid:false 时 parser 会把原始输入回显成 providerId —— 绝不能拿它拼库键去读。
    if (!parsed.valid || !parsed.type || !parsed.providerId) {
      reset();
      return;
    }
    isQuerying.value = true;
    hasQueryed.value = false;
    try {
      result.value = await options.query({
        provider: parsed.provider,
        type: parsed.type,
        providerId: parsed.providerId,
      });
    } finally {
      hasQueryed.value = true;
      isQuerying.value = false;
    }
  };

  const { run: debouncedQuery } = useDebouncedQuery(runQuery, {
    delay: options.delay,
    isRunning: () => isQuerying.value,
    onError: (error: unknown) => {
      // WHY：读失败不是「库里没有」——先清掉结果态，再交给页面自己的用户可见通道。
      reset();
      options.onError(error);
    },
  });

  /** 输入变化：空输入重置；否则先自动识别平台，再排一次防抖查询。 */
  watch(input, (value) => {
    const trimmed = value.trim();
    if (!trimmed) {
      reset();
      return;
    }
    hasQueryed.value = false;
    result.value = null;
    autoDetectPlatform(trimmed, platform.value, {
      setPlatform: (next) => {
        platform.value = next;
      },
      setDomain: (next) => {
        domain.value = next as Domain;
      },
    });
    debouncedQuery();
  });

  // 重查触发：类型/片源/平台切换（javSource 只在 jav_ids 平台下有意义）
  watch(domain, () => {
    if (input.value.trim() && !isQuerying.value) debouncedQuery();
  });
  watch(javSource, () => {
    if (platform.value === 'jav_ids' && input.value.trim() && !isQuerying.value) debouncedQuery();
  });
  watch(platform, () => {
    if (input.value.trim() && !isQuerying.value) debouncedQuery();
  });

  return { input, platform, domain, javSource, result, isQuerying, hasQueryed, parse, reset };
}
