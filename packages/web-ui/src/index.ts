/**
 * @umm/web-ui 公共出口：31 个原语 + 浮层行为基元。
 *
 * 命名一律 `Ui*` 前缀——避免与原生标签/业务组件重名，模板里 `<UiButton>`
 * 与 `<button>` 一眼可辨。组件不带业务语义，数据与文案全部由调用方注入。
 */
export { default as UiAlert } from './alert/Alert.vue';
export type { AlertTone } from './alert/Alert.vue';
export { default as UiBadge } from './badge/Badge.vue';
export type { BadgeTone } from './badge/Badge.vue';
export { default as UiButton } from './button/Button.vue';
export type { ButtonSize, ButtonVariant } from './button/Button.vue';
export { default as UiCheckbox } from './checkbox/Checkbox.vue';
export { default as UiCard } from './card/Card.vue';
export { default as UiCardHeader } from './card/CardHeader.vue';
export { default as UiCardContent } from './card/CardContent.vue';
export { default as UiConfirmDialog } from './confirm-dialog/ConfirmDialog.vue';
export { default as UiDisclosure } from './disclosure/Disclosure.vue';
export { default as UiChip } from './chip/Chip.vue';
export { default as UiDialog } from './dialog/Dialog.vue';
export { default as UiDrawer } from './drawer/Drawer.vue';
export { default as UiEmptyState } from './empty/EmptyState.vue';
export { default as UiField } from './field/Field.vue';
export { default as UiIcon } from './icon/Icon.vue';
export type { IconName, IconSize } from './icon/Icon.vue';
export { default as UiIconButton } from './icon-button/IconButton.vue';
export type { IconButtonSize, IconButtonVariant } from './icon-button/IconButton.vue';
export { default as UiInput } from './input/Input.vue';
export { default as UiKbd } from './kbd/Kbd.vue';
export { default as UiNav } from './nav/Nav.vue';
export type { NavItem } from './nav/Nav.vue';
export { default as UiPagination } from './pagination/Pagination.vue';
export { default as UiRating } from './rating/Rating.vue';
export { default as UiSegmentedControl } from './segmented/SegmentedControl.vue';
export type { SegmentOption } from './segmented/SegmentedControl.vue';
export { default as UiSelect } from './select/Select.vue';
export type { SelectOption } from './select/Select.vue';
export { default as UiSideNav } from './side-nav/SideNav.vue';
export type { SideNavItem } from './side-nav/SideNav.vue';
export { default as UiSkeleton } from './skeleton/Skeleton.vue';
export { default as UiSwitch } from './switch/Switch.vue';
export { default as UiSeparator } from './separator/Separator.vue';
export type { SkeletonRounded } from './skeleton/Skeleton.vue';
export { default as UiTable } from './table/Table.vue';
export type { TableColumn, TableRow } from './table/Table.vue';
export { default as UiTabs } from './tabs/Tabs.vue';
export type { TabItem } from './tabs/Tabs.vue';
export { default as UiTextarea } from './textarea/Textarea.vue';
export { default as UiToaster } from './toast/Toaster.vue';
export { default as UiTooltip } from './tooltip/Tooltip.vue';

export { focusableElements, trapTab, useOverlay } from './composables/use-overlay';
export { useMeasuredElement } from './composables/use-measured-element';
export {
  MAX_TOASTS,
  clearToasts,
  dismissToast,
  pauseToasts,
  pushToast,
  resumeToasts,
  toasts,
  type ToastItem,
  type ToastOptions,
  type ToastTone,
} from './toast/use-toast';
