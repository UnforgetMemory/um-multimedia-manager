/**
 * 触发浏览器下载（Blob URL 的生命周期管理）。
 *
 * 缺陷背景：导出实现是
 *
 * ```ts
 * const url = URL.createObjectURL(blob);
 * anchor.href = url;
 * anchor.click();
 * URL.revokeObjectURL(url);   // ← 紧跟其后
 * ```
 *
 * `anchor.click()` 只是**发起**下载，浏览器异步去取 Blob 内容；立即 `revokeObjectURL`
 * 会让部分浏览器（Firefox 尤其明显、Safari 偶发）拿不到数据 —— 表现为「点了导出没反应」
 * 或下载出 0 字节文件，且**不报错**（比报错更难查）。
 *
 * 正确做法：把 `<a>` 挂进文档（部分浏览器要求可点击节点在文档里）、点击、**延后**释放
 * URL。延后多久没有标准答案：这里用「等一次宏任务 + 兜底定时器」，并保证同一 URL
 * 只释放一次。
 */

export interface DownloadDeps {
  /** 创建 object URL（默认 `URL.createObjectURL`）。 */
  createUrl?: (blob: Blob) => string;
  /** 释放 object URL（默认 `URL.revokeObjectURL`）。 */
  revokeUrl?: (url: string) => void;
  /** 文档（默认 `globalThis.document`）。 */
  doc?: Document;
  /** 延后释放的调度器（默认 setTimeout；测试注入假时钟）。 */
  schedule?: (handler: () => void, ms: number) => ReturnType<typeof setTimeout>;
}

/** 释放延迟：足够浏览器开始读取 Blob，又不至于长期占用内存。 */
export const REVOKE_DELAY_MS = 1000;

/**
 * 下载一个 Blob。
 *
 * @returns 实际使用的 object URL（便于测试断言与调用方记录）
 */
export function downloadBlob(blob: Blob, fileName: string, deps: DownloadDeps = {}): string {
  const doc = deps.doc ?? globalThis.document;
  if (doc === undefined) throw new Error('downloadBlob: document is unavailable');
  const createUrl = deps.createUrl ?? ((value: Blob) => URL.createObjectURL(value));
  const revokeUrl = deps.revokeUrl ?? ((url: string) => URL.revokeObjectURL(url));
  const schedule = deps.schedule ?? ((handler, ms) => setTimeout(handler, ms));

  const url = createUrl(blob);
  const anchor = doc.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  // 部分浏览器要求节点在文档里才能触发下载（Firefox 历史上如此）。
  anchor.style.display = 'none';
  doc.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  let revoked = false;
  const release = (): void => {
    if (revoked) return;
    revoked = true;
    revokeUrl(url);
  };
  // 延后释放：立即 revoke 会让下载拿不到数据（见文件头注释）。
  schedule(release, REVOKE_DELAY_MS);
  return url;
}

/** 把 JSON 载荷下载成文件（导出链路的唯一出口）。 */
export function downloadJson(payload: unknown, fileName: string, deps: DownloadDeps = {}): string {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  return downloadBlob(blob, fileName, deps);
}
