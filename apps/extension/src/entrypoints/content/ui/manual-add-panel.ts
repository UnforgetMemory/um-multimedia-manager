/**
 * 手动添加已阅记录面板
 */

import { AdultAvStore } from '@/provider/adult-av';
import { applyDialogAria, applyDialogTitleAria } from '@/libraries/ui-contracts/dialog-aria';
import { focusFirst, handleTrapTabKey, returnFocusIfLost } from '@/libraries/utils/focus-trap';
import { t } from '../i18n';
import type { AdultAvIdInput } from '@/types';

const PANEL_ID = 'umm-manual-add-overlay';

export function showManualAddPanel(focusAnchor?: HTMLElement | null): void {
  if (document.getElementById(PANEL_ID)) return;

  const activeElement = document.activeElement;
  const previousFocus =
    focusAnchor ??
    (activeElement && typeof (activeElement as HTMLElement).focus === 'function'
      ? (activeElement as HTMLElement)
      : null);
  const overlay = document.createElement('div');
  overlay.id = PANEL_ID;
  overlay.className = 'umm-overlay';

  const panel = document.createElement('div');
  const titleId = 'umm-add-title';
  applyDialogAria(panel, { labelledBy: titleId });
  panel.className = 'umm-panel';
  panel.style.cssText =
    'box-sizing:border-box;padding:25px;width:400px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);min-width:0;overflow-y:auto;overflow-wrap:anywhere;display:flex;flex-direction:column;gap:15px';

  // 0–10 评分改用「分段单选」而不是原生 <select>：原生弹层由系统渲染，圆角/悬停/
  // 选中态全部不可控，与扩展其余界面语言割裂（Chrome 119 运行时基线也不支持
  // appearance: base-select 的自定义 select）。11 个按钮直接铺开，无弹层、无定位逻辑。
  // 语义取 WAI-ARIA radio pattern：radiogroup + radio + aria-checked + roving tabindex，
  // 箭头键「移动即选中」（与原生 radio 一致），Home/End 首尾。
  const ratingButtons = Array.from(
    { length: 11 },
    (_, i) =>
      `<button type="button" id="umm-add-rating-${i}" class="umm-rating-pick__item" role="radio" data-rating="${i}" aria-checked="${i === 5 ? 'true' : 'false'}" tabindex="${i === 5 ? '0' : '-1'}">${i}</button>`,
  ).join('');
  let ratingValue = 5;
  let closed = false;

  panel.innerHTML = `
    <h3 id="${titleId}" class="umm-panel-title">${t('Panel Title')}</h3>
    <div class="umm-flex-col">
      <input type="text" id="umm-add-input" placeholder="${t('ID Placeholder')}" class="umm-input" />
    </div>
    <div class="umm-flex-col">
      <label class="umm-label-text" id="umm-add-rating-label">${t('Rating Label')}</label>
      <div
        id="umm-add-rating"
        class="umm-rating-pick"
        role="radiogroup"
        aria-labelledby="umm-add-rating-label"
      >${ratingButtons}</div>
    </div>
    <div class="umm-flex-row umm-flex-end umm-mt">
      <button type="button" id="umm-add-close" class="umm-btn umm-btn--secondary">${t('Close')}</button>
      <button type="button" id="umm-add-save" class="umm-btn umm-btn--primary">${t('Save')}</button>
    </div>
  `;

  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  applyDialogTitleAria(document.getElementById(titleId)!, 3);

  const input = document.getElementById('umm-add-input') as HTMLInputElement;
  const ratingGroup = document.getElementById('umm-add-rating') as HTMLElement;
  const ratingItems = Array.from(
    ratingGroup.querySelectorAll<HTMLButtonElement>('.umm-rating-pick__item'),
  );
  const saveBtn = document.getElementById('umm-add-save')!;
  const closeBtn = document.getElementById('umm-add-close')!;

  /** 选中第 index 项：aria-checked + roving tabindex 同步，可选把焦点移过去。 */
  function selectRating(index: number, focus = true): void {
    const item = ratingItems[index];
    if (!item) return;
    ratingValue = Number(item.dataset['rating'] ?? ratingValue);
    ratingItems.forEach((button, i) => {
      const checked = i === index;
      button.setAttribute('aria-checked', String(checked));
      button.tabIndex = checked ? 0 : -1;
    });
    if (focus) item.focus();
  }

  ratingGroup.onclick = (event) => {
    const target = event.target as HTMLElement | null;
    const item = target?.closest<HTMLButtonElement>('.umm-rating-pick__item');
    if (item) selectRating(ratingItems.indexOf(item));
  };

  ratingGroup.onkeydown = (event) => {
    const last = ratingItems.length - 1;
    const index = ratingItems.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    let next: number | null = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
      next = index === last ? 0 : index + 1;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = index === 0 ? last : index - 1;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = last;
    if (next === null) return;
    event.preventDefault();
    selectRating(next);
  };

  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKeyDown, true);
    overlay.remove();
    returnFocusIfLost(previousFocus, document, true);
  };
  closeBtn.onclick = close;
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (handleTrapTabKey(event, panel)) event.stopPropagation();
  };
  document.addEventListener('keydown', onKeyDown, true);
  focusFirst(panel);
  overlay.onclick = (e) => {
    if (e.target === overlay) close();
  };
  input.onkeydown = (e) => {
    if (e.key === 'Enter') saveBtn.click();
    if (e.key === 'Escape') close();
  };

  saveBtn.onclick = async () => {
    const val = input.value.trim();
    if (!val) return;

    let count = 0;
    if (val.startsWith('[') && val.endsWith(']')) {
      try {
        const parsed = JSON.parse(val) as AdultAvIdInput[];
        if (Array.isArray(parsed)) {
          count = await AdultAvStore.batchAdd('manual', parsed);
        }
      } catch {
        if (closed) return;
        alert(t('Invalid JSON'));
        return;
      }
    } else {
      await AdultAvStore.add('manual', val, ratingValue);
      count = 1;
    }

    if (count > 0 && !closed && overlay.isConnected) {
      console.log(`[UMM] ${t('Added Msg', { count: String(count) })}`);
      input.value = '';
      input.focus();
    }
  };
}
