/**
 * IMDb 详情页状态扫描（Phase 7 首迁适配器，2026-10-09）。
 *
 * 从 `entrypoints/content/handlers/imdb.ts` 原样迁入：DOM → **纯数据结果**，
 * 不做任何应用状态变更（计划 §「adapter 不得直改应用状态」）；chip 渲染与
 * MutationObserver 编排仍留在内容脚本侧（那是宿主页面编排，不是平台适配）。
 * 行为逐字保留（含两处历史缺陷的修复语义，由 `imdb-scan.spec.ts` 钉住）。
 */
import { clampRating10 } from '@umm/domain/record/rating-clamp';

/** 扫描结果（适配器对外的校验前形状）。 */
export interface ImdbPageScanResult {
  status: 'done' | 'none';
  rating: number;
}

/** 扫描 IMDb 页面状态（评分 → done+rating；否则按观看按钮判定 done/none）。 */
export async function scanIMDbPageStatus(): Promise<ImdbPageScanResult> {
  let rating = 0;
  let done = false;

  // 未评分状态渲染 hero-rating-bar__user-rating__unrated 节点（CTA "Rate <title>"），
  // 已评分才移除它并显示分数。以其缺失为门控：不依赖 aria-label 文本
  // （IMDb 会本地化），也不受片名含数字（如 "1883"）影响。
  const ratingButton = document.querySelector(
    '[data-testid="hero-rating-bar__user-rating"] button',
  );
  const unrated = ratingButton?.querySelector(
    '[data-testid="hero-rating-bar__user-rating__unrated"]',
  );
  if (ratingButton && !unrated) {
    const text = `${ratingButton.getAttribute('aria-label') || ''} ${ratingButton.textContent || ''}`;
    const rawRating = text.match(/(\d+(?:\.\d+)?)(?:\/10)?/)?.[1];
    if (rawRating) {
      rating = clampRating10(parseFloat(rawRating));
      done = true;
    }
  }

  // 无评分则检查观看按钮。未观看 CTA 文案是 "Mark as watched"
  // （aria-label 也是 "Mark <title> as watched"），同样含 watched 字样，
  // 必须排除，否则未观看页面被判已看。已观看 = aria-pressed="true"
  // 或非 CTA 的 watched 文案。
  if (!done) {
    const watchedButton = document.querySelector('[data-testid^="watched-button-"]');
    if (watchedButton) {
      const pressed = watchedButton.getAttribute('aria-pressed') === 'true';
      const label = (watchedButton.textContent || '').trim();
      const isMarkCta =
        /mark\s+.+?\s+as\s+watched/i.test(label) || /^mark\s+as\s+watched$/i.test(label);
      done = pressed || (label !== '' && /watched/i.test(label) && !isMarkCta);
    }
  }

  return {
    status: done ? 'done' : 'none',
    rating,
  };
}
