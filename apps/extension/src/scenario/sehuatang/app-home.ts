/**
 * 色花堂首页（pg_index）overlay 编排（首页分区网格）。
 *
 * 接管链：sehuatang-early.content（document_start）已建 shadow host +
 * loading 骨架 → 本模块（document_idle 由 sehuatang-main.content 调用）。
 *
 * 渲染管线：
 *   1. i18n + DOM 守卫（无 category_ 容器 → dismiss overlay 退出）；
 *   2. 提取分区（category_X）与首页统计（#chart .chart）—— 覆盖层下的原
 *      页面 DOM 完整保留；图标态由提取层一次解出（零编排层 DOM 重扫）；
 *   3. 隐藏原 #ct 容器（公告 + 分区网格 + 站点统计全部藏起，DOM 保留以便
 *      「发新帖」类外部调用）；保留 #wp 的内层结构避免破坏全局 SPA 行为；
 *   4. 头：站点名 + 统计摘要；
 *   5. 主：分区折叠（每个分区 = 标题 + 子版块卡片 grid），分区之间为分组
 *      视觉断点；分区总数由站点版式决定，故首个分区同步落位、其余经
 *      runChunked 每帧「构建 + 插入」（避免一次写完把解析与样式/布局压进
 *      同一帧），灵动岛始终垫在最后；
 *   6. 卡片：图标（站点自带的 `forum_new.gif` / `forum.gif` 二态区分）、
 *      子版块名、今日新增徽标、主题/帖数/最后发表；
 *   7. 入场级联：rAF + 批量读 rect 后统一写类名（首屏可见卡才有延迟，
 *      共享 sehuatang-controls.runVisibleEntrance）；
 *   8. 底部「灵动岛」（buildFloatbar）：仅搜索入口——首页是导航层，无分页、
 *      无动作场景（搜索框不入 header，岛是全站唯一搜索入口）。
 *
 * 视觉契约：消费现有 --umm-* 令牌（与列表页同款），不写裸色值；卡片结构
 * 复用 .umm-card 基础类（与列表页同款 hover/grid 行为）。
 */

import { initI18n, t } from '@/entrypoints/content/i18n';
import { openSehuatangMenu } from '@/entrypoints/content/handlers/sehuatang-menu';
import { showManualAddPanel } from '@/entrypoints/content/ui/manual-add-panel';
import { showCheckViewedPanel } from '@/entrypoints/content/ui/check-viewed-panel';
import {
  runVisibleEntrance,
  buildFloatbar,
} from '@/entrypoints/content/handlers/sehuatang-controls';
import { escapeHtml } from '@/libraries/utils/escape-html';
import { runChunked } from '@/libraries/utils/dom-chunk';
import { warnLog } from '@/libraries/utils/logger';
import { invalidateGlobalStats, loadGlobalStats } from './background-reads';
import { attachSehuatangOverlay } from './overlay';
import { toSafeAbsoluteUrl } from './url';
import {
  extractIndexCategories,
  extractIndexStats,
  type SehuatangCategory,
  type SehuatangSubForum,
} from './home-extract';

