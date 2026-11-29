/**
 * seasons 写入体积预算（**无 zod 依赖**的轻量常量模块）。
 *
 * 为什么单独成文件：契约校验在 server/测试侧用 zod，但 Web 前端也需要同一个预算
 * 来做「提交前本地预判」。若前端从 `api-media.ts` 取常量，会把整套 zod schema
 * 打进浏览器包（实测 JS gzip 104.4 → 129.1 KB，被 bundle 预算门禁抓回）。
 * 因此预算常量单独成模块，供两端共享。
 */

/** 服务端可接受的 seasons 序列化字节上限（media body 上限 4MB 内留余量）。 */
export const MEDIA_SEASONS_MAX_BYTES = 3 * 1024 * 1024;
