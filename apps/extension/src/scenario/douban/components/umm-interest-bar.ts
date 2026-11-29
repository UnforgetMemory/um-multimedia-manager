/**
 * Interest-marking bar (想看/在看/已看) with star rating, tags, and comment dialog.
 * Emits `save` with tab, stars, tags, and comment for the parent to submit.
 *
 * 对话框可访问性走 `libraries/ui-contracts/dialog-aria` + **@umm/web-ui 浮层行为基元**
 * （`focusableElements` / `trapTab`，与 apps/web 的 Dialog/Drawer 同一实现）——
 * 组件库向扩展覆盖的首个消费点。Escape 关闭；Tab/Shift+Tab 在面板内循环、焦点
 * 逃逸时拉回边界（document 捕获阶段监听——键盘事件 composed，Shadow DOM 内也可达）。
 */
import {
  defineComponent,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  watch,
  type Component,
} from 'vue';
import type { MediaType } from '../shared/status-labels';
import { interestBarLabels } from '../shared/status-labels';
import { t } from '../shared/legacy-bridge';
import { dialogAriaAttrs } from '@/libraries/ui-contracts/dialog-aria';
// 浮层行为基元统一到 @umm/web-ui（与 apps/web 的 Dialog/Drawer 同一实现）：
// 子路径导入避免把整包 .vue 组件拖进 douban-main 内容脚本 bundle。
import { focusableElements, trapTab } from '@umm/web-ui/composables/use-overlay';

/**
 * UiChip 在浏览器运行时动态加载：单元测试 runner 不能编译 .vue（既有事实），
 * 加载失败时退回等价纯 DOM 胶囊（保留 .umm-tag-selected / .umm-tag-remove 契约），
 * 因此行为与测试不依赖异步加载时机；e2e 中由真实 UiChip 渲染 data-ui-chip。
 */
let uiChipComponent: Component | null = null;
void import('@umm/web-ui/chip')
  .then((mod) => {
    uiChipComponent = mod.default;
  })
  .catch(() => {
    uiChipComponent = null;
  });

let uiButtonComponent: Component | null = null;
void import('@umm/web-ui/button')
  .then((mod) => {
    uiButtonComponent = mod.default;
  })
  .catch(() => {
    uiButtonComponent = null;
  });

let uiTextareaComponent: Component | null = null;
void import('@umm/web-ui/textarea')
  .then((mod) => {
    uiTextareaComponent = mod.default;
  })
  .catch(() => {
    uiTextareaComponent = null;
  });

/** 按钮统一渲染：浏览器用 web-ui 原语，单测（无法编译 .vue）退回等价原生元素。 */
function renderButton(
  variant: string,
  props: {
    class: string;
    disabled?: boolean;
    onClick: () => void;
    'aria-label'?: string;
    'data-umm-pick'?: string;
  },
  children: string,
): ReturnType<typeof h> {
  if (uiButtonComponent) return h(uiButtonComponent, { variant, ...props }, children);
  return h(
    'button',
    {
      type: 'button',
      class: props.class,
      disabled: props.disabled ?? false,
      onClick: props.onClick,
      ...(props['aria-label'] ? { 'aria-label': props['aria-label'] } : {}),
      ...(props['data-umm-pick'] ? { 'data-umm-pick': props['data-umm-pick'] } : {}),
    },
    children,
  );
}

/** 短评文本域：浏览器用 UiTextarea，单测退回原生 textarea（value/onInput 语义一致）。 */
function renderTextarea(options: {
  placeholder: string;
  disabled: boolean;
  value: string;
  onChange: (value: string) => void;
}): ReturnType<typeof h> {
  if (uiTextareaComponent) {
    return h(uiTextareaComponent, {
      class: 'umm-dialog-textarea',
      placeholder: options.placeholder,
      maxlength: 350,
      rows: 3,
      disabled: options.disabled,
      modelValue: options.value,
      'onUpdate:modelValue': (value: string) => {
        options.onChange(value);
      },
    });
  }
  return h('textarea', {
    class: 'umm-dialog-textarea',
    placeholder: options.placeholder,
    maxlength: 350,
    rows: 3,
    value: options.value,
    disabled: options.disabled,
    onInput: (e: Event) => {
      options.onChange((e.target as HTMLTextAreaElement).value);
    },
  });
}

