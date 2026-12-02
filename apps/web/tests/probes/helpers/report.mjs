/**
 * 探针结果收集与收口（ADR-067：ui-states 拆分后的共享件；ADR-079：落结果文件供 run.mjs 对账）。
 *
 * 原 `ui-states.mjs` 1499 行、单探针 47s，同时越过 size:check 的 600 行口径与 QUALITY 的单探针预算。
 * 拆成 4 个探针后，`check()` 与收口逻辑必须只有一份实现，否则「断言总数」不再可信。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

/** 结果文件目录（test-results 已 gitignore）：run.mjs 用它汇总断言总数并与文档对账。 */
const RESULTS_DIR = new URL('../../../test-results/probes/', import.meta.url);

/** 探针文件名（`ui-input.mjs`）：从入口脚本路径取，避免每条探针各传一次 label。 */
const PROBE = basename(process.argv[1] ?? 'unknown');

export function createReporter({ label }) {
  const failures = [];
  const passes = [];
  function check(ok, id, detail = '') {
    if (ok) passes.push({ id });
    else {
      failures.push({ id, detail });
      console.log(`  FAIL  ${id}${detail ? ' — ' + detail : ''}`);
    }
  }
  /**
   * 收口：打印汇总、控制台错误，按失败数决定退出码。
   * `extra` 用于各探针自己的小结（原文件里的 `summary` 对象）。
   */
  function finish(extra = {}) {
    console.log(`\n== ${label} summary ==`);
    console.log(JSON.stringify({ ...extra, passes: passes.length, failures: failures.length }));
    // 结果文件：机器对账用（人读的仍是上面那行 summary）。
    try {
      mkdirSync(RESULTS_DIR, { recursive: true });
      writeFileSync(
        new URL(`${PROBE}.json`, RESULTS_DIR),
        JSON.stringify({ probe: PROBE, passes: passes.length, failures: failures.length }),
      );
    } catch {
      // 落盘失败不影响探针结论（结果文件只是对账便利，不是断言证据）。
    }
    return { passes: passes.length, failures: failures.length };
  }
  return { check, finish, passes, failures };
}
