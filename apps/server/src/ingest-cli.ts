/**
 * `npm run media:ingest -- <file.json> [--dry-run] [--url <server>]`：
 * 把一批采集到的媒体（`POST /api/ingest/media` 的形状）灌进本地 server。
 *
 * 存在理由（X153）：`POST /api/ingest/media` 有完整实现、契约与单测，但**全仓没有
 * 生产调用方**——契约注释写着「扩展侧生产者下一波接入」。于是这个端点只能靠测试
 * 触及，用户也无法批量导入（Web UI 一次一部、`seed:demo` 只有固定演示数据）。
 * 这个 CLI 给它一个真实消费者：
 *
 * - 本地先用 `mediaIngestRequestSchema` 校验（**坏文件在网络之前就失败**，错误指向字段路径）；
 * - `--dry-run` 只校验不写入，便于先确认文件再导入；
 * - 汇总 `created / updated / unchanged / skipped`（采集合并的真实语义，见
 *   `packages/application/src/media-ops.ts` 的 `ingestCollected`）。
 *
 * 关于形状：文件内容必须**就是**请求体（`{ origin, entries: [...] }`），不在这里发明
 * 第二套格式——能直接 `curl` 打出去的东西，才不容易腐坏。
 */
import fs from 'node:fs';
import path from 'node:path';
import { mediaIngestRequestSchema } from '@umm/contracts/api-media';

const DEFAULT_SERVER_URL = 'http://127.0.0.1:8787';
const TIMEOUT_MS = 30_000;

export interface IngestSummary {
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  /** 按原因聚合（服务端 ≥ X154 起提供）；旧 server 可能没有。 */
  skippedReasons?: Record<string, number>;
}

interface ParsedArgs {
  file?: string;
  dryRun: boolean;
  serverUrl: string;
}

const USAGE = [
  '用法：',
  '  npm run media:ingest -- <file.json>            # 导入（POST /api/ingest/media）',
  '  npm run media:ingest -- <file.json> --dry-run  # 只校验文件，不写入',
  '  npm run media:ingest -- <file.json> --url http://127.0.0.1:8787',
  '',
  '文件形状（即请求体本身）：',
  '  { "origin": "batch-import", "entries": [ { "link": {...}, "fields": {...}, "updatedAt": "..." } ] }',
].join('\n');

function parseArgs(argv: readonly string[]): ParsedArgs | { error: string } {
  let serverUrl = process.env.UMM_SERVER_URL?.trim() || DEFAULT_SERVER_URL;
  let dryRun = false;
  const positional: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === '--dry-run' || arg === '-n') {
      dryRun = true;
    } else if (arg === '--url') {
      const value = argv[index + 1];
      if (value === undefined || value.trim() === '') return { error: '--url 需要一个地址' };
      serverUrl = value.trim();
      index += 1;
    } else if (arg.startsWith('-')) {
      return { error: `未知选项：${arg}` };
    } else {
      positional.push(arg);
    }
  }
  if (positional.length === 0) return { error: '缺少 JSON 文件路径' };
  if (positional.length > 1) return { error: `多余参数：${positional.slice(1).join(' ')}` };
  return { file: positional[0]!, dryRun, serverUrl: serverUrl.replace(/\/+$/, '') };
}