const RATING_KEYS = [
  'douban.rating.1',
  'douban.rating.2',
  'douban.rating.3',
  'douban.rating.4',
  'douban.rating.5',
] as const;

export const UmmInterestBar = defineComponent({
  name: 'UmmInterestBar',
  props: {
    status: { type: Number, default: 0 },
    rating: { type: Number, default: 0 },
    myTags: { type: Array as () => string[], default: () => [] },
    savedTags: { type: Array as () => string[], default: () => [] },
    hasDo: { type: Boolean, default: false },
    comment: { type: String, default: '' },
    loading: { type: Boolean, default: false },
    error: { type: String, default: '' },
    type: { type: String as () => 'movie' | 'music' | 'book' | 'game', default: 'movie' },
  },
  emits: ['save'],
  setup(props, { emit }) {
    const open = ref(false);
    const tab = ref<'wish' | 'do' | 'collect' | null>(null);
    const stars = ref(0);
    const selectedTags = ref(new Set<string>());
    const newTagText = ref('');
    const inputComment = ref('');

    // ── 对话框焦点管理（role=dialog 配套：初始焦点 / 焦点陷阱 / 焦点归还） ──
    const triggerEl = ref<HTMLElement | null>(null);
    const panelEl = ref<HTMLElement | null>(null);
    const titleId = useId();

    /**
     * 捕获阶段 keydown：Escape 关闭 + Tab 焦点陷阱（共享 `trapTab`）。
     * 监听挂在 document 上——overlay 位于 Shadow DOM，键盘事件 composed 冒穿至
     * document；捕获阶段先于宿主页面自身监听器，可安全 stopPropagation。
     */
    function onDocumentKeydown(e: KeyboardEvent): void {
      if (!open.value) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
        return;
      }
      const panel = panelEl.value;
      if (!panel) return;
      trapTab(e, panel);
    }

    onMounted(() => {
      document.addEventListener('keydown', onDocumentKeydown, true);
    });
    onBeforeUnmount(() => {
      document.removeEventListener('keydown', onDocumentKeydown, true);
    });

    watch(open, async (isOpen) => {
      if (!isOpen) return;
      await nextTick();
      const panel = panelEl.value;
      if (panel) focusableElements(panel)[0]?.focus();
    });

    function openDialog(): void {
      if (props.loading) return;
      // Map Douban status enums to dialog tabs: 3=do, 1=wish, 2=collect
      tab.value =
        props.status > 0
          ? props.status === 3
            ? 'do'
            : props.status === 1
              ? 'wish'
              : 'collect'
          : null;
      stars.value = props.rating;
      selectedTags.value = new Set(props.savedTags);
      newTagText.value = '';
      inputComment.value = props.comment;
      open.value = true;
    }

    function close(): void {
      if (!open.value) return;
      open.value = false;
      triggerEl.value?.focus();
    }

    function toggleTag(tag: string): void {
      const s = new Set(selectedTags.value);
      if (s.has(tag)) s.delete(tag);
      else s.add(tag);
      selectedTags.value = s;
    }

    function addNewTag(): void {
      const t = newTagText.value.trim();
      if (!t) return;
      const s = new Set(selectedTags.value);
      s.add(t);
      selectedTags.value = s;
      newTagText.value = '';
    }

    function handleSave(): void {
      if (props.loading || !tab.value) return;
      const tagsStr = Array.from(selectedTags.value).join(' ');
      emit('save', tab.value, stars.value, tagsStr, inputComment.value.trim());
      close();
    }

    type PickKey = 'wish' | 'do' | 'collect';

    /**
     * Radiogroup keyboard model: arrows move selection and focus together;
     * Home/End jump to the ends. Roving tabindex is set by the render side.
     */
    function onPickKeydown(event: KeyboardEvent, key: PickKey, keys: PickKey[]): void {
      const current = keys.indexOf(key);
      let next = current;
      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown':
          next = (current + 1) % keys.length;
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
          next = (current - 1 + keys.length) % keys.length;
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = keys.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      const targetKey = keys[next];
      if (!targetKey) return;
      tab.value = targetKey;
      const row = (event.currentTarget as HTMLElement | null)?.parentElement;
      row?.querySelectorAll<HTMLElement>('.umm-dialog-pick')[next]?.focus();
    }

    function cls(...parts: Array<string | false | null | undefined>): string {
      return parts.filter(Boolean).join(' ');
    }

    return () => {
      const L = interestBarLabels[(props.type as MediaType) ?? 'movie'];
      const btnLabel =
        props.status === 1
          ? L.wish
          : props.status === 3
            ? L.do
            : props.status === 2
              ? L.collect
              : L.mark;
      const showRating = props.rating > 0 && (props.status === 2 || props.status === 3);
      const children: ReturnType<typeof h>[] = [];

      children.push(
        uiButtonComponent
          ? h(
              uiButtonComponent,
              {
                ref: triggerEl,
                variant: 'secondary',
                class: cls('umm-mark-btn', props.status > 0 && 'umm-mark-btn--active'),
                disabled: props.loading,
                onClick: openDialog,
              },
              () => btnLabel,
            )
          : h(
              'button',
              {
                ref: triggerEl,
                class: cls('umm-mark-btn', props.status > 0 && 'umm-mark-btn--active'),
                disabled: props.loading,
                onClick: openDialog,
              },
              btnLabel,
            ),
      );
      if (showRating) {
        children.push(
          h('div', { class: 'umm-mark-score' }, [
            h('span', { class: 'umm-mark-score-num' }, String(props.rating * 2)),
            h('span', { class: 'umm-mark-score-unit' }, '/10'),
          ]),
        );
      }

      if (open.value) {
        const dc: ReturnType<typeof h>[] = [];

        const picks: Array<{ key: PickKey; label: string }> = [
          { key: 'wish', label: L.wish },
          ...(props.hasDo ? [{ key: 'do' as const, label: L.do }] : []),
          { key: 'collect', label: L.collect },
        ];
        const pickKeys = picks.map((pick) => pick.key);
        const activeIndex = tab.value === null ? -1 : pickKeys.indexOf(tab.value);
        const pickerRow: ReturnType<typeof h>[] = [
          h('span', { class: 'umm-dialog-pick-thumb', 'aria-hidden': 'true' }),
          ...picks.map((pick, index) =>
            h(
              'button',
              {
                type: 'button',
                class: cls('umm-dialog-pick', tab.value === pick.key && 'umm-dialog-pick--active'),
                'data-umm-pick': pick.key,
                role: 'radio',
                'aria-checked': tab.value === pick.key ? 'true' : 'false',
                tabindex: tab.value === pick.key || (activeIndex < 0 && index === 0) ? 0 : -1,
                onClick: () => {
                  tab.value = pick.key;
                },
                onKeydown: (event: KeyboardEvent) => onPickKeydown(event, pick.key, pickKeys),
              },
              pick.label,
            ),
          ),
        ];
        dc.push(
          h(
            'div',
            {
              class: 'umm-dialog-pickrow',
              role: 'radiogroup',
              'aria-label': L.mark,
              style: {
                '--umm-pick-index': String(activeIndex < 0 ? 0 : activeIndex),
                '--umm-pick-count': String(picks.length),
                '--umm-pick-thumb-opacity': activeIndex < 0 ? '0' : '1',
              },
            },
            pickerRow,
          ),
        );

        if (tab.value === 'collect' || tab.value === 'do') {
          const sc: ReturnType<typeof h>[] = [];
          for (let i = 1; i <= 5; i++) {
            sc.push(
              renderButton(
                i <= stars.value ? 'primary' : 'secondary',
                {
                  class: cls('umm-star', i <= stars.value && 'umm-star--filled'),
                  onClick: () => {
                    stars.value = i;
                  },
                },
                '',
              ),
            );
          }
          const key =
            stars.value >= 1 && stars.value <= 5 ? RATING_KEYS[stars.value - 1] : undefined;
          const lbl = t(key ?? 'douban.rating.none');
          sc.push(h('span', { class: 'umm-star-label' }, lbl));
          dc.push(h('div', { class: 'umm-dialog-stars' }, sc));
        }

        const tagSection: ReturnType<typeof h>[] = [];

        if (props.myTags.length > 0) {
          const chips: ReturnType<typeof h>[] = [];
          for (const t of props.myTags) {
            const active = selectedTags.value.has(t);
            chips.push(
              uiChipComponent
                ? h(
                    uiChipComponent,
                    {
                      interactive: true,
                      dot: false,
                      pressed: active,
                      class: cls('umm-tag-chip', active && 'umm-tag-chip--active'),
                      onClick: () => toggleTag(t),
                    },
                    () => (active ? `${t} ✓` : `+ ${t}`),
                  )
                : h(
                    'button',
                    {
                      class: cls('umm-tag-chip', active && 'umm-tag-chip--active'),
                      onClick: () => toggleTag(t),
                      type: 'button',
                    },
                    active ? `${t} ✓` : `+ ${t}`,
                  ),
            );
          }
          tagSection.push(h('div', { class: 'umm-tag-suggest' }, chips));
        }

        if (selectedTags.value.size > 0) {
          const chips: ReturnType<typeof h>[] = [];
          for (const t of selectedTags.value) {
            const tagChildren = () => [
              h('span', null, t),
              h(
                'button',
                {
                  class: 'umm-tag-remove',
                  onClick: () => toggleTag(t),
                  type: 'button',
                },
                '✕',
              ),
            ];
            chips.push(
              uiChipComponent
                ? h(uiChipComponent, { interactive: false, class: 'umm-tag-selected' }, tagChildren)
                : h('span', { class: 'umm-tag-selected' }, tagChildren),
            );
          }
          tagSection.push(h('div', { class: 'umm-tag-list' }, chips));
        }

        tagSection.push(
          h('div', { class: 'umm-tag-add' }, [
            h('input', {
              class: 'umm-dialog-input',
              placeholder: t('Custom Tag Placeholder'),
              value: newTagText.value,
              disabled: props.loading,
              onKeydown: (e: KeyboardEvent) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addNewTag();
                }
              },
              onInput: (e: Event) => {
                newTagText.value = (e.target as HTMLInputElement).value;
              },
            }),
            renderButton(
              'secondary',
              {
                class: 'umm-tag-add-btn',
                disabled: !newTagText.value.trim() || props.loading,
                onClick: addNewTag,
              },
              t('douban.dialog.add'),
            ),
          ]),
        );

        dc.push(h('div', { class: 'umm-dialog-tags' }, tagSection));

        dc.push(
          renderTextarea({
            placeholder: t('Write Comment Placeholder'),
            disabled: props.loading,
            value: inputComment.value,
            onChange: (value: string) => {
              inputComment.value = value;
            },
          }),
          h('div', { class: 'umm-dialog-charcount' }, `${inputComment.value.length}/350`),
        );

        if (props.error) {
          dc.push(h('div', { class: 'umm-dialog-error' }, props.error));
        }

        const saveDisabled = props.loading || !tab.value;
        dc.push(
          h('div', { class: 'umm-dialog-btns' }, [
            renderButton(
              'primary',
              {
                class: 'umm-dialog-save',
                disabled: saveDisabled,
                onClick: handleSave,
              },
              props.loading ? t('douban.dialog.saving') : t('douban.dialog.save'),
            ),
            renderButton(
              'secondary',
              {
                class: 'umm-dialog-cancel',
                disabled: props.loading,
                onClick: close,
              },
              t('douban.dialog.cancel'),
            ),
          ]),
        );

        children.push(
          // 遮罩：纯装饰 + 指针点击关闭；键盘关闭路径为 Escape / 取消 / ✕。
          h('div', { class: 'umm-dialog-overlay', 'aria-hidden': 'true', onClick: close }),
          h(
            'div',
            {
              ref: panelEl,
              class: 'umm-dialog-panel',
              ...dialogAriaAttrs({ labelledBy: titleId }),
            },
            [
              h('div', { class: 'umm-dialog-header' }, [
                h('span', { class: 'umm-dialog-title', id: titleId }, t('douban.btn.mark')),
                renderButton(
                  'ghost',
                  {
                    class: 'umm-dialog-close',
                    onClick: close,
                    'aria-label': t('Close'),
                  },
                  '✕',
                ),
              ]),
              h('div', { class: 'umm-dialog-body' }, dc),
            ],
          ),
        );
      }

      return h('div', { class: 'umm-interest-bar' }, children);
    };
  },
});
