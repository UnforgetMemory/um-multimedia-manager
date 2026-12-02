/**
 * document_start 可用的同步 locale 解析（零依赖叶片）。
 *
 * 只信任同步来源：localStorage（legacy 镜像）→ navigator.language。
 * `chrome.storage` 是异步 IPC，早期壳不能为它推迟首帧；需要权威语言时由调用方
 * 异步读存储后再纠正文案。Douban / Sehuatang 早期入口共用这一份规则。
 */
export type EarlyLocale = 'en-US' | 'zh-CN' | 'zh-HK' | 'zh-TW';

const LOCALES: readonly EarlyLocale[] = ['en-US', 'zh-CN', 'zh-HK', 'zh-TW'];

export function isEarlyLocale(value: unknown): value is EarlyLocale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function resolveEarlyLocale(): EarlyLocale {
  try {
    const stored = localStorage.getItem('umm:locale');
    if (isEarlyLocale(stored)) return stored;
  } catch {
    // localStorage 不可用（罕见）→ 继续用浏览器语言
  }
  const lang = navigator.language || '';
  if (lang.startsWith('zh')) {
    if (lang.includes('TW')) return 'zh-TW';
    if (lang.includes('HK')) return 'zh-HK';
    // 无地区后缀 / 仅 Hant 标记的传统中文（macOS・iOS 常见 zh-Hant）
    if (lang.includes('Hant')) return 'zh-TW';
    return 'zh-CN';
  }
  return 'en-US';
}
