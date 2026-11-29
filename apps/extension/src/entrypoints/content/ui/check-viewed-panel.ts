/**
 * 查询已阅状态面板（可拖拽）
 */

import { AdultAvStore } from '@/provider/adult-av';
import { applyDialogAria, applyDialogTitleAria } from '@/libraries/ui-contracts/dialog-aria';
import { handleTrapTabKey, returnFocusIfLost } from '@/libraries/utils/focus-trap';
import { t } from '../i18n';

const PANEL_ID = 'umm-check-viewed-panel';

export function showCheckViewedPanel(focusAnchor?: HTMLElement | null): void {
  if (document.getElementById(PANEL_ID)) return;

  const overlay = document.createElement('div');
  overlay.className = 'umm-overlay';
  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.className = 'umm-panel';
  const titleId = 'umm-cv-title';
  const activeElement = document.activeElement;
  const previousFocus =
    focusAnchor ??
    (activeElement && typeof (activeElement as HTMLElement).focus === 'function'
      ? (activeElement as HTMLElement)
      : null);
  applyDialogAria(panel, { labelledBy: titleId });
  panel.style.cssText =
    'box-sizing:border-box;position:fixed;top:50px;left:50%;transform:translateX(-50%);padding:20px;width:350px;max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);min-width:0;overflow-y:auto;overflow-wrap:anywhere;display:flex;flex-direction:column;gap:15px;z-index:2147483001;cursor:move';

  panel.innerHTML = `
    <h3 id="${titleId}" class="umm-panel-title" style="padding-bottom:10px;border-bottom:1px solid var(--umm-overlay-border, #d1d1d6)">${t('Check Viewed Title')}</h3>
    <button id="umm-cv-close" type="button" aria-label="${t('Close')}" style="position:absolute;top:10px;right:10px;background:none;border:none;color:var(--umm-overlay-text-muted, #636366);font-size:20px;cursor:pointer">&times;</button>
    <div class="umm-flex-row" style="align-items:center">
      <input type="text" id="umm-cv-input" placeholder="${t('Check ID Placeholder')}" class="umm-input" style="flex-grow:1" />
      <button type="button" id="umm-cv-check" class="umm-btn umm-btn--primary">${t('Check Btn')}</button>
    </div>
    <div id="umm-cv-result" style="margin-top:15px;padding-top:15px;border-top:1px solid var(--umm-overlay-border, #d1d1d6)"></div>
  `;

  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  applyDialogTitleAria(document.getElementById(titleId)!, 3);

  const input = document.getElementById('umm-cv-input') as HTMLInputElement;
  const checkBtn = document.getElementById('umm-cv-check')!;
  const closeBtn = document.getElementById('umm-cv-close')!;
  const resultDiv = document.getElementById('umm-cv-result')!;

  input.focus();

  const close = () => {
    document.removeEventListener('mousemove', onMouseMove);
    document.removeEventListener('mouseup', onMouseUp);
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
  input.focus();

  const doCheck = async () => {
    const avid = input.value.trim().toUpperCase();
    if (!avid) return;

    const items = await AdultAvStore.getAll();
    const found = items.find((r) => r.id === avid);

    resultDiv.innerHTML = '';
    const row = (label: string, value: string, cls?: string) => {
      const div = document.createElement('div');
      div.style.cssText = 'display:flex;justify-content:space-between;padding:5px 0';
      // 状态色走 --usl 语义令牌链（双主题动态适配），fallback 保底旧值。
      const color =
        cls === 'viewed'
          ? 'var(--umm-text-done, #1b7a3d)'
          : cls === 'not-viewed'
            ? 'var(--umm-text-none, #c7001c)'
            : 'var(--umm-overlay-text-primary, #1c1c1e)';
      const labelColor = 'var(--umm-overlay-text-muted, #636366)';
      // textContent 构建（值来自 i18n/DB 数字，仍按纵深防御不拼 HTML）。
      const labelSpan = document.createElement('span');
      labelSpan.style.cssText = `font-weight:bold;color:${labelColor}`;
      labelSpan.textContent = label;
      const valueSpan = document.createElement('span');
      valueSpan.style.cssText = `color:${color}`;
      valueSpan.textContent = value;
      div.appendChild(labelSpan);
      div.appendChild(valueSpan);
      resultDiv.appendChild(div);
    };

    row(t('Status'), found ? t('Viewed On') : t('Not Viewed'), found ? 'viewed' : 'not-viewed');
    if (found) {
      row('', new Date(found.updatedAt).toLocaleDateString());
      row(t('Rating'), `${found.rating} / 10`);
    }
  };

  checkBtn.onclick = doCheck;
  input.onkeydown = (e) => {
    if (e.key === 'Enter') doCheck();
  };

  let isDragging = false;
  let offsetX = 0,
    offsetY = 0;

  panel.addEventListener('mousedown', (e) => {
    if ((e.target as HTMLElement).id === 'umm-cv-close') return;
    isDragging = true;
    offsetX = e.clientX - panel.getBoundingClientRect().left;
    offsetY = e.clientY - panel.getBoundingClientRect().top;
    panel.style.userSelect = 'none';
  });

  const onMouseMove = (e: MouseEvent) => {
    if (!isDragging) return;
    panel.style.left = `${e.clientX - offsetX}px`;
    panel.style.top = `${e.clientY - offsetY}px`;
    panel.style.transform = 'none';
  };
  const onMouseUp = () => {
    isDragging = false;
    panel.style.userSelect = '';
  };
  document.addEventListener('mousemove', onMouseMove);
  document.addEventListener('mouseup', onMouseUp);
}
