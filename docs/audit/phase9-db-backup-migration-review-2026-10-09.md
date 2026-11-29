# Phase 9 复审：数据库备份与迁移行为（DB Backup & Migration Review）

> 状态：Active（2026-10-09）。判据：计划书 §9.2（迁移六条）与 Phase 9「Review database backup and migration behavior」。
> 方法：静态取证（实现 + 测试矩阵清点）+ 以成文当期仓库级复跑为执行证据（**run40**：unit 2960 全绿，`.um.agents/tmp/p52b-run40-*`；后续轮次见同名台账链）。
> 结论口径（§13.3）：仅列「已核实且通过」；未跑与不适用逐条标注，不代以意图声明。

## 1. 两库两轴

| 库 | 角色 | 版本轴 | 迁移实现（单一位置） |
|---|---|---|---|
| 扩展 IndexedDB（记录权威源） | 用户数据 | IDB 原生 version：`DB_VERSION`（当前 **15**） | `apps/extension/src/engine/database/migrate.ts`（v6→v15 全链；`connection.ts` 的 onupgradeneeded 调用） |
| server SQLite（本地镜像，**可重建**） | 镜像副本 | `user_version`（`CURRENT_SCHEMA_VERSION`，当前 **3**〔v2=平台×类型多表，2026-10-11；v3=media 主体表 + media_provider_link 关联表追加，ADR-031，2026-10-16〕） | `packages/database/src/migrations.ts`（登记表「只可追加」；逐级应用、事务内执行） |

## 2. §9.2 判据逐条对照

| # | 判据 | 证据 | 结论 |
|---|---|---|---|
| 1 | 迁移脚本集中登记 | IDB：`migrate.ts` 单模块承载 v6→v15；SQLite：`MIGRATIONS` 登记表（版本+SQL，只可追加） | ✅ |
| 2 | 追踪已应用迁移 | IDB：库自带 version（连接层 `DB_VERSION` 比对）；SQLite：`user_version` | ✅ |
| 3 | 事务内应用（支持时） | IDB：全程在 versionchange 升级事务（`request.transaction`；注释明示 `db.transaction()` 在此会 InvalidStateError）；SQLite：`db.transaction(() => { up; user_version = v })()` 失败整体回滚 | ✅ |
| 4 | 测 fresh 初始化 + 旧版升级 | IDB：`db-migration.spec.ts`（v12→v15 开门 + 键归一 + jav_ids 拷贝不中止；v13→v14 建表不搬存量）、`db-migrate-branches.spec.ts`（pre-v7 数据保留 / 守卫跳过 / 冲突策略 / 陈旧拷贝不覆盖 / 索引守卫）、`adult-av-index-migration.spec.ts`（v14→v15 回填 + 新旧路径逐值一致）；SQLite：`tests/unit/database/migrations.spec.ts`（fresh→CURRENT、幂等、文件库 pragma、**v1→v2 旧版升级保数据 + rating 整数化 + 不可派生行拒迁守卫**〔2026-10-11 随 v2 落地补，原 N/A 关闭〕） | ✅ |
| 5 | 升级保数据 | IDB：v13 拷贝「先写后删、失败留旧键」；冲突时规范键胜出；v15 回填脏值纠正；每类均有 spec 钉住。SQLite：v1 无存量语义 | ✅ |
| 6 | 不静默删库/重建 | 后 v6 各块均为增量式（建表/建索引/游标补写），无删库；**例外与出处**：① pre-v6 打开即重建（`migrate.ts` 注释「Fresh install or pre-v6: drop everything」——历史明示决策，影响面=仍停留 v<6 的极老用户）；② 镜像库的 `sync` 模式按语义删除缺失键（ADR-028 D1：镜像=权威快照，目标库可删三文件重建，见 guide §5）——非用户数据的静默删除 | ✅（例外均已文档化） |
| 7 | 破坏性操作前文档化备份/恢复 | WebDAV 备份链：ADR-027（预检/完整性/verified 语义）+ `docs/local-stack-guide.md`（镜像重置、三凭据 opt-in 等）；`risks-and-deferred.md` 登记未动工面 | ✅ |

## 3. 备份行为面（扩展 WebDAV 链）核点

| 行为 | 测试证据（run40 内含） | 结论 |
|---|---|---|
| 全量上传：指纹稳定、verified、无 `.tmp` 残留 | `webdav-full-pipeline.spec.ts` A（全量本地→云；同文件 B 以 28,709 条量级回灌） | ✅ |
| 下载预览 + 确认落库（跳过语义精确） | 同 B | ✅ |
| 双向 sync：并集守恒、pushed/pulled 精确 | 同 C | ✅ |
| 失败路径显式失败并**翻转 verified** | 同 D（数据与 manifest 不符 / 版本过新） | ✅ |
| 代际偏斜自愈（陈旧 meta vs 完整 ZIP；含 gen-1 旧算法逐代识别） | `webdav-full-pipeline-heal.spec.ts` F / G | ✅ |
| sync 收敛（并集不拒、meta 随上传收敛） | 同 H | ✅ |
| 边界守卫：>50MB 拒收、>100k 条读写两侧拒、UTF-8 中文/emoji 保真、空集、缺文件、非 ZIP | `zip-utils-boundaries.spec.ts`（9 例） | ✅ |
| 设置恢复侧逐键类型校验（含凭据面） | `x26a-restore-settings-validation.spec.ts`、`webdav-settings-backup.spec.ts` | ✅ |

## 4. 发现与触发条件（无新增缺陷；两条 N/A/边界面明确触发点）

1. **SQLite「从旧版升级」当前 N/A**：登记表仅 v1 ⇒ 不存在旧版可升。轴已就绪（版本化+事务），**v2 落地时必须补「v1→v2 升级保数据」用例**——列为迁移触发条件。**（2026-10-11 关闭：v2（平台×类型多表 + rating 整数化）已落地，用例已补——`migrations.spec.ts`「旧版升级」+「不可派生行拒迁守卫」，见上表判据 4。）**
2. **IDB 迁移失败策略=警告不中止**（`preventDefault` + warn，保可用性优先）：部分拷贝/回填失败会留在库里（各块均有守卫与日志）；测试钉住冲突/陈旧拷贝/脏值三类策略。属明示设计取舍（代码注释），非缺陷。
3. **pre-v6 重建例外**（见 §2 第 6 条）：历史决策保留；如未来要回收此面，需先补 v1–v5 升级路径——当前无证据表明有活跃用户受影响。
4. **镜像销毁语义边界**：`sync` 删缺失键与「删三文件重置」都只作用于**可重建镜像**；权威数据在扩展 IDB 与 WebDAV 备份。与 D1（web/mcp 只读）一致。

## 5. 执行证据锚点

- 成文当期全量复跑：**run40**（npm ci → type-check×5 → 16 门禁 → build/web-build → web-e2e 5 → unit 2960 → e2e 268，全绿；仅 `ds/format` 两只本机 CRLF 检出伪红，LF 中性判据绿；后续轮次见同名台账链）。
- 本复审涉及的 spec 均在该轮 unit 2960 之内执行通过；编号态台账见 `.um.agents/tmp/p52b-run40-ledger.txt`（agent 侧留档）。
