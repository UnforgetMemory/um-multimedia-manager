# ADR-053: CI 拆分 Web E2E 分片 job 与扩展冒烟 job

- **日期**: 2026-12-01
- **状态**: Accepted（CI 墙钟：Web E2E 8 min → 4.5 min；job 职责更清晰）
- **前置**: ADR-050（扩展 e2e 冒烟扩面）、ADR-052（探针并发）
- **范围**: `.github/workflows/ci.yml`、`AGENTS.md`（CI 段落）

## 背景

原来的 `unit-tests` job 一个 job 里串了四件事：

```
npm ci → playwright install → test:unit(1.4m) → web:build → web:e2e(7.9m) → build → 扩展 e2e 冒烟(23s)
```

问题有两个：

1. **墙钟**：`web:e2e` 单项 7.9 分钟，把整个 job 拉到 ≈10 分钟；而它和其他步骤之间没有依赖。
2. **职责混杂**：单测、Web e2e、扩展构建与冒烟混在一起，失败时无法从 job 名看出是哪一层。

## 决策

### D1 拆成三个 job（`typecheck` 之后并行）

| job                              | 内容                                                   | 实测              |
| -------------------------------- | ------------------------------------------------------ | ----------------- |
| `unit-tests`                     | `npm ci` → `test:unit`                                 | 1.4 min           |
| **`web-e2e`**（新，矩阵 2 分片） | `npm ci` → `web:build` → `playwright test --shard=N/2` | 3.7 min / 4.5 min |
| **`extension-e2e-smoke`**（新）  | `npm ci` → `build` → 4 条冒烟 spec                     | 23.2s             |

`web-e2e` 用 `strategy.matrix.shard: [1, 2]` + `fail-fast: false`：一片挂了另一片仍跑完，
便于判断是「整体回归」还是「某 spec 抖动」。

### D2 分片而不是提高 workers

`apps/web` 的 e2e 配置是 `fullyParallel: false` + `workers: 1`——这不是保守，而是**用例契约**：
每个用例自己起 server + preview + 临时 SQLite，靠 `workers: 1` 保证端口/临时库不打架。
因此在 job 层面**按文件分片**（Playwright `--shard`）而不是在 job 内提并发。

### D3 本地复演（改 workflow 的硬要求）

| 命令（与 workflow 逐字一致）                  | 结果                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `npm run test:unit`                           | ✅ 3708 passed（1.2m）                                                                                 |
| `npx playwright test --shard=1/2`             | ✅ 85 passed（3.7m）                                                                                   |
| `npx playwright test --shard=2/2`             | ✅ 71 passed（4.5m）                                                                                   |
| `npm run test:e2e -w @umm/web -- --shard=2/2` | ✅ 71 passed（4.4m）——验证 `--` 透传形态与 CI 完全一致                                                 |
| `npm run build` + 4 条扩展冒烟                | ✅ 11 passed（23.2s）                                                                                  |
| `UMM_PROBE_JOBS=3 npm run web:probes`         | ✅ 22/22（86.5s）                                                                                      |
| YAML 解析（`python -c yaml.safe_load`）       | ✅ 7 个 job：typecheck / static-gates / unit-tests / web-e2e / extension-e2e-smoke / ui-probes / build |

两片之和 85 + 71 = **156**，与串行全量一致（不重不漏）。

### D4 刻意不做

- **不**把分片数提到 4：Playwright 按**文件数**切分，42 个 spec 里 `ui-contracts`/`ui-density`/`cwv` 明显更重，
  2 片的实测失衡是 3.7 vs 4.5 min；4 片未必更均衡，却把 CI job 数与安装开销翻倍。
- **不**在 job 内提 `workers`：见 D2。
- **不**缓存 `web:build` 产物跨 job：`web:build` 只需 ~30s，跨 job 缓存的 key 维护成本更高。

## 风险与剩余

1. **分片失衡**：Playwright 不按耗时切分，当前 3.7/4.5 min 的不平衡来自重 spec 集中。若继续增大到
   更重的用例集，应先取一次 `--reporter=json` 的逐文件耗时再决定是否手工分组（`grep-invert`/文件清单）。
2. **CI 总 job 数 7**：并发上限与排队时间需观察；如果 runner 配额紧张，`extension-e2e-smoke` 可回并到
   `unit-tests`（它只有 23s）。
3. 分片与「跨文件全局桩」无关（那是单测的话题）；每个 shard 都是独立的浏览器与服务进程。
