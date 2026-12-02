/**
 * 香港繁体 = 台湾繁体基底 + 17 处用词覆盖（ADR-113）。
 *
 * 两套词典的 426 个键完全一致，只有 17 个值不同；此前整份复制导致每个内容脚本
 * 多打包约 19 KiB 的重复字符串。这里以 zh-TW 为唯一基底，只保留差异项。
 *
 * 维护：新增/修改香港用词时只改 `OVERRIDES`；删除键必须同时从 zh-TW 删除。
 */
import zhTW from './zh-TW';

const OVERRIDES = {
  'Manual Add': '手動添加記錄',
  'Panel Title': '添加瀏覽記錄',
  'ID Placeholder': '輸入番號 或 JSON數組',
  'Added Msg': '已添加 {{count}} 條記錄',
  Save: '保存',
  'Copy Magnet': '複製磁力連結',
  'Copy Done': '已複製 {{count}} 個磁力鏈接!',
  'No New Magnets': '未發現新的磁力鏈接',
  'JavDB Detected': 'JavDB檢測: 已淡化 {{count}} 個已閱條目。',
  'sht.search_by': '由 {{author}} 發布',
  'douban.rating.3': '還好',
  'douban.footer.jobs': '喺豆瓣工作',
  'douban.footer.contact': '聯繫我哋',
  'douban.footer.app': '流動應用',
  'douban.interest.err_session_maybe': '豆瓣登入可能已經過期，請重新整理頁面再登入',
  'douban.interest.err_session': '豆瓣登入已經過期，請重新整理頁面再登入',
  'douban.interest.err_not_logged_in_refresh': '未登入豆瓣，請重新整理頁面再登入',
} as const;

export default { ...zhTW, ...OVERRIDES };
