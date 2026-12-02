# ADR-093: Web 服务端筛选的 A→B→A 竞态（显示 B 的数据却标记为 A）

- **日期**: 2026-12-02
- **状态**: Accepted（`useMediaServerFilters` 跟踪在途请求；+1 回归测试；bite 已验证）
- **前置**: ADR-090（umreview M3 发现）、ADR-057（records 查询竞态）、ADR-081（Web 壳宽，无关）
- **范围**: `apps/web/src/movies/use-media-server-filters.ts`、`apps/extension/tests/unit/web/web-media-server-filters.spec.ts`

## 问题（umreview M3，子代理用 tsx 复现）

`useMediaServerFilters` 用 `loaded` 记住「上一次成功取数的筛选签名」，watcher 在签名相同时直接跳过：

```ts
watch(signature, (next) => {
  if (next === loaded) return; // ← 只看「已加载」，不看「在途」
  reload();
});
function markLoaded() {
  loaded = signature.value;
} // 回写时读的是当前签名
```

失败路径（A 已加载）：

| 步骤 | 事件             | 实际结果                                                          |
| ---- | ---------------- | ----------------------------------------------------------------- |
| 1    | 切到 B           | 发 B 请求                                                         |
| 2    | B 未返回时切回 A | 签名 === `loaded` → **跳过**，不发 A 请求                         |
| 3    | B 响应到达       | 它是当前 ticket（没有新请求取代），被接受 → `markLoaded()` 记成 A |

最终：**墙上显示 B 的条目，筛选器显示 A**，且不会自愈。子代理复现输出：
`{"calls":[["A"],["B"]],"visible":["B"],"currentFilter":["A"]}`。

## 决策：同时跟踪「已加载」与「在途」

```ts
let loaded = '';
let pending = '';

function markLoaded(): void {
  loaded = signature.value;
  pending = '';
}

watch(signature, (next) => {
  // 正在展示同一筛选面且没有请求在途 → 确实没事可做
  if (next === loaded && pending === '') return;
  // 有请求在途时必须重取：否则在途响应会被记成新签名
  pending = next;
  reload();
});
```

关键点：**回到已加载的签名也要重取**，因为重取会 `guard.begin()` 让在途的 B 响应过期，
从而不会被 `onLoaded` 记成 A。重取 A 是最小代价（同参数，服务端可缓存），换取「显示与筛选一致」。

## 测试

新增 1 例（`web-media-server-filters.spec.ts`）：

```
A 已加载 → 切 B（1 次）→ 切回 A（必须第 2 次）→ markLoaded → 再切 A 不重复（仍 2 次）
```

**bite**：把 `if (next === loaded && pending === '')` 还原成 `if (next === loaded)` →
新增用例 **1 failed**（`Expected -1 / Received +0`：少了一次请求）；复原 **3 passed**。

## 验证

| 项                                   | 结果                     |
| ------------------------------------ | ------------------------ |
| `web-media-server-filters.spec`      | ✅ 3 passed（+1）        |
| `type-check` / `test:unit` / 18 门禁 | 见审计 §64（本轮末复跑） |
| `web:build` + 相关 web e2e           | 见审计 §64               |

## 剩余（ADR-090 台账）

- **M4** 记录视图 `v-if` 卸载丢状态：方案二选一——`<KeepAlive>`（需处理 RecordsView 的
  全局 `/` 快捷键在电影视图期间仍存活）或把记录状态提升/做成模块级单例（推荐，改动可控）；
- **M1/M2/M6/M7**；**治理**：`package:patch` 自动 commit/tag。
