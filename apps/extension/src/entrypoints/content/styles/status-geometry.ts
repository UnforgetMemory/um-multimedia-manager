/**
 * Shared responsive geometry for extension content status controls.
 * Colors remain in tokens.ts; this module only owns size and spacing values.
 */

export const STATUS_GEOMETRY = {
  chipPaddingInline: 'clamp(8px, calc(6px + 0.35vw), 14px)',
  chipPaddingBlock: 'clamp(4px, calc(3px + 0.16vw), 8px)',
  chipGap: 'clamp(4px, calc(3px + 0.1vw), 8px)',
  chipFontSize: '13px',
  chipLineHeight: '1.35',
  chipMinBlockSize: 'clamp(22px, calc(20px + 0.22vw), 30px)',
  chipRadius: 'clamp(8px, calc(7px + 0.12vw), 12px)',
  chipMaxInlineSize: 'min(100%, 18rem)',
  listPaddingInline: 'clamp(8px, calc(6px + 0.18vw), 12px)',
  listPaddingBlock: 'clamp(2px, calc(1px + 0.08vw), 4px)',
  listGap: 'clamp(3px, calc(2px + 0.08vw), 6px)',
  listFontSize: '12px',
  listLineHeight: '1.5',
  listMinBlockSize: 'clamp(22px, calc(20px + 0.18vw), 28px)',
  badgeMinInlineSize: 'clamp(22px, calc(20px + 0.24vw), 30px)',
  badgeBlockSize: 'clamp(22px, calc(20px + 0.24vw), 30px)',
  badgePaddingInline: 'clamp(5px, calc(4px + 0.12vw), 9px)',
  badgeFontSize: '11px',
  badgeRadius: 'clamp(10px, calc(9px + 0.1vw), 15px)',
  controlMinBlockSize: 'clamp(30px, calc(28px + 0.2vw), 36px)',
  controlPaddingInline: 'clamp(10px, calc(8px + 0.24vw), 16px)',
  controlFontSize: '13px',
  controlRadius: 'clamp(8px, calc(7px + 0.12vw), 12px)',
  fabSize: 'clamp(44px, calc(40px + 0.55vw), 56px)',
  fabOffset: 'clamp(12px, calc(10px + 0.3vw), 24px)',
  fabFontSize: '11px',
  overlayCardWidth: 'clamp(300px, 26vw, 520px)',
  statusButtonMinInline: 'clamp(44px, calc(40px + 0.5vw), 64px)',
  statusButtonWideInline: 'clamp(60px, calc(54px + 0.65vw), 84px)',
  statusButtonPaddingBlock: 'clamp(8px, calc(7px + 0.12vw), 12px)',
  ratingButtonInline: 'clamp(40px, calc(36px + 0.28vw), 52px)',
  ratingButtonBlock: 'clamp(32px, calc(30px + 0.2vw), 40px)',
  ratingButtonFontSize: '12px',
} as const;

/** CSS variable declarations shared by light-DOM and Sehuatang host styles. */
export const STATUS_GEOMETRY_CSS = `
  --umm-status-chip-padding-inline: ${STATUS_GEOMETRY.chipPaddingInline};
  --umm-status-chip-padding-block: ${STATUS_GEOMETRY.chipPaddingBlock};
  --umm-status-chip-gap: ${STATUS_GEOMETRY.chipGap};
  --umm-status-chip-font-size: ${STATUS_GEOMETRY.chipFontSize};
  --umm-status-chip-line-height: ${STATUS_GEOMETRY.chipLineHeight};
  --umm-status-chip-min-block-size: ${STATUS_GEOMETRY.chipMinBlockSize};
  --umm-status-chip-radius: ${STATUS_GEOMETRY.chipRadius};
  --umm-status-chip-max-inline-size: ${STATUS_GEOMETRY.chipMaxInlineSize};
  --umm-status-list-padding-inline: ${STATUS_GEOMETRY.listPaddingInline};
  --umm-status-list-padding-block: ${STATUS_GEOMETRY.listPaddingBlock};
  --umm-status-list-gap: ${STATUS_GEOMETRY.listGap};
  --umm-status-list-font-size: ${STATUS_GEOMETRY.listFontSize};
  --umm-status-list-line-height: ${STATUS_GEOMETRY.listLineHeight};
  --umm-status-list-min-block-size: ${STATUS_GEOMETRY.listMinBlockSize};
  --umm-status-badge-min-inline-size: ${STATUS_GEOMETRY.badgeMinInlineSize};
  --umm-status-badge-block-size: ${STATUS_GEOMETRY.badgeBlockSize};
  --umm-status-badge-padding-inline: ${STATUS_GEOMETRY.badgePaddingInline};
  --umm-status-badge-font-size: ${STATUS_GEOMETRY.badgeFontSize};
  --umm-status-badge-radius: ${STATUS_GEOMETRY.badgeRadius};
  --umm-status-control-min-block-size: ${STATUS_GEOMETRY.controlMinBlockSize};
  --umm-status-control-padding-inline: ${STATUS_GEOMETRY.controlPaddingInline};
  --umm-status-control-font-size: ${STATUS_GEOMETRY.controlFontSize};
  --umm-status-control-radius: ${STATUS_GEOMETRY.controlRadius};
  --umm-status-fab-size: ${STATUS_GEOMETRY.fabSize};
  --umm-status-fab-offset: ${STATUS_GEOMETRY.fabOffset};
  --umm-status-fab-font-size: ${STATUS_GEOMETRY.fabFontSize};
  --umm-status-overlay-card-width: ${STATUS_GEOMETRY.overlayCardWidth};
  --umm-status-button-min-inline: ${STATUS_GEOMETRY.statusButtonMinInline};
  --umm-status-button-wide-inline: ${STATUS_GEOMETRY.statusButtonWideInline};
  --umm-status-button-padding-block: ${STATUS_GEOMETRY.statusButtonPaddingBlock};
  --umm-status-rating-inline: ${STATUS_GEOMETRY.ratingButtonInline};
  --umm-status-rating-block: ${STATUS_GEOMETRY.ratingButtonBlock};
  --umm-status-rating-font-size: ${STATUS_GEOMETRY.ratingButtonFontSize};
`;