function el(tag: string, className: string, text?: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function buildSubForumCard(forum: SehuatangSubForum): HTMLElement {
  const safeHref = toSafeAbsoluteUrl(forum.href);
  const safeIconSrc = toSafeAbsoluteUrl(forum.iconSrc);

  const card = el('div', 'umm-card umm-sht-home-card');
  card.innerHTML = `
    <a class="umm-sht-home-link" href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">
      <div class="umm-sht-home-icon ${forum.hasNew ? 'is-new' : ''}">
        ${safeIconSrc ? `<img src="${escapeHtml(safeIconSrc)}" alt="" loading="lazy" decoding="async">` : ''}
      </div>
      <div class="umm-sht-home-body">
        <div class="umm-sht-home-name">${escapeHtml(forum.name)}</div>
        <div class="umm-sht-home-meta">
          ${
            forum.todayCount !== null
              ? `<span class="umm-sht-home-pill">${escapeHtml(t('sht.forum_today', { count: String(forum.todayCount) }))}</span>`
              : ''
          }
          ${
            forum.threadsCount
              ? `<span>${escapeHtml(t('sht.forum_threads', { count: forum.threadsCount }))}</span>`
              : ''
          }
          ${
            forum.postsCount
              ? `<span>${escapeHtml(t('sht.forum_posts', { count: forum.postsCount }))}</span>`
              : ''
          }
        </div>
        <div class="umm-sht-home-last">
          ${
            forum.lastPostLabel
              ? escapeHtml(t('sht.forum_last', { when: forum.lastPostLabel }))
              : escapeHtml(t('sht.forum_never'))
          }
        </div>
      </div>
    </a>
  `;
  return card;
}

function buildCategorySection(category: SehuatangCategory): HTMLElement {
  const section = el('section', 'umm-sht-home-section');
  section.setAttribute('data-cat', category.id);

  const titleRow = el('div', 'umm-sht-home-cat');
  titleRow.textContent = category.title;
  section.appendChild(titleRow);

  const grid = el('div', 'umm-sht-home-grid');
  for (const forum of category.forums) {
    grid.appendChild(buildSubForumCard(forum));
  }
  section.appendChild(grid);
  return section;
}

function buildHeader(stats: ReturnType<typeof extractIndexStats>): HTMLElement {
  const header = el('div', 'umm-sehuatang-header');

  // 上行：站点统计（左，.umm-sht-context）｜ 右上角统计区——首页是导航层，
  // 无「本页已看/本页隐藏」概念（用户裁决），故仅全局三段一个 box。
  const rowContext = el('div', 'umm-sht-row umm-sht-row--context');
  const context = el('div', 'umm-sht-context');
  if (stats) {
    context.textContent = t('sht.index_stats', {
      today: stats.today,
      yesterday: stats.yesterday,
      posts: stats.posts,
      members: stats.members,
    });
  } else {
    context.textContent = t('sht.index_title');
  }
  rowContext.appendChild(context);

  // 顶部居中簇（header top center）：仅 ☰ 菜单——row--context 三列网格的
  // 中列（首页即当前页，不加 🏠 自链按钮）。
  const center = el('div', 'umm-sht-center');
  const menuBtn = el('button', 'umm-sht-action');
  menuBtn.textContent = '☰';
  menuBtn.setAttribute('aria-haspopup', 'dialog');
  menuBtn.title = t('Menu Title');
  menuBtn.onclick = () => {
    openSehuatangMenu(document, menuBtn, t('Menu Title'), [
      { label: t('Manual Add'), onClick: () => showManualAddPanel(menuBtn) },
      { label: t('Check Viewed Status'), onClick: () => showCheckViewedPanel(menuBtn) },
    ]);
  };
  center.appendChild(menuBtn);
  rowContext.appendChild(center);

  const statArea = el('div', 'umm-sht-stat-area');
  statArea.appendChild(el('div', 'umm-sht-stats'));
  rowContext.appendChild(statArea);
  header.appendChild(rowContext);
  return header;
}

/** 隐藏原首页内容（#ct 容器）。保留 #wp 外壳（与站点 SPA 行为兼容）。 */
function hideOriginalContent(): void {
  const ct = document.getElementById('ct');
  if (ct) ct.style.display = 'none';
}

/**
 * 首页 overlay 编排入口。
 * 早期入口已建 shadow host；失败兜底 = dismiss 还原原页面。
 * 构建期任何异常（DOM 漂移等）→ dismiss 拆壳：#ct 已隐藏，不能把用户
 * 困在骨架屏上。
 */
export async function runSehuatangIndexApp(): Promise<void> {
  await initI18n();
  console.log('[UMM] Sehuatang index app activated');

  const overlay = await attachSehuatangOverlay();
  try {
    // DOM 守卫：必须存在至少一个 category_ 容器，否则视为非首页。
    const categories = extractIndexCategories();
    const stats = extractIndexStats();
    if (categories.length === 0) {
      overlay?.dismiss();
      return;
    }
    if (!overlay) return;

    // 隐藏原内容（DOM 保留，规避站点 SPA 行为）。
    hideOriginalContent();

    // 重建 overlay 内容根（--island：挂岛页面，底部遮挡补偿 padding 生效）。
    const shell = el('div', 'umm-sht-shell umm-sht-shell--island');
    shell.appendChild(buildHeader(stats));

    // 分区数由站点版式决定（首页列出全部分区与其下子版块，可达数百个容器、上千
    // 个节点）。原先一次建完再整块挂载 ⇒ 解析与样式/布局全压进同一帧。首个分区
    // 保持同步建好（结构性失败仍由下面的 catch 负责拆壳还原），其余按帧「构建 +
    // 插入」，岛永远垫在最后。
    for (const category of categories.slice(0, 1)) {
      shell.appendChild(buildCategorySection(category));
    }

    // 底部「灵动岛」：首页导航层仅搜索入口（无分页/动作场景）。
    const island = buildFloatbar(document, { search: true });
    if (island) shell.appendChild(island.pill);

    overlay.mountContent(shell);
    runVisibleEntrance(shell);

    const pillAnchor = island?.pill ?? null;
    // runChunked 的 result 不接：这里的 write 只做「按数据建节点 + 插进已挂载的壳」，
    // 唯一可能的抛错是编程错误，而它的后果（分区缺席）本身可见，e2e 的顺序/完备
    // 断言也会当场红——不需要再叠一层不可达的还原分支。
    runChunked(
      categories.slice(1),
      (category) => {
        const section = buildCategorySection(category);
        shell.insertBefore(section, pillAnchor);
        // 逐分区入场：root 只给本分区，避免每帧对整个 shell 重扫卡片。
        runVisibleEntrance(section);
      },
      { chunkSize: 1 },
    );
    // 下行统计行：UMM 全局三段（挂载完成后拉取——await 保证渲染完成时序
    // 确定，不阻塞 overlay 首帧；读不到就保持空态，绝不渲染假的 0/0/0）。
    const statsLine = shell.querySelector('.umm-sht-stats') as HTMLElement | null;
    if (statsLine) {
      // 每次进入首页都读一次真数（不沿用上一页的缓存结果）。
      invalidateGlobalStats();
      const read = await loadGlobalStats();
      if (read.ok && read.stats && statsLine.isConnected) {
        statsLine.textContent = t('sht.global_stats', {
          jp: String(read.stats.jp),
          us: String(read.stats.us),
          tid: String(read.stats.tid),
        });
      } else if (!read.ok) {
        warnLog('[UMM] Sehuatang index global stats unread, leaving the box empty:', read.error);
      }
    }
    // 样式已就位（attachSehuatangOverlay 已注入完整 overlay CSS，包含 HOME_CSS）。
    console.log(
      `[UMM] Sehuatang index rendered: ${categories.length} categories, ${categories.reduce((n, c) => n + c.forums.length, 0)} sub-forums`,
    );
  } catch (error) {
    console.error('[UMM] Sehuatang index build failed, dismissing overlay:', error);
    overlay?.dismiss();
  }
}
