import { expect, test } from '@playwright/test';
import {
  DASHBOARD_PHASE_MESSAGE_KEY,
  phaseHasRetry,
  resolveDashboardPhase,
  type DashboardPhaseInput,
} from '@/entrypoints/popup/dashboard-phase';

/**
 * Popup 仪表盘阶段判定（ADR-069）。
 *
 * 为什么单独钉：popup 此前只认 `dataReady`，取数失败时骨架屏无限转——用户既看不到失败
 * 也没有重试入口。判定抽成纯函数后，这四条优先级可以逐条断言，而不是靠人肉推理模板。
 */

const base: DashboardPhaseInput = { error: null, dataReady: false, total: 0 };

test.describe('resolveDashboardPhase — 阶段判定', () => {
  test('首次挂载（未开始取数）：loading', () => {
    expect(resolveDashboardPhase(base)).toBe('loading');
  });

  test('失败：error（绝不显示骨架屏）', () => {
    expect(resolveDashboardPhase({ ...base, error: '数据加载失败，请重试' })).toBe('error');
  });

  test('失败：error 优先于旧数据（不得用上一次的 total 冒充成功）', () => {
    expect(
      resolveDashboardPhase({
        error: 'boom',
        dataReady: true,
        total: 42,
      }),
    ).toBe('error');
  });

  test('成功但总数为 0：empty（真空态，不是失败）', () => {
    expect(resolveDashboardPhase({ ...base, dataReady: true, total: 0 })).toBe('empty');
  });

  test('成功且有数据：ready', () => {
    expect(resolveDashboardPhase({ ...base, dataReady: true, total: 7 })).toBe('ready');
  });
});

test.describe('阶段附属约定', () => {
  test('只有失败阶段给「重试」入口', () => {
    expect(phaseHasRetry('error')).toBe(true);
    expect(phaseHasRetry('loading')).toBe(false);
    expect(phaseHasRetry('empty')).toBe(false);
    expect(phaseHasRetry('ready')).toBe(false);
  });

  test('失败与空态各有文案键；加载/就绪不需要横幅', () => {
    expect(DASHBOARD_PHASE_MESSAGE_KEY.error).toBe('common.dataLoadFailed');
    expect(DASHBOARD_PHASE_MESSAGE_KEY.empty).toBe('common.noData');
    expect(Object.keys(DASHBOARD_PHASE_MESSAGE_KEY).sort()).toEqual(['empty', 'error']);
  });
});