/** 读取并校验文件；返回请求体或可读的失败原因。 */
export function loadIngestFile(
  file: string,
): { ok: true; payload: unknown; entries: number } | { ok: false; reason: string } {
  const full = path.resolve(file);
  if (!fs.existsSync(full)) return { ok: false, reason: `文件不存在：${full}` };
  let raw: string;
  try {
    raw = fs.readFileSync(full, 'utf8');
  } catch (error) {
    return {
      ok: false,
      reason: `读取文件失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      ok: false,
      reason: `不是合法 JSON：${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const checked = mediaIngestRequestSchema.safeParse(parsed);
  if (!checked.success) {
    const issues = checked.error.issues
      .slice(0, 5)
      .map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('; ');
    const more = checked.error.issues.length > 5 ? ` …共 ${checked.error.issues.length} 处` : '';
    return { ok: false, reason: `不符合 ingest 契约：${issues}${more}` };
  }
  return { ok: true, payload: checked.data, entries: checked.data.entries.length };
}

/** 跳过原因的人类可读说明（告诉用户「该怎么办」，不只是「被跳过了」）。 */
const SKIP_REASON_HINTS: Record<string, string> = {
  'no-kind': '无法派生 kind（多半缺少 link.storeKey，形如 movie::1292052）——需修数据，重试无用',
  'dangling-link': 'link 指向的主体已不存在（脏数据）——需人工排查',
  'cas-exhausted': '并发抢写重试耗尽——可重试',
};

export function formatSummary(summary: IngestSummary): string {
  const base = `新建 ${summary.created} / 更新 ${summary.updated} / 无变化 ${summary.unchanged} / 跳过 ${summary.skipped}`;
  const reasons = summary.skippedReasons;
  if (!reasons) return base;
  const detail = Object.entries(reasons)
    .filter(([, count]) => count > 0)
    .map(([reason, count]) => `${reason}×${count}`)
    .join('、');
  return detail === '' ? base : `${base}（${detail}）`;
}

export async function runMediaIngestCli(
  argv: readonly string[],
  fetchImpl: typeof fetch = fetch,
): Promise<number> {
  const parsed = parseArgs(argv);
  if ('error' in parsed) {
    console.error(`[media:ingest] ${parsed.error}`);
    console.error(USAGE);
    return 1;
  }

  const loaded = loadIngestFile(parsed.file!);
  if (!loaded.ok) {
    console.error(`[media:ingest] ${loaded.reason}`);
    return 1;
  }
  console.log(`[media:ingest] 文件校验通过：${loaded.entries} 条`);

  if (parsed.dryRun) {
    console.log('[media:ingest] --dry-run：未写入任何数据。');
    return 0;
  }

  const url = `${parsed.serverUrl}/api/ingest/media`;
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(loaded.payload),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      // 远端错误体是 mid 层写的中文/结构化文案：原样透出，不要吞成状态码
      let detail = '';
      try {
        const body = (await response.json()) as { error?: string };
        if (body.error) detail = `：${body.error}`;
      } catch {
        /* 非 JSON 错误体——保留状态码 */
      }
      console.error(`[media:ingest] server 拒绝（HTTP ${response.status}）${detail}`);
      return 1;
    }
    const summary = (await response.json()) as IngestSummary;
    console.log(`[media:ingest] 完成：${formatSummary(summary)}`);
    /**
     * **全部被跳过不是成功**（X153 实测踩到）。
     *
     * `ingestCollected` 在「没有既存主体且 kind 无法派生」时返回 `skipped`，而 kind
     * 只从 `link.storeKey`（形如 `movie::1292052`）派生——**只给 `link.store`
     * 会导致整批静默跳过，但 HTTP 仍是 200**。用户看到「完成」会以为数据进去了。
     * 这里以非零退出码 + 明确指引把「什么都没导入」变成可见失败。
     */
    if (summary.created + summary.updated + summary.unchanged === 0 && summary.skipped > 0) {
      console.error('[media:ingest] 警告：全部条目都被跳过，未导入任何数据。');
      for (const [reason, count] of Object.entries(summary.skippedReasons ?? {})) {
        if (count > 0)
          console.error(
            `[media:ingest]   ${reason}×${count}：${SKIP_REASON_HINTS[reason] ?? '未知原因'}`,
          );
      }
      if (summary.skippedReasons === undefined) {
        console.error(
          '[media:ingest]   常见原因：entry.link 缺少 storeKey（形如 movie::1292052）——kind 由 storeKey 派生。',
        );
      }
      return 2;
    }
    if (summary.skipped > 0) {
      console.error(
        `[media:ingest] 提示：有 ${summary.skipped} 条被跳过（通常是无既存主体且 kind 无法派生）。`,
      );
    }
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      `[media:ingest] 请求失败：${message}。请确认 server 已在 ${parsed.serverUrl} 启动（npm run server）。`,
    );
    return 1;
  }
}

// 直接执行时运行（被单测引入时不自动跑）
if (process.argv[1] !== undefined && /ingest-cli\.(ts|js)$/.test(process.argv[1])) {
  void runMediaIngestCli(process.argv.slice(2)).then((code) => process.exit(code));
}
