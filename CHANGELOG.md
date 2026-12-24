# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [5.20.1] - 2026-12-24

### 修复

- **色花堂发布包缺失 overlay CSS**：v5.20.0 的 Chrome/Firefox ZIP 未生成 `sehuatang-css/overlay.css`，插件在色花堂各页 fail-closed 还原原页面并丢失全部特效；WXT `build:before` 统一生成静态 CSS，release/CI 增加产物完整性校验
- **色花堂搜索页分页回退**：优先读取底部 `.pgs.mbm` 分页、隐藏全部原生 `.pgs`；仅上下页链接的分页不再被丢弃

## [5.20.0] - 2026-12-24

### 新增

- **本地后端中台化**：`apps/server` HTTP 核心迁至 Fastify 5 + zod（ADR-118），保留全部 wire 契约与安全/可靠性语义；新增服务流注册中心（`flow/`，内置 6 条流）与服务流事件 outbox（v13 起持久化，ADR-121），接入层插件化（Host 白名单/安全头/可选 service token/限流/体限/压缩/错误处理）
- **数据仓库分析检索面**：`/api/warehouse/overview|search|events` + `@umm/contracts/api-warehouse` 响应契约（ADR-118/119）；概览按类型/状态/平台聚合，跨实体检索覆盖 media 与全部镜像表（LIKE 元字符字面化）；Web 新增「数据仓库」视图（概览卡、分布条、检索结果深链接、服务流事件）
- **SQLite 分析索引（schema v12）**：media 四条与列表 ORDER BY 同键序的索引 + 派生记录表逐表 `updatedAt` 索引；`EXPLAIN QUERY PLAN` 证明排序/筛选走索引（ADR-119）
- **持久化事件 outbox + 活动分析（schema v13）**：服务流事件落 `flow_event`（seq/id/at/type 索引，30 天保留，重启仍可回看），概览新增近 7 日 UTC 活动聚合与 Web 活动面板；media status/rating 增加 SQLite 值域触发器（ADR-121）
- **派生表值域触发器（schema v14）**：全部「平台×类型」记录表补 status 0–3 / rating 0–10 触发器，新表建表即带（ADR-122）
- **跨实体检索分页**：`/api/warehouse/search` 支持 `offset`/`source`/`hasMore`；派生表 UNION 内层补 `key` 决胜；Web 每页 10 条 + 「加载更多」（ADR-122）
- **媒体条目 CAS 删除**：`DELETE /api/media/{id}?expectedVersion`（204/400/404/409），同事务级联 `mark_links` / `media_provider_link` / `media_operation`；Web 详情抽屉二次确认删除、409 冲突恢复（ADR-123）
- **深度分析面板（schema v15）**：概览新增评分 11 档、年份 Top10、题材 Top10（JSON 容错）、高分榜 5 条；Web 四块新面板，高分榜可打开详情；media year/runtime 增加 SQLite 值域触发器 + `idx_media_year`（ADR-124）
- **媒体库备份导出**：`GET /api/media/backup` 返回 marks 定义 + media/links/markIds 快照；电影墙「导出备份」直接下载 JSON（ADR-125）
- **媒体库备份导入**：数据仓库「导入备份」增量回灌（标注按名映射、link 409 跳过、不覆盖现有条目）；导出→删空→导入 round-trip e2e（ADR-126）
- **年份筛选与 facets（schema v16）**：`GET /api/media/facets?kind=` 返回题材/年份计数；`GET /api/media?year=` 精确筛选；电影墙筛选面板年份选项来自服务端；`idx_media_kind_year`（ADR-127）
- **题材 chips 改服务端 facets**：筛选面板题材选项/计数来自全库 facets（Top14 + 已选保留），移除客户端已加载页统计，>200 条库不再缺选项（ADR-128）
- **数据完整性审计**：`GET /api/warehouse/audit` 只读检查 SQLite quick_check、schema、media 缺标题/缺链接/元数据越界、mark 孤儿关联、记录表越界、事件 outbox；数据仓库新增「运行审计」面板（ADR-129）
- **删除可撤销**：删除成功 toast 6 秒内「撤销」，用删除前媒体+links+marks 快照重建（新 id；locked/打标恢复；无 schema 变更，ADR-130）
- **MCP 数据仓库工具**：新增 overview / search_warehouse / audit / events / export_media_backup 只读工具，工具面 6→11；仍只经 HTTP、不触库（ADR-131）
- **筛选降级与年份排序**：facets 为空（dev mock/端点失败）时年份/题材选项从已加载 entries 兜底；列表新增 `sort=year`（未知年份最后）与「年份」排序（ADR-132）
- **年代筛选**：`GET /api/media?decade=YYYY`（10 年区间，必须 10 的倍数）；筛选面板新增「年代」下拉（2010–2019 等），与精确年份/年份排序互补（ADR-133）
- **备份原子导入**：`POST /api/media/backup/import` 在单事务内映射标注/新建主体/重建 link 与打标；link 冲突计 skipped，意外错误整批回滚；Web 导入从逐条请求改为一次 POST（ADR-134）
- **孤儿标注关联清理**：审计发现 `mark_links` 孤儿后可显式确认清理（`POST /api/warehouse/audit/cleanup`）；只删 mark/media 已不存在的行，有效关联保留（ADR-135）
- **provider 孤儿关联审计/清理**：audit.media 增加 orphanLinks；同一清理端点顺带删除 media 已不存在的 media_provider_link，释放被占用的平台标识唯一键（ADR-136）
- **年份分布下钻**：数据仓库年份条形改为原生按钮，点击切到电影墙并预置 `year=` 筛选（一次性 preset，重复点击仍生效，ADR-137）
- **评分分布下钻**：1–10 分桶改为原生按钮，点击切电影墙并预置 `minRating=`；0 分桶保持只读（ADR-138）
- **题材分布下钻**：题材 Top10 行点击切电影墙并预置单题材 `genres=` 筛选；空态保持只读（ADR-139）
- **深度完整性审计**：审计端点支持 `deep=1`（integrity_check）；Web 面板增加「深度检查」复选框，默认仍 quick_check（ADR-140）
- **审计报告导出**：审计结果可下载 `umm-audit-YYYY-MM-DD.json` 快照，按钮在未运行审计时禁用（ADR-142）
- **平台分布下钻**：`/api/media?platform=` 按 provider link 过滤；平台分布点击切电影墙并预置平台筛选（ADR-143）
- **平台筛选 chip**：平台预设进入筛选面板，点击只清除平台维度，不影响年份/题材/评分等其他筛选
- **MCP 平台过滤**：`list_media` 增加 `platform` 入参，与 Web/API provider link 过滤口径一致（ADR-145）
- **MCP 日期过滤**：`list_media` 增加 `year` / `decade` 参数，与 Web/API 年份口径一致（ADR-146）
- **MCP media facets**：新增 `get_media_facets(kind?)`，agent 可读取全库题材/年份/平台计数（ADR-147）
- **MCP 深度审计**：`get_warehouse_audit({deep:true})` 可显式请求 SQLite integrity_check，默认仍 quick_check（ADR-148）
- **类型/状态分布下钻**：点击类型或观看状态条目切电影墙并预置 `kind`/`status` 筛选（ADR-141）
- **Web 视图级词典**：按需视图自带三语词典并经 `registerMessages` 注册（ADR-120），数据仓库 60+ 键不进入首屏主词典
- **设计系统守卫**：密度档精确集合（缺档/多档/重复档）、角色行高禁止被固定 `leading-*` 覆盖、星级字号刻度、逐探针断言对账、orphan/arch 注释感知导入图、扫描根 fail-closed（ADR-095/096/104/105/106/108）
- **打包治理**：`package:*` 只做版本 + 全新构建 + ZIP，不再自动 `git add/commit/tag`（ADR-097）
- **Web 记录视图**：会话级状态保持筛选/页码/选中；按需加载 + 首屏后空闲预取；首屏独立预算（290 KB raw / 76 KB gzip）（ADR-094/098/111/112）
- **可访问性**：popup/options 切换语言时同步 `<html lang>`（ADR-100）；系统「降低透明度」时顶栏退化为不透明底并去掉模糊（ADR-117）

### 变更

- **Web 导航三视图**：我的媒体库 / 记录镜像 / 数据仓库；视图偏好持久化扩展到 `warehouse`，`index.html` 首帧标题字典同步
- **分析口径契约化**：`watched` 只认 `status=2`、均分只算 `rating>0`、`byStatus` 固定 0..3 四档、平台分布分母=关联数；检索结果的 media `url=null`、海报走 `posterUrl`（不再冒充外链）
- **数据仓库 schema 升至 v13**：`/health` 与 web 记录镜像显示 schema v13；事件列表从「本次进程」变为「最近 30 天」
- **数据仓库 schema 升至 v14**：记录表值域收紧；检索响应新增 `hasMore`（Web 客户端同步，旧只读消费者忽略新字段仍可用）
- **媒体库补齐删除**：误建/废弃条目可从 Web 详情直接删除，平台标识随关联释放、可重新挂到新主体
- **数据仓库 schema 升至 v15**：year 1800–2200 / runtime 0–10000 直写收紧；分析面从「规模/状态」扩展到评分、年份、题材与高分榜
- **媒体库可备份**：删除/迁移前可先导出完整媒体库 JSON；导入（restore）留待下一轮，格式已带 `formatVersion`
- **备份可恢复**：同一 server 上导出→删空→导入可恢复主体/关联/打标；无平台标识条目重复导入会新增副本（确认框已提示）
- **筛选选项不再受分页影响**：年份选项来自服务端 facets（ADR-127），并新增年份精确筛选
- **题材选项也不受分页影响**：题材 chips 与计数切到 facets（ADR-128）
- **库可体检**：数据仓库按需运行完整性审计，问题计数/明细可直接查看（ADR-129）
- **误删安全网**：删除提示支持撤销（ADR-130），恢复后重拉列表/统计
- **Agent 可读分析/审计/备份**：MCP 工具面扩展到 warehouse/audit/backup（ADR-131）
- **筛选面板不再因 facets 失败变空**：entries 兜底 + 年份排序（ADR-132）
- **按年代浏览**：年代下拉 + 年份排序（ADR-133）
- **备份恢复原子化**：导入一次请求、成功全量/失败全回滚（ADR-134）
- **审计可一键清理孤儿标注关联**：确认后删除无主 mark_links（ADR-135）
- **平台标识无主关联也可清理**：释放被孤儿 provider link 占用的唯一键（ADR-136）
- **看到哪年点哪年**：年份分布点击直接过滤电影墙（ADR-137）
- **高分桶直达**：评分分布 1–10 分可点击过滤，0 分不产生伪筛选（ADR-138）
- **题材直达**：点击题材即可过滤电影墙（ADR-139）
- **完整库深检**：需要时在审计面板勾选深度检查（ADR-140）
- **审计快照可留存**：导出 JSON 供人工分析/归档（ADR-142）
- **平台直达**：点击平台分布即可过滤该平台的媒体（ADR-143）
- **类型与状态直达**：数据仓库类型/状态条目可直接下钻（ADR-141）
- **设计语言统一**：角色行高由 `text-ui-*` 唯一提供；列表徽章与视频状态浮层统一走 `--umm-status-badge-font-size` / `--umm-ink-on-fill`；`wish` 语义统一为 violet（ADR-095/109/110）
- **豆瓣 CSS 资产化**：45 个 CSS chunk 构建前同步到 `publicDir`，运行时按页拉取；共享 chunk 缺失 fail-closed（ADR-086/092）
- **色花堂/列表注入层**：CSS 模板注释出包、状态徽章并入令牌、早期入口叶片化（ADR-099/103/113/114）
- **活文档回正**：DESIGN_GUIDE / web-ui README 对齐当前 CSS 管线、令牌与目录结构，并新增防漂移守卫（ADR-102）

### 修复

- **色花堂搜索页全过滤后丢失分页**：搜索结果全部来自无关分区时，空态分支只保留搜索入口，站点分页数据被丢弃、后续页有效结果不可达；现保留 pager（真实空结果仍仅搜索）
- **服务流事件 `limit=0` 返回全部**：`EventLog.list()` 的 `slice(-0)` 等价 `slice(0)`，已显式短路并由单测钉住
- **限流 env 空串静默关闭**：`UMM_SERVER_RATE_LIMIT_MAX=""` 曾被 `Number("") === 0` 当成「不限流」；现与 HOST/DB 同口径 fail-closed
- **数据仓库检索字段错位**：旧实现把 media 海报塞进 `url`，UI 会当外链渲染；现按来源分离 `url` / `posterUrl` 并校验 http(s)
- **Web 过滤 A→B→A 竞态**：旧请求返回后不得覆盖当前筛选（ADR-093）
- **记录视图切换丢状态**：电影 ↔ 记录不再重置筛选/页码/选中（ADR-094）
- **X136 密度阶梯冷启动**：先等异步正文挂载再读字号，消除全量套件假红（ADR-101）
- **WebKit 冷启动对话框**：跨引擎冒烟给 CreateMovieDialog 15s 冷 chunk 预算（ADR-107）
- **设计令牌漂移**：密度档、角色行高、星级字号、自定义字体属性全部纳入 `ds:check`（ADR-095/104）
- **打包误发旧产物**：`package:*` 先写版本再构建，禁止自动提交/tag（ADR-097）

### 性能

- **Web 首屏在新增视图后仍守预算**：视图 chunk 按需加载 + 视图级词典注册，首屏 JS gzip 73.7 KiB ≤ 74.0 KiB 棘轮（ADR-111/120）
- **内容脚本体积 1398 → 1201 KiB（−197 KiB）**：zh-HK 词典派生（−~19 KiB/入口）、early 只带首帧字幕、早期入口叶片化、CSS 注释出包、状态令牌化（ADR-099/103/113/114）
- **豆瓣主包 740 → 671.7 KiB**；**色花堂主包 198 → 155.7 KiB**；**douban-early 68.3 → 19.5 KiB**；**sehuatang-early 28.6 → 9.8 KiB**
- **Web 首屏 raw 306 → 283.6 KB（−22.4） / gzip 92.5 → 86.6 KB（−5.9）**：记录视图按需加载 + 空闲预取（ADR-098/112）

## [5.19.0] - 2026-11-28

### 新增

- **本地媒体管理**：新增本地 SQLite 服务与 Web 管理界面，支持媒体海报墙、搜索筛选、详情编辑和自定义标注
- **扩展数据分析与同步**：新增统计仪表盘和本地服务器镜像，可查看记录趋势并手动同步扩展数据
- **MCP 只读接入**：允许 MCP 客户端查询本地媒体、观影记录与标注
- **数据维护工具**：新增媒体批量导入及数据库备份恢复能力

### 变更

- **界面体验统一**：扩展、浮层与 Web 管理界面统一采用 iOS 风格视觉，并优化大屏排版与响应式布局
- **Web 首屏优化**：按需加载详情交互并精简多语言运行时，降低首屏资源开销
- **跨工作区整理**：将项目组织为 npm workspace monorepo，集中共享领域模型、数据契约与 UI 基元

### 修复

- **稳定性与交互修复**：修复多语言实时切换、列表翻页、记录保存与数据库恢复等边界问题
- **旧版数据库迁移备份**：修复早期数据库版本的合法备份被误判为不可用并删除的问题，确保升级前保留可恢复快照
- **数据库恢复完整性**：恢复时同时隔离原库的 WAL/SHM 文件，恢复结果严格来自所选备份，保留的原库证据保持完整
- **本地服务访问边界**：拒绝非本机 Host 的请求，防止同一浏览器中的其他网站直接操作本地媒体库

## [5.18.1] - 2026-10-06

### 新增

- **WebDAV 同步三操作重写（ADR-027）**：只读预检 + 逐表对照确认对话框（含同步目标可见化）+ 预检指纹（STALE_PLAN 防护）+ 原子上传（暂存 + MOVE，坚果云 409 自动降级直传）+ 写后回读复核（`verified`）+ 写操作单飞锁 + 失败如实上报（`failedDatasets` / `skippedRecords` 全部折进结果）
- **备份格式版本轴**：`dataVersion` 1→2 + 哈希算法生成表（gen-1 ≤5.18.0 / gen-2 当前）与逐代识别——gen-1 旧备份自愈采纳而非误判损坏；旧扩展读新备份得到明确更新提示
- **代际偏斜自愈**：完整一代 ZIP 一律采纳（「云端覆盖本地」幂等可重复；「同步」为逐记录较新者胜并集），云端 meta 随上传收敛
- **云端质疑与纠错**：meta 声明计数 ≠ ZIP 实际内容 ⇒ 结果消息显式回报（声明 X / 实际 Y）并以上传纠错 meta
- **遗留成人表救援**：SW 启动时把遗留 `sehuatang_avids` 残留记录幂等补进 `jav_ids`（只增不删，不阻塞打开）
- **诊断脚本**：`scripts/repair-webdav-meta.mjs`（逐表打印 meta 声明 vs ZIP 实际；哈希实现与扩展双代逐字节 parity 守卫）

### 修复

- **unlimitedStorage 权限缺失**：IndexedDB 属 best-effort 存储，磁盘压力下可被 Chrome 驱逐——补权限后存储转为持久（「数据清零」候选成因）
- **neodb-push 后台 toast 消息从未发出**：`retries` 是尝试次数而非额外重试次数，传 0 一次都不发

## [5.18.0] - 2026-10-01

### 变更（内部重构）

- **D6/D7/D8 收官**：七层骨架与 provider 三件套（transport/mapping/index）落地并由 `arch:check` 强制；God 文件拆分清零（`size:check` 棘轮）；`umm` 前缀统一与注入样式作用域收口（`scope:check`）；Oxfmt 全仓统一格式化（`format:check`）
- **门禁体系 6 → 16 道**：新增 orphan/any/isolation/console/cjk/size/doc 七道守卫（棘轮基线只降不升），全量接 CI Static Gates
- **Vapor 渲染模式全量**：SPA 62 + Douban overlay 44 = 106 SFC；移除 `lucide-vue-next` 依赖（图标内联）

### 修复与优化

- **实时刷新广播双腿修复**：MV3 下 Service Worker 的 runtime 消息不投递内容脚本，「任意入口写库 → 注入 UI 免重载响应」恢复可用
- **失败路径强化**：读失败不清淡化标记（重试梯子）、overlay 挂载失败可重试、confirm 双击竞态、LRU 空串键、WebDAV 401 不再误报成功、无效记录键不再写库
- **安全收口**：下载协议白名单（封 `javascript:` 注入）、WebDAV 恢复逐键 fail-closed、宿主 URL 白名单 `safe-url`、NeoDB Token 退出默认备份（导出/导入双向 opt-in）
- **性能**：IndexedDB v15 adult 三表 `avId` 索引回填（消除全表扫描）、PT 淡化分帧与行记忆化、批量 DOM 写入分片
- **i18n**：Douban overlay 数据层发键、zh-HK 降级修复、early 壳副标题入词典
- **测试**：unit 2791 passed / 0 failed（历史首次全绿）；真实浏览器 e2e 体系建立

## [5.17.2] - 2026-09-25

### 新增功能

- **WebDAV 凭证可选恢复**：导出/导入共用「包含 / 恢复 WebDAV 凭证」开关；导出写入明文凭证（确认后），导入在确认后恢复 URL/用户名/密码。默认关闭，恶意备份仍无法注入凭证

### 修复与优化

- **导入设置即时生效**：导入不再绕过 SettingsCache，主题/Token 等设置无需重启 SW
- **NeoDB 请求超时**：单次 30s 中止，挂死主机不再拖住后台
- **调度隔离**：导出/统计/全量读取/WebDAV/导入走独立 bulk 队列，不再阻塞日常读写
- **数据写入不可变**：put/batchPut 不再改写调用方对象
- **PT dimmer**：单条记录变更只重扫相关行
- **豆瓣相关图升尺寸**：剧照/预告缩略图统一走 `upgradeDoubanImageSrc`

### 变更（内部重构）

- 依赖安全升级（adm-zip 0.6.1 等）；type-check 覆盖 tests/scripts

## [5.17.1] - 2026-09-23

### 新增功能

- **活跃度热力图智能天数挡位**：按热力图容器宽度在挂载时自动选择 90/150/365 天（无横滚可容最大挡，阈值约 264/408/888px），窄窗避免强制横滚、宽窗用满全年；手动切换优先，窗口缩放不重算

### 修复与优化

- **活跃度热力图内边界**：网格增加左右/下部 8px 内边距（border-box），单元格不再贴卡片内容边缘
- **活跃度 tooltip 小屏裁切**：居中气泡按视口夹紧（先量宽再显示），左右缘单元格的日期/次数不再被切掉

## [5.17.0] - 2026-09-20

### 新增功能

- **B站 listing dimmer 多页适配**：`bilibili-homepage` 覆盖 `space.bilibili.com` 个人空间（主页 / 合集列表 / 合集详情 / 投稿视频）与 `search.bilibili.com`；卡片识别优先 `data-bsb-bvid`（空间页），搜索页 href 兜底（含协议相对 `//www.bilibili.com/video/BV…`）；查询改为批量 `DB_GET_BULK`（`movie::` decision-3 键）；SPA 路由观察（pushState/replaceState/popstate + 轮询）；`wxt.config.ts` host_permissions 增加 space 域
- **dimmer 样式手术式收窄**：注入 CSS 只作用 `.bili-video-card.umm-viewed` 与 JS 打点的 `.umm-bili-dim-shell`，**禁止**全局 cover `position:relative` 与 `:has` 外壳规则——实测会把搜索页 absolute thumbnail 打成 relative，造成卡片白块/布局错位；徽章仅在 computed `static` 的 anchor 上设 relative；外壳 dim 与卡片 dim **互斥**（shell XOR card，避免 opacity 嵌套相乘）

### 测试

- 新增 `bilibili-listing` 纯函数契约与 `bilibili-listing-layout` Chromium 布局用例（几何 / absolute thumb 回归 / 互斥 dim）

## [5.16.1] - 2026-09-19

### 修复与优化

- **豆瓣 CDN 图片尺寸 xl→x**：大量豆瓣 CDN 图片不再支持 `xl` 尺寸，详情页海报/推荐封面与剧照图库升图目标改为 `x`；升图逻辑收敛为 `content/douban/shared/image-size.ts` 的 `DOUBAN_IMAGE_SIZE` 单一常量，后期只需改一行

## [5.16.0] - 2026-09-11

### 新增功能

- **色花堂搜索词回填**：搜索页灵动岛内的搜索组件此前是空输入框——现从结果页 URL 提取当前关键词并**预填**（**`kw` 优先**（.localref 夹具 `saved from url` 核实结果页实态：`…&searchsubmit=yes&kw=自行打包`），`srchtxt` 兜底（站点搜索表单/高级筛选链接与本扩展 `buildSearchUrl` 生成形态）；`URLSearchParams` 自动解码百分号编码；两者皆缺时退化到页面「结果:」h2 关键词）；新增纯函数 `extractSearchKeyword`（url.ts，5 例单测：kw 解码 / srchtxt 兜底 / 双参 kw 优先 / 空白→'' / 非法 URL→''）；`buildSearchBox` 增 `value` 预填参数、`buildFloatbar` 透传 `searchValue`（空结果分支同享）
- **色花堂灵动岛内部布局微调**：岛内控件统一**胶囊圆角**（操作按钮/搜索输入/页码/跳转框 → `999px`，与胶囊形岛体外形收敛）；岛体与岛内间距收紧（岛 `padding` 8→6px、`gap` 8→6px，岛内分页组 `gap` 4px）；**隐藏舱可访问性修复**——非当前舱除 `opacity:0` 外增加 `visibility:hidden`（延迟到淡出结束才生效，不打断摩天轮动画）并同步 `aria-hidden`，**键盘 Tab 与读屏不再进入不可见舱**（此前仅 `pointer-events:none`，隐藏控件仍可聚焦）；舞台 `min-width: clamp(172px,26vw,240px)` + 居中，两舱宽度差收敛、轮替时岛宽跳变变小；岛内 `:focus-visible` 焦点环（悬浮岛上的默认 outline 易被裁切）
- **色花堂 header top center 簇 + 灵动岛摩天轮轮替**：`.umm-sht-row--context` 改**三列网格**（`1fr auto 1fr`，真正的水平居中，非 space-between 等距近似），新增 `.umm-sht-center` 中列承载 **🏠 首页 + ☰ 菜单**（列表页从 actions 组拆出；搜索/首页动作全部上移 → `row--nav` 整行移除、header 收为单行，仅列表页保留 nav 行给 返回/发新帖/复制磁力）；**灵动岛摩天轮轮替**——搜索舱（恒上舱）与分页舱（恒下舱）入 `.umm-sht-island-stage`，`data-umm-slot`（active / hidden-up / hidden-down）唯一决定位置：**有分页时策略性优先展示分页舱**（分页是浏览主路径），`⇅` 轮替控件（`sht.island_switch` 四语言）一键切换，切换时一舱滚出、另一舱滚入（transform + opacity 方向性过渡，单次赋值即完成、无 double-rAF 时序依赖；reduced-motion 降级）；仅一方在场（首页/空结果搜索页/单页论坛）不建舞台与控件，`show()` no-op；`buildFloatbar` 返回 `FloatbarHandle{pill, mode, show}`（调用点同步为 `island.pill`）
- **色花堂 header 右上角统计区 + 双 box 分装**：`.umm-header-info`（本页状态）与 `.umm-sht-stats`（全局三段）统一收进 `.umm-sht-stat-area`（`margin-left:auto` 整组推至 header 右上角，窄屏随行整组换行），两者共用 box 面样式（边框 + raised 底 + 8px 圆角 + caption 字号，右上一目了然）；**本页状态统计与日系/欧美/帖子统计正式分成两个 box div**（列表 = 本页已看\|本页隐藏 + 全局三段；搜索 = 本页已看 + 全局三段；首页 = 仅全局三段——导航层无本页概念）；左侧上下文文本（搜索页计数 + 过滤注记 / 首页站点统计）改用 `.umm-sht-context`，动作组回归 `row--nav` 右对齐（列表/搜索/首页三页 header 同构）；列表页 mount 优先整组取 `.umm-sht-stat-area`（无则回退单 box，夹具兼容）；i18n 键原地重构：`Header Info` → `sht.page_box`、`sht.page_stats` → `sht.page_watched`（零死键）
- **色花堂非论坛页 header 两行重构 + 统计信息补齐**：搜索/首页 header 从「信息一行 + 动作组孤行」的松散结构改为与列表页同节奏的两行分区——上行 `row--context`（信息左 ｜ 动作右，space-between），下行统计行；**搜索页补统计行**（`sht.page_stats`：本页已看 N｜日系｜欧美｜帖子——本页已看读 DOM 类状态，初检 dim 与点击 dim 后即时刷新（`initSearchClickDimmer` 加 onDim 回调），全局三段走 `ADULT_AV_STATS` 单次拉取、失败降级空态；搜索页无隐藏特性故无「本页隐藏」段）；**首页补全局统计行**（`sht.global_stats`：日系｜欧美｜帖子——导航层无本页概念，用户裁决不含本页段），站点统计保持上行；两键 ×4 语言
- **色花堂 header 紧凑化 + 灵动岛自适应打磨**：header 双行纵向留白与区域间距收紧（`--sht-pad-y` 0.9vw 档 / `--sht-gap` 1vw 档，上下行与组件间隙同源变量，消除区域观感差异），控件高度全面统一 28px（选项卡胶囊 / 操作按钮 / 搜索输入 / 分页页码 / 跳转输入，消除行内基线错位）；新增「首页」按钮（`buildHomeLink`，🏠 图标零文字，href=forum.php）接入列表/搜索页 header（首页本身不加，自链无意义）；灵动岛瘦身——返回/发新帖移出岛体（header 操作组已持有，重复入岛只会撑宽岛体、窄屏溢出），岛组成收敛为搜索+分页；岛内搜索框 focus 动效自适应（静息收窄 clamp(96px,12vw,160px)，focus 平滑展开 clamp(140px,26vw,240px)，blur 收回）；窄屏（≤640px）防溢出——岛内分页计数器与跳转输入隐藏，页码 + ‹ › 上下页图标保留（导航能力不降级，overflow-x 仅作最后兜底）；上下页图标按钮补 aria-label（读屏可达）
- **色花堂灵动岛全面布局重构（全站浮动 UI 统一）**：新增 `buildFloatbar` 统一岛合成器（搜索框 → 分页 → 动作固定组合序，全空 → null 不渲染空岛），列表/首页/搜索三页全部挂岛——列表页岛 = 搜索+分页+返回/发新帖；搜索页岛 = 搜索+分页（空结果分支退化为仅搜索，仍可改关键词重搜）；首页岛 = 仅搜索（导航层）；**搜索框全面撤出 header**（岛是全站唯一搜索入口，治三页 header 搜索框与内嵌分页的组件堆砌）；`.umm-sht-shell--list` 语义升级为 `--island`（底部遮挡补偿 padding 作用任何挂岛页面），岛内搜索框宽度收窄子规则（搜索+分页+动作同排 96vw 预算内不溢出），旧 `.umm-sht-search-pager` 内嵌分页容器废除；**端到端渲染测试落地**（`sehuatang-render.spec.ts`：jsdom 全局注入 + shadow overlay 内真实运行编排入口）覆盖岛组成随场景合成、header 无搜索框、噪音分区过滤、空态两分支、DOM 守卫 dismiss、`--island` 挂钩全链路；顺带修复过滤注记永不渲染的缺陷（`buildHeader` 调用未传 `filteredCount`）
- **色花堂搜索页三态打磨（分区过滤 / 全空反馈 / 点击 dim）**：搜索结果按「所在分区」过滤无关分区——`forum-143`「求片问答悬赏区」等噪音条目不再渲染（清单 `SEARCH_NOISE_FORUM_IDS` 以 extract-search 为单一事实源，.localref 夹具逐条核实：forum-95「综合讨论区」等正常分区保留；扩展点即清单追加）；header 注记已过滤条数（过滤透明化，防「已过滤」被误读为「站点没结果」）；过滤后 0 条或站点空结果 → 复用列表页空态插图，文案区分两种情形（「没有搜索结果」/「结果均来自无关分区」，四语言），`buildEmptyState` 加自定义文案参数（列表页默认行为不变）；守卫放宽为「#threadlist 与结果 meta 双双缺失才 dismiss」（空结果页确切 DOM 无夹具，宽容托管）；**点击 dimmer**：点击卡片标题链接立即落 `.umm-viewed`（同 tick、新标签页打开前生效），**不落库**——写入仍由目标帖子页静默记录负责（与列表页 dimCardsVisually 契约一致），搜索页无磁力无复制落库路径，不受列表页 `shouldDimOnNavigate` 资格收窄约束，点击即 dim；**搜索框补齐**：搜索结果页原生无 `#scbar`（夹具实证，全站唯一没有搜索入口的页面），header 工具行重建搜索框（搜索最前置，与首页同款；action 缺原生表单时回退 Discuz 通用形态）
- **色花堂搜索组件重建**：overlay 取代原生 `#scbar` 后搜索入口一度缺失，现于导航行（选项卡与操作组之间）重建搜索框——回车或 🔍 按钮发起跳转；GET 契约按站点结果页链接形态推导（`search.php?mod=forum&srchtxt=<encoded>&searchsubmit=yes`），action 优先读原生 `#scbar_form`（缺失时回退 Discuz 通用形态），关键词空白静默 no-op，仅放行 http(s) 目标；首页 overlay 操作组同款接入；四语言 placeholder/按钮文案

- **色花堂列表页「全部已看过」空态**：hide ON 且本页条目全部被隐藏时（初始不渲染的整页已看，或运行时切换后渲染卡全为已看），网格区域呈现 eye-off 大插图 + 双行提示（「全部已看过 / 如需显示，请在菜单中关闭隐藏已阅」，四语言）；空态挂撤随 `updateHeaderInfo` 刷新——初始挂载 / AJAX 分页 / 菜单切换与运行时标记三处状态变更的汇合点，新未看卡到达或切回 hide OFF 即自动撤销；隐藏语义三态严格区分（初始隐藏=不渲染、运行时隐藏=`display:none`、运行时标记=只 dim 不隐藏不计入），空版块（grid 空且无隐藏事实）不误报；视觉全量 `--usl-*` 令牌（明暗双主题自适应 + reduced-motion 守卫），`role="status"` 供读屏播报
- **色花堂风控页（年龄门）识别与重建**：任意路径可返回的风控文档（`.localref/风控校验.html` 形态：`div.domain` 大字标题 + 双语 `a.enter-btn` 进入按钮 + 警告块）不再以原生白底样式裸奔——主入口以 DOM 双标记检测（`div.domain` + `a.enter-btn[href]` 双 AND；URL 判型对它失效，故优先级最高，帖子页静默记录也让位），重建为主题化 overlay 面板（域名大字 / 主+次进入按钮 / 警告块，`--usl-*` 令牌明暗双主题）；**进入按钮点击委托回原 DOM 按钮**——站点 JS 把 `.enter-btn` click 绑定为「写 safeid cookie + 重载当前页」，是通过风控的唯一途径，绝不复刻 cookie 逻辑（原元素缺失才退化 href 导航）；命中早期入口 matches 的路径直接接壳（与列表/搜索/首页同款零 FOUC），其余路径经共享 `createOverlay` 自建；主入口 matches 扩为 4 域全路径通配（判型内化到 main，非托管页零副作用）
- **色花堂首页 overlay 重建**：首页（`/`、`/index.php`、`/forum.php` 无 `mod`）从原生 Discuz 分区表格改为现代 card grid——按「分区标题 + 子版块卡片」结构组织，站点全部分区（分区名从 DOM 动态提取，以站点实际分区为准）的所有子版块以同款 `umm-card` 视觉呈现；卡片显示今日新增徽标（`forum_new.gif` 二态判定）、主题/帖数、最后发表（外链版块透传「链接到外部地址」原文）；导航层纯读，不触已看库
- **色花堂搜索页 overlay 重建**：搜索结果（`search.php?mod=forum`）从原生 `<li class="pbw">` 列表改为现代 card grid——每条卡片呈现标题、回复/查看数（支持「N万」计数）、站点摘要位原文（隐藏提示或内容预览透传）、时间/作者；底部分页复用列表页 `buildPager` 组件（搜索页 `.pg` 结构与列表页同源，跳转模板由站点原 DOM 提供）；按需求**自动隐藏「所在版块」字段**（「求片问答悬赏区」「资源出售区」等与记录管理无关的分区噪音不再干扰阅读）
- **色花堂搜索页 dimmer 跨页打通**：搜索结果条目无磁力/详情子请求，dimmer 是唯一反馈；走 avId + TID 双键命中（与列表页 `collectThreadTrackKeys` 同款、字段语义对齐）——列表页写入的记录，搜索结果中能立即看到淡化（单向：搜索页只读不落库）

### 修复与优化

- **版本源漂移修复（发布前阻断项）**：`wxt.config.ts` 的 `const VERSION` 常量此前停留在 5.15.1，与 `package.json` 的 5.16.0 不一致——构建产物 `manifest.json` 的 `version` 字段会写成 5.15.1，与 Release 标签错位（Chrome 扩展更新判定依赖 manifest version，属发布前必须清除的阻断项）。根因是 `scripts/package.js` 的同步逻辑匹配 `version: '<ver>'`（更早期 manifest 对象属性写法），而 `wxt.config.ts` 早已改写成 `const VERSION = '<ver>'` → 匹配失败后走 `console.warn(...skipping sync)` 分支**静默跳过**，因此 5.15.1 那次 bump 也实际未同步成功。修复：`wxt.config.ts` 与 `package-lock.json` 两处版本字段对齐 5.16.0；`scripts/package.js` 匹配模式改为 `const VERSION = '<ver>'` 并补充注释说明失配历史，恢复官方 `npm run package:*` 升级链可用（四处版本源：package.json / wxt.config.ts / package-lock.json 两个字段）
- **umreview 审查整改（无阻断项）**：清理两条死 CSS（`.umm-sht-search-actions` / `.umm-sht-home-actions`——搜索/首页 header 改 top center 簇后已无生产者，src/tests 全库零引用）；移除 `buildFloatbar` 的 `actions` 死参数（岛内动作移除后无调用方，签名与文档同步收敛为「舞台 → 轮替控件」）；`extractSearchKeyword` 空值语义修正（`kw=` 视为缺省并回退 `srchtxt`——`||` 而非 `??`，补回归用例）；`withDimBatch` 增 rAF 可用性兜底（非视觉宿主退化为宏任务；不抽取 rAF 函数引用调用，规避 Illegal invocation）；controls / app-search 头文档同步 top center 簇与岛组成实态
- **色花堂 dimmer 提速**：① **批量上色免过渡**——新增 `withDimBatch(grid, apply)`（controls.ts，可测）：批量落 `.umm-viewed` 时给网格挂 `.umm-sht-dim-batch`（CSS `transition: none`）、下一帧 rAF 撤销，几十张卡同帧落类不再各播「0.18s opacity + 0.22s 图片 filter」的长尾动画（**首屏 dim 观感慢的主因**），单卡（点击/复制）动效不受影响；② **过渡表统一**——原 `.umm-card.umm-viewed { transition: opacity 0.3s ease; }` 用 transition 短写**整条覆盖**基类过渡表（顺带杀死悬停位移/阴影动效，且明暗态切换时过渡表突变）；改为 opacity 并入基类过渡表并提速到 180ms，`.umm-viewed` 只保留 `opacity: 0.5`；③ **已看态图片 filter 过渡缩短** 0.5s → 0.22s（`blur(14px)`/grayscale 的 filter 插值是 dim 动画最贵的一段；揭示动效仍走 0.5s 基类）；④ 搜索页初检 dim 循环：已看集**一次性大写归一化**（免逐卡两侧 `toUpperCase` 分配）+ 跳过已 dim 卡（点击标记）；列表页 `applyWatchedClasses` 键判定内联（免逐卡临时数组）；⑤ 统计刷新节流 250ms → **120ms**（点击 dim 后「本页已看」数字跟手）
- **色花堂灵动岛切换定位/边距修复**：① 岛 `overflow-x: auto` 会把 `overflow-y` 隐式提升为 `auto`（CSS Overflow 规范：一轴非 visible/clip 时另一轴的 visible 计算为 auto）→ 岛被变成**双向滚动容器**，摩天轮上下滚动的两舱被裁切并触发滚动条（「切换后上下边距出问题」的根因）；改 **`overflow-x: clip`**（clip 不触发另一轴提升）——纵向溢出不裁切，横向裁切仅作兜底、不引入滚动条；② 隐藏舱原以 `left:0; top:0` 锚定——绝对定位子项不受 `align-items/justify-content` 影响（贴左上角），且 `position: relative ↔ absolute` 不可动画 → 切换瞬间几何跳变（「定位不准确」的根因）；改 **`inset: 0` 铺满同一舱位 + 内部 flex 居中**，几何与激活舱完全一致、无跳位；③ 恢复岛水平内边距 `clamp(10px, 1.5vw, 14px)`（上一轮收紧过度导致舱内容贴边）
- **色花堂 dimmer 误触发修复**：仅 TID 且带磁力的卡片，点击标题跳转对应 tid 时不再直接进入 dim 待定态——`shouldDimOnNavigate` 现以「磁力在场一律不适用」为先（复制磁力才是自然落库路径）；适用面收窄为 ①仅 TID 且无磁力 ②有番号且详情已结束仍无磁力，回归测试锚定 TID+磁力 → 不触发（含详情已结束/未结束两变体）
- **色花堂 header 布局健壮化**：双行 header 全面换行友好化——行容器 `flex-wrap: wrap` + `min-width: 0`（长面包屑/长统计信息不再撑破）；`umm-header-info` 去 nowrap 并加字重 500（统计文本过细不再易读性受损）；多分区选项卡由纵向堆叠改为**单行横向滚动条**（`overflow-x: auto` + 细滚动条，分区再多也不抬高 sticky header 高度）；首页操作组同步允许换行，消除组件重叠与间距缺失
- **色花堂 overlay dark 色系调优（Radix 基准）**：dark 主题下高饱和蓝引发视觉刺痛，全量降饱和——`--usl-fill-primary` `#3a55ec`→`#3e63dd`（indigo-9，白字对比 5.21:1）；`--usl-accent` `#7e9bf9`→`#9ba8f0`（indigo-11 低饱和文本强调）；次级/弱化文本分别提亮至 `#a9b4c6`（raised 面上 ≈7.3:1，治「文本过细过亮」的读感模糊）与 `#8b98ad`（≈5.2:1，恢复真实层级差）；明色主题不动，令牌与豆瓣 overlay 共享全局单源

- **底栏「灵动岛」遮挡修补**：列表页 `.umm-sht-shell--list` 加上 `padding-bottom: calc(72px + env(safe-area-inset-bottom, 0px))`，网格最后一行卡片不再被底部分页悬浮栏压住（72 px = 浮岛高度 + 上下安全间距；safe-area-inset 兼容 iOS 底部手势区）；首页/搜索页无浮岛，不多留白
- **搜索页 tidKey 链路修复（umreview round 4）**：标题链接改取 `anchor.href` 属性（浏览器自动绝对化）——相对 URL 不再断链 `extractThreadTidFromUrl` 的 `new URL`，TID 双键与卡片锚点恢复；搜索结果字段语义与列表页 `SehuatangThread` 对齐（`tid` = `TID-<tid>` 键），`collectThreadTrackKeys` 直接消费，avId 条目不再丢失 TID 兜底键
- **首页构建健壮化（umreview round 4）**：图标态由提取层一次解出（`iconSrc`/`hasNew`），编排层零 DOM 重扫（消除选择器字符串拼接与 O(n) 全文档重扫）；构建过程 try/catch，异常时 `dismiss()` 还原原页；子版块链接/图标先相对解析再过 http(s) 白名单（相对 URL 不再静默失效）；`forum.php?gid=N`（分类聚合页）排除出首页判型；早期入口背景涂刷仅限 overlay 页（thread/`mod=user` 等非托管页视觉不再被改变）；入场级联抽共享 `runVisibleEntrance`（列表/首页/搜索三处复用）

## [5.15.1] - 2026-09-10

### 变更（内部重构）

- **环境统一到 Node 24 LTS**：新增 `.nvmrc` / `.node-version`（内容 `24`），`package.json` `engines` 收紧为 `>=24 <25` / `npm >=11`；CI（`ci.yml` / `release.yml`）改用 `actions/setup-node` 的 `node-version-file: '.nvmrc'`（版本单一事实源）；官方 actions 升到最新大版本（`checkout@v7` / `setup-node@v7` / `action-gh-release@v3`），消除 Node 20 弃用告警
- **依赖全面升级**：范围内依赖更新至最新（`vite` 8.2.2 / `vue` 3.5.42 / `vue-i18n` 11.4.10 / `vue-router` 5.3.1 / `vue-tsc` 3.3.11 / `@playwright/test` 1.63.0 / `reka-ui` 2.10.4 / `dompurify` 3.4.15 / `tsx` 4.23.13 / `sharp` 0.35.4 / `@types/chrome` 0.2.9）；`@types/node` 由 26.x 对齐到 **24.13.4**，与运行时 Node 24 一致（Node 24 引入的类型此前无法校验）
- **新语法 / 新 API 跟进**（运行时基线 = Chrome 119）：`tsconfig.target` ES2022 → **ES2024**；`handleAdultAvBatchAdd` 的手写 Map 累加分组改 **`Map.groupBy`**（派生与分组分离，`normalizeAvId` 只算一次）；`detail-loader` 与 PT `Semaphore` 的 deferred 改 **`Promise.withResolvers`**；3 处模板 ref 改用 Vue 3.5 **`useTemplateRef`**
- 暂缓项（已评估，非疏漏）：**TypeScript 7.0.2 不兼容** —— TS 7 为原生编译器，包 `exports` 不再暴露 `typescript/lib/tsc`，`vue-tsc` 直接报 `ERR_PACKAGE_PATH_NOT_EXPORTED`，故保持 `^6.0.3`；**`adm-zip` 上游无修复版本**（GHSA-vwc7-r8mq-g2x9，`latest` 0.6.0 即在受影响区间，npm 建议的「修复」是降级到 0.5.8），该包仅作 devDependency 用于 3 个本地脚本
- 文档：README / README.en 的环境要求更新为 Node 24 LTS + Chrome >= 119（原文 Chrome >= 88 已过时）；AGENTS.md 新增「环境」段（Node 24 强制原因、TS 7 暂缓、Chrome 119 运行时基线边界）
- 配置一致性：`wxt.config.ts` 的 Vite `build.target` 由 `es2022` 对齐到 **`es2024`**，与 `tsconfig.target` 恢复单一事实源（此前两者语义分裂；运行时 API `Map.groupBy` / `Promise.withResolvers` 不受 target 影响，实质边界由 `minimum_chrome_version` 决定）

## [5.15.0] - 2026-09-10

### 新增功能

- **色花堂 Shadow DOM overlay 重建（ADR-024）**：列表页改由 document_start 建壳 + document_idle 接管的双入口托管（`sehuatang-early.content` / `sehuatang-main.content`），独立于 legacy 注入管线；详情数据（封面/磁力）走独立 IndexedDB 缓存库 `umm-sehuatang-cache`（TTL 7 天 / LRU 500，可重建故不随备份），IntersectionObserver 懒加载 + 同 URL 归并 + 并发 4 / 8s 超时；首屏骨架卡 → 已看检查到达后单帧换真卡
- **色花堂列表体验重建**：面包屑/主题分类选项卡/返回/发新帖重建为双行头部，底部「灵动岛」窗口化分页悬浮栏（窗口化页码 + 跳转 + 计数器）；封面模糊遮罩悬停防抖揭示、卡片入场级联、复制反馈动效（均遵循系统减弱动态效果设置）
- **色花堂已看体系**：整页一次批量已看检查（消除逐卡消息）；磁力点击/一键复制统一标记路径（单次批量落库 + 失败逐条兜底 + 读回自检）；FC2 混排番号兼容提取（修复历史已看标记丢失），无番号帖子以 TID 键兜底获得完整已看/隐藏能力；「隐藏已看」开关跨页持久化；保存失败跨页诊断提示
- **色花堂帖子页静默记录**：访问帖子详情页自动记录已看——标题可提取番号 → 落番号表；提取失败 → TID 兜底落 `sehuatang_ids`；不建 overlay、不注入 UI
- **色花堂列表「点击跳转即淡化」**：仅提取到 TID、或详情子请求已结束但仍无磁力的条目（无「复制磁力」这条自然落库路径），点击标题/封面即**同步**加 dimmer——只做页面状态变更不落库，数据变更交给目的地帖子页的既有静默记录逻辑，避免冗余写入；会话内视觉标记对 `record:updated` 的全量重算免疫（否则会被其他卡片落库触发的重算抹掉），但 `record:deleted` 会让其失效（显式删除必须生效）
- **分离已看统计**：色花堂 overlay 头部以「日系已看 / 欧美已看 / 帖子已看」三段替代单一历史总阅（新消息 `ADULT_AV_STATS` 按表计数）
- **成人记录三表拆分（ADR-025）**：`jav_ids`（日系番号）/ `usav_ids`（美欧厂牌 `Studio.YY.MM.DD` 形态）/ `sehuatang_ids`（帖子浏览记录，`TID-<tid>` 键）物理分表，写入侧由分类器单点判定，三表互不冲突；主库 schema v14 仅建两张新表（存量混合键不搬迁，读侧三表合并永久兼容）
- **美/欧厂牌番号识别（us-av-id）**：`Studio.YY.MM.DD` 点分日期形态（含厂牌内部分段 `Blacked.Raw`）纳入提取，月/日合法校验（校验末两段）；日系优先、美系兜底、均无回退 TID
- **首帧主题背景预载**：document_start 早期脚本在首帧前涂刷主题表面背景并全程保鲜（含系统配色切换），消除主题跳变闪烁

### 修复与优化

- **成人记录历史/统计过滤**：TID 兜底键不再混入番号历史总阅与统计视图
- **dev 监视器崩溃根治**：agent 记忆目录写入触发 Vite EBUSY 崩溃，改经 WXT watchOptions 正确忽略（vite.server.watch 会被 WXT 覆盖）

### 变更（内部重构）

- **双键兜底已看判定**：列表卡片同时持有番号键与 TID 键，任一命中即 dimmer/隐藏——同一帖子「列表标题有番号、帖子页标题无番号」时兜底链不再失效
- 三表纳入备份/导出白名单（`BACKUP_STORES` 扩至 10 表），`sehuatang_ids` 为用户数据必须随备份
- 色花堂 overlay 样式收编为编译期 TS 常量（`src/content/sehuatang/styles.ts`），usl 变量表经 `uslVarsForHost()` 重宿主到 `:host`；legacy 侧的 `handlers/sehuatang.ts` 整体退役（原页面行结构不再被替换）
- 新增 Layer 3 overlay 令牌体系（COLOR_OVERLAY_* 常量 + --usl-* 双主题变量链），legacy UI 组件样式统一接入令牌链
- 豆瓣主题解析（resolveTheme/subscribeTheme）共享化，供非豆瓣入口复用
- **构建脚本收敛**：删除与 `dev:build` 重复的 `build:dev`，保留唯一的无热更新 Dev 编译入口 `npm run dev:build`（→ `dist/chrome-mv3-dev`，静态 manifest 注册 content scripts、无 dev 服务器依赖）；同步修正 README / README.en / .gitignore / wxt.config / fix-paths 中对已删脚本的引用
- **i18n**：新增 `Copy Magnet` 键（四语言，磁力按钮 tooltip 走 `t()`）；首帧 loading 副标题与浏览器语言解析补齐 `zh-Hant`（macOS/iOS 无地区后缀的繁体）——此前会误落到简体
- **缓存写入防御**：`SEHUATANG_CACHE_PUT` 增加批量上限（200 条，超限拒绝而非静默截断）、tid 长度上限与字段长度上限（8192，超长降级为 null）；内容侧对服务端拒绝响应记 `console.warn`，不再静默丢弃

### 测试

- 新增 6 个 spec（首轮）：sehuatang 控件/动效/提取/分页、成人记录 DB 层（fake-indexeddb 端到端）、全局样式令牌门禁
- 新增/扩展（overlay + 三表）：`adult-av-stats`（三段按表计数 + TID 残留过滤）、`adult-av-handlers`（CHECK 三表 L1/L2 + baseId 回退 + GET_ALL 两表合并与 TID 过滤）、`adult-av-batch`（分类分组三表写入）、`sehuatang-url`（帖子页判型 / TID 提取）、`sehuatang-extract`（双键 partition / resolveThreadWatchKey / collectThreadTrackKeys / shouldDimOnNavigate / 美系月日取舍锚点）、`sehuatang-cache`（TTL / LRU / 幂等）、`sehuatang-cache-handler`（写入校验上限与字段归一化）、`sehuatang-styles`（全段零 hex/函数式色彩/命名色通用守卫 + rgba 豁免登记）、`backup-stores`（10 表白名单）、`db-migration`（v13→v14 建表不搬迁）

## [5.14.3] - 2026-08-31

### 修复与优化

- **IMDb 状态误判**：未观看页面的 CTA 文案（"Mark as watched"）不再被当作已看；未评分不再因片名含数字被误读为评分；修复由此产生的误写已看记录
- **IMDb 状态 chip 布局**：chip 改插到标题元信息行之后，不再打断标题区排版
- **IMDb 动态状态同步**：观看按钮 / 用户评分水合或用户操作变化时自动重扫并同步 chip 与本地记录，消除「已看(本地)」残存

### 测试

- 新增 `imdb-scan.spec.ts` 9 用例与 `imdb-dynamic.spec.ts` 8 用例：离线快照等价夹具、CTA 排除、locale 无关评分门控、动态观察三通道与无关变更过滤

## [5.14.2] - 2026-08-31

### 新增功能

- **豆瓣搜索年份 chip**：从搜索标题尾部提取消除歧义的年份（半/全角括号，1800–2100 范围校验，缺字段防御），在封面正下方居中渲染为独立 chip 并采用等宽数字——长标题两行省略时年份不再被截断；meta 元数据行字号降至 xs 档

### 测试

- 新增 `title-year.spec.ts` 11 用例：半/全角括号、括号内空格、标题中段年份保留、非年份括号、越界年份、缺 title 防御等

## [5.14.1] - 2026-08-30

### 修复与优化

- **想看徽章与未看红色混淆（四轮定稿）**：CIEDE2000 色差实测一切暖色填充（amber/gold 全系）与红 none 只有 ΔE 30-41「相似多于相异」，暖色无解；想看徽章改为紫罗兰（浅色 violet-600→700 渐变 / 暗色纯 violet-700），与红拉开至 ΔE 42-43，白字对比 5.70/7.10:1 全达 AA
- **跨平台同步引擎收敛**：豆瓣保存委托统一引擎，不再覆盖 IMDb/TMDB 既有评分、已看目标跳过；修复仅新增跨站链接时豆瓣主记录不落库导致的双向链接不对称
- **TMDB 剧集外链错误**：想看记录指向 TMDB 的链接此前恒为 /movie/ 路径，剧集现正确生成 /tv/ 路径（与存储键类型段一致）
- **GET_ALL_RECORDS 响应契约补全**：消息契约补回 type/provider/providerId 字段，消除客户端硬断言

### 变更（内部重构 · 无用户可见行为变化）

- **消息响应契约类型化**：新增 ResponseMessageMap/SuccessDataMap 并接入客户端解析；MediaTypeId 四处内联联合收归 domain 单源
- **孤立代码与包体清理**：Utils 收窄至两方法（删除 13 个零引用导出）、删除 3 个废弃脚本与 3 个零引用 UI 组件、图标源图迁出 publicDir（包体 −29%）
- **设计令牌纪律**：金色文字三档统一 gold-text 令牌；删除死 token；ds:check 守卫硬化（整体剥注释 + 暗色徽章白字断言 + 渐变顶档对比锁定）

### 测试

- 新增 3 个回归/特征用例：仅链接变化时主记录落库、TMDB tv/movie 路径分流、豆瓣侧委托路径 rating 保留与 watched 跳过

### 文档

- 新增 typed 架构调研稿（含复核附注与执行偏差记录）；AGENTS.md 消息流同步为四处契约；README 移除已删脚本条目

## [5.14.0] - 2026-08-26

### 新增功能

- **三层设计令牌系统（ADR-018/019/020）**：Tier-1 原始色板（`tokens.static.css` 单一事实源）+ Tier-2 语义别名层（SPA `style.css` / 豆瓣 Shadow DOM `design-tokens.css` / legacy 注入 `global.ts`），`npm run ds:check` 强制 Tier-2 零裸色值（hex/rgb/hsl）+ 33 组 WCAG 对比断言（新增静态令牌解析与 `tokens.ts` spot-check）
- **暗色主题 macOS Vibrancy 风格（ADR-021）**：三级灰阶面板（#1c1c1e → #2c2c2e → #3a3a3c）、Apple 系统蓝文字级高亮（无实底填充）、白色透明度文字三档（95/72/58%）、island 毛玻璃、暗色去渐变去辉光
- **语义间距/字号流式统一（ADR-022 勘误版）**：`search` / `genre` / `artists-overview` / `game-explore` 四页接入 `breakpoints` 断点层，全站 32 页共享同一 clamp 流式 + 14 档断点尺度（320→5120px）
- **图标按钮组件**：新增 `shared/ui/icon-button` 可复用原语（含变体/尺寸/loading 态）
- **年度统计**：按年聚合各平台记录数（相对峰值年百分比 + 跨年空档补零），配套单元测试

### 修复与优化

- **豆瓣详情页标记弹窗无法显示**：`.umm-mount` 入场动画残留 transform（fill-mode both）使 fixed 弹层以滚动容器为包含块、`top:50%` 落到内容深处——keyframe 改纯 opacity 淡入，弹窗恢复视口精确居中
- **豆瓣重构页 header 盖住弹窗**：`.umm-layout-content` 的 `z-index:0` 创建 stacking context 把内部弹层锁死在 header（z:50）之下——移除 cap 后弹层正确浮于 header 之上；同步修正首页三页 `.umm-top-panel` 层级（z:300→0）避免滚动时覆盖 sticky header
- **NeoDB 等站点 toast 黑字**：宿主页面 `p`/`strong` 元素规则会直接给 toast 内部文字着色（继承链被截断）——内部文字显式 `color:inherit`；同步 toast 字色接入主题墨色 token（`--usl-ink-on-fill`）、字体族改为 `inherit` 跟随页面
- **暗色主题生效策略修正**：新增 `@custom-variant dark (&:where(.dark, .dark *))`，`umm:dark:*` 工具类由默认的 `prefers-color-scheme` 媒体查询改为 `.dark` 类驱动（与主题 store `root.classList` 切换一致）
- 移除 7 个孤立 `_END_DARK` 常量与死 `--umm-accent-page` token；修正 DESIGN_GUIDE 若干漂移（33 组断言、Dark 列、损坏列表等）

### 测试

- 新增 `yearly-statistics.spec`（7 用例：上一日开始/跨年空档补零/同年累积/峰值百分比/非法时间戳跳过/空数据）
- 新增视觉探针工具链：`probe:spa` / `probe:douban`（Playwright 截图 + 计算样式断言）与豆瓣渲染 fixture 生成器

### 文档

- 新增 5 份 ADR：ADR-018（三层设计令牌）、ADR-019（M3 色彩角色）、ADR-020（on-color 对比对）、ADR-021（macOS Vibrancy 暗色）、ADR-022（语义间距统一，含初版勘误与 `git grep -E` 教训）

## [5.13.2] - 2026-08-22

### 变更（内部重构 · 无用户可见行为变化）

- **设置存储迁移至类型化 item 层（ADR-017）**：新增 `features/settings/items.ts`——15 项设置各自成为带 fallback 与版本化迁移钩子的类型化 item，物理键不变（存量数据零迁移）、默认值单源化、单次批量读取取代 `storage.local.get(null)` 全库扫描；写入保持单调用原子语义；settingsCache 公共 API 不变
- **消息协议契约单源化**：`MessageType`/`MessagePayloadMap`/`ToastType` 抽至 `types/messages.ts` 并引入 `RuntimeMessageEnvelope` 类型化信封，background switch 与发送端共用；`WEBDAV_TEST` 契约补全为 handler 实际支持的双方言超集（声明修正）
- **统计聚合纯函数化**：跨 store 统计与记录扁平化抽取至 `domain/record/statistics.ts`，以特征测试锁定（含平台维计数与 video 归一化契约）
- **孤立代码清理**：删除 4 个零引用转发 barrel（migration/neodb/webdav/stores 的 index.ts）、未接线的 `deleteDataset` 与零引用 `BannerItem`；`GET_MIGRATION_STATUS` 响应接线 `MigrationStatus` 契约类型

### 测试

- 新增 `settings-items.spec`（8 用例：legacy 键兼容往返、undefined 跳过、无 `$` 元数据污染、门面 API 保持、onChanged 合并+杂键排除）与 `statistics-characterization.spec`（7 用例）；修复两个测试文件的全局 chrome 泄漏（补 afterEach 恢复）

## [5.13.1] - 2026-08-21

### 修复与优化

- **PT 淡化器适配 HHClub 新版主题**：HHClub 弃用经典 `<table>` 布局改用 Tailwind div 行（`.torrent-table-sub-info`），旧行选择器匹配 0 行导致列表页淡化整体失效；行选择器改为双主题组合选择器（保留 table 分支兼容经典主题）；新主题行内无豆瓣/IMDb 链接或 data 属性，ID 匹配继续走详情页后台扫描（已启用）

### 测试

- 新增 `pt-sites-hhanclub.spec`（8 用例）：参考列表页 URL 命中精确配置、isListPage/isDetailPage 边界、双主题行选择 jsdom 实测、skipRowSelector 不误伤 div 行、详情链接提取归一化与 userdetails 跳过；RED→GREEN 回归证据（旧选择器下 2 failed / 6 passed）

## [5.13.0] - 2026-08-20

### 新增功能

- **WebDAV 备份纳入设置项（ADR-016）**：`__settings__` 虚拟 dataset 随备份上传（12 项非敏感设置：11 项偏好 + neodbToken），下载/恢复时经 `IMPORT_SETTINGS_KEYS` 白名单过滤（排除 WebDAV 凭证，防恶意服务器注入），换机后设置不再丢失；sync 路径保守跳过 settings（无主键不做双向合并）；向后兼容（旧客户端读新 meta 自动跳过，新客户端读旧 meta 不恢复 settings）
- **本地导出可选包含 WebDAV 凭证（ADR-016）**：`EXPORT_DATA` 支持 `{ includeWebDAVCredentials }` payload，选项页导出按钮旁新增开关（默认关），勾选时明文密码警告确认对话框；导入侧仍拒绝凭证键（安全门禁单向：可导出不可导入）
- **chrome.storage.session L1.5 三层缓存（ADR-014）**：新增 `features/cache/session-cache.ts`——SW wake 后 settings 快照（~400B）与 watched ids 集合（~280KB）从 session 秒恢复，跳过 `storage.local.get(null)` 全量扫描与 IndexedDB status 索引扫描；写入时同步失效 session；旧版 Chrome（无 session API）优雅降级为 no-op
- **Dev 编译模式（`npm run build:dev`）**：与生产 build 并存——扩展显示名自动追加 `(DEV)` 标记、version 自动附加时间戳第 4 段（`5.12.0.HHMM`，同一天内自动递增）、`version_name` 字段携带完整时间戳（`5.12.0-dev.YYYYMMDD.HHMM`）；产物输出到独立目录 `dist-dev/chrome-mv3-dev`，不干扰生产 build；`npm run dev` serve 模式也带 `(DEV)` 标记

### 修复与优化

- **detail 页跨平台同步链批量化（ADR-015）**：`onCrossPlatformSave` 单次保存 dbGet 消息往返 8→4（3 路并行替代串行），douban key 写入 2→1（写合并），移除末尾 reload；`syncToNeoDB` 改为接收 `NeoDBSyncCtx`（调用方预读记录传入），函数内部 dbGet 3→0；所有更新改为不可变对象构造（值对象范式）
- **detail 页已看记录跨平台 ID 关联修复**：`syncNeoDBOnLoad` 分离本地 `neodb_records` 记录创建与 NeoDB API 推送——禁用 `autoSyncNeoDB` 时本地记录仍正确创建/更新（仅 API 推送受门控）；App.vue linkedIds reconciliation 移除 `if (platform === 'neodb') continue` 跳过，新发现的 NeoDB 链接自动创建本地记录（URL 经 `UrlResolverBuilder.buildNeoDBUrl()` 构造，处理 music→album 与 TV 前缀）；`syncNeoDBOnLoad` 的本地记录恢复路径（已有 NeoDB ID 但缺本地记录时）也能触发 NeoDB 按钮注入
- **detail 页轮询改事件驱动（ADR-015）**：移除 3s `intervalWhenVisible(loadRecord)` 轮询，改订阅 `EVENT_BUS record:updated`（含 `key: '*'` bulk 事件，导入/WebDAV 恢复后页面自动刷新）；空闲时零消息往返
- **jszip → fflate 迁移**：`zip-utils.ts` 压缩库替换（fflate 零依赖 ~8KB vs jszip ~100KB + pako polyfill 链，移除 14 个传递依赖），异步非阻塞（原生 CompressionStream），压缩炸弹防御（50MiB/10 万条上限）保持不变
- **dompurify range 提升**：`^3.4.12` → `^3.4.13`（修复 3.4.4 引入的 selectedcontent XSS 绕过，npm audit 盲区，防 lockfile 回退）
- **9 项 patch/minor 依赖 range 提升**：pinia 4.0.3 / reka-ui 2.10.3 / vue 3.5.41 / vue-tsc 3.3.10 / vite 8.2.1 / wxt 0.21.4 / tsx 4.23.12 / @types/chrome 0.2.6 / @types/node 26.2.0；@types/jsdom 28→30（major 对齐 jsdom 30）
- **youtube/bilibili 内容脚本 timer 清理**：SPA 轮询 `setInterval` 配对 `pagehide`（`{ once: true }`）清理，消除 bfcache 孤儿 timer（与 useHomepageObserver/mteam/video-progress-tracker 清理纪律对齐）
- **bangumi handler catch 收窄**：最后一处 untyped catch 改为 `catch (error: unknown)`（全仓库 untyped catch 归零）

### 测试

- 新增 `cross-platform-save-bulk.spec`（4 用例）：ADR-015 行为锁定——单读单写契约、链接未变零多余往返、`#info` 新链接并行读+跨平台写、GET_SETTINGS 门控恰 1 次
- 新增 `session-cache.spec` / `settings-session-snapshot.spec`（session 层 round-trip / 前缀删除 / 降级 / 异常吞噬）
- 新增 `zip-utils-boundaries.spec`（空数据集 / 超 50MiB 拒绝 / 非 ZIP 拒绝 / 缺 data.json / 超记录数 / UTF-8 中文 emoji 保真 / 大记录）
- 新增 `webdav-settings-backup.spec`（collectBackupSettings 白名单排除凭证 / 12 键完整 / hash 确定性）

### 文档

- 新增 5 份 ADR：ADR-012（chrome.offscreen 评估：部分推荐）、ADR-013（chrome.sidePanel 评估：共存模式部分推荐）、ADR-014（storage.session 三层缓存）、ADR-015（detail 页 dbGet 批量化）、ADR-016（备份+WebDAV settings 脱节修复）——均 Proposed 状态待评审
- AGENTS.md 同步：版本号 5.12.0、Douban 页面数 32、平台列表补 Bangumi

## [5.12.0] - 2026-08-15

### 新增功能

- **豆瓣影人作品页深度适配**：新增 `personage-creations` 页面类型（`/personage/{id}/creations`），UMM overlay 统一渲染全部作品——卡片式列表（海报/标题/年份/角色/导演/主演/10 分制评分），记录状态徽标（想看/在看/看过），排序切换（时间/标记/评价），类型标签（影视/图书/音乐）与分页导航
- **角色筛选持久设计**：演员/出镜/配音筛选按钮为固有常量（不依赖原生 `#role_filter` 下拉——该下拉在不同排序/角色变体下渲染不一致甚至缺失），激活状态由 URL `role` 参数驱动，选项 URL 保留当前排序/类型参数
- **解析鲁棒性**：作品列表用全局 `.creation` 选择器兼容平坦/分组两种布局并去重；标题从 h1 提取、缺失时以 `document.title` 兜底；评分由 `allstar` 星级类换算 10 分制（`allstar35`→7.0），未评分不显示

### 修复与优化

- **豆瓣影人页 URL 判型边界修正**：`isPersonagePage` 收紧为仅匹配 `/personage/{id}`（含可选尾部斜杠），`/personage/{id}/creations` 子页路由至新页面类型，不再误判为普通影人页

### 测试

- 新增 `personage-creations-extract.spec`（15 用例）：5 个 URL 变体（time/vote 排序 × 全部/演员/出镜/配音）+ 原生 `#role_filter` 完全缺失的持久设计回归锚点 + 分组布局 + title 兜底 + 评分换算 + 记录状态徽标映射（1=想看/2=看过/3=在看）+ 非 creations 页面判空；`url-detector.spec` 补 4 个 creations 变体用例；全量 702 单元测试通过

## [5.11.5] - 2026-08-15

### 修复与优化

- **PT 站已看集合超时级联修复**：`getWatchedIds` 改用 `openKeyCursor`（纯主键游标，不再逐条反序列化整条记录），大库下毫秒级返回，消除 `DB_GET_WATCHED_IDS` 8 秒超时级联与 PT 淡化失效
- **DB_GET_WATCHED_IDS 故障隔离**：多 store 并行拉取，单个 store 失败不再丢弃其他 store 结果；DB API 对瞬时连接错误（SW 唤醒竞态、消息端口关闭）自动短退避重试；watched 查询内容侧预算提至 20 秒
- **PT Dimmer 初始扫描重试**：失败后 2s/4s 退避重试 3 次，静态页面不再永久失效；SPA 导航中途取消过期重试，避免双观察者泄漏
- **调度器超时诊断**：超时任务迟到结算的真实错误以 `task:late-settled` 信息性事件上报（不污染监控指标），超时消息附带 store 名
- **长任务超时修正**：导出/统计/全量拉取由 8 秒默认超时改为 60 秒（对齐导入与 WebDAV），不再中途误杀全库扫描
- **未捕获拒绝消除**：event-bus 广播与豆瓣照片页下载改为回调式 sendMessage，不再产生 "Could not establish connection" 未捕获错误
- **构建噪音消除**：禁用扩展页面的 modulepreload 标签，清除控制台 cross-world 预加载警告

### 测试

- 新增 `data-scheduler-timeout.spec`（3 用例：超时消息契约/真实错误上报与指标不双计/迟到成功缓存自愈）与 `database-api-retry.spec`（4 用例：重试成功/耗尽拒绝/语义错误不重试/context 失效不重试）；全量 683 单元测试通过

## [5.11.4] - 2026-08-10

### 修复与优化

- **豆瓣用户收藏页分页修复**：`parseDoubanPaginator` 改用 `a.href`（浏览器解析绝对 URL）替代 `a.getAttribute('href')`（原始相对值）。`usePaginator` 的 `isSafeDoubanUrl` 同源守卫因相对 `?start=N` URL 静默阻止导航，导致所有使用 `usePaginator` 的页面（user-media/user-celebrities/doulists/book-collect/music-collect/game-collect/book-authors）分页点击无反应

### 测试

- **分页器解析契约更新**：`parse-douban-paginator.spec.ts`/`parse-douban-paginator-detail.spec.ts`/`douban-extract-families.spec.ts` 期望值从相对 URL 改为绝对 URL，锁定 `a.href` 行为

## [5.11.3] - 2026-08-10

### 修复与优化

- **豆瓣 profile 页面 statbar 样式修复**：清理提交 708b658 误删了 user-profile/book-profile/movie-profile CSS 中的非 scoped statbar 样式（Vue scoped CSS 因 cssInjectionMode:manual 不注入 Shadow DOM），导致 statbar 完全无样式。新建共享 statbar.css 安全兜底文件，注入 4 个 profile 页面
- **Statbar 视觉重新设计**：卡片式→胶囊式（inline-flex, border-radius: 999px），更紧凑圆润，匹配页面 doulist 胶囊设计语言
- **双主题适配修复**：`--umm-accent`/`--umm-accent-soft` 未定义变量→统一改为 `--umm-brand-accent`/`--umm-brand-accent-soft`（design-tokens 中 light: `#4f6ef7`/`#e0e7ff`，dark: `#6e8aff`/`#312e81`），light/dark 均正确切换

## [5.11.2] - 2026-08-08

### 文档与描述修正

- **README 支持站点描述修正（中/英）**：Mukaku 更正为 BT 站点（原误标为成人辅助扫描）——独立 BT 站点行、移出成人分类、功能表 PT/BT 淡化合并描述；PT 站点列表补全全部 17 站（原以「等」省略）；英文版影视行补 bilibili.com/youtube.com 漏项
- **简洁英文注释补充（12 处/9 文件）**：Identity YouTube fromUrl 已知限制（canonicalizeUrl 剥离 query 致 v= 分支不可达）与 personage→movie 映射；url-detector 判型顺序契约（子页须先于 detail）；PT dimmer movie:: 前缀剥离/slice(7)/类型无关缓存匹配/query-param 兜底；sehuatang AVID_REGEX 语法；db.ts ALLOWED_DB_STORES 安全边界；webdav 孤儿 JSDoc 归位；RecordService recordVersion 乐观锁语义

### 清理

- **.gitignore 补全**：pnpm-lock.yaml/yarn.lock/bun.lock(b) 锁文件、*.code-workspace、.history/（目录级优先）；验证 0 未忽略未跟踪文件
- **测试产物清洁**：test-results 遗留报告清除（724K，可再生产物）
- **过时测试审计**：48 个既有 spec 逐项验证 import 与符号——全部有效，无过时测试

### 安全

- **npm audit 修复 2 项 → 0 vulnerabilities**：dompurify 3.4.12→3.4.13（IN_PLACE hook 移除致脱离子树可执行，GHSA-55q2-fjhq-7xh7）；nanoid 3.3.16→3.3.18（自定义生成器 size=0 无限循环，GHSA-2v37-7h3g-55p8，postcss 传递依赖）
- **全库五轴代码审查**（正确性/可读性/架构/安全/性能）：27 条发现分级——2 Critical（download.ts 下载 URL 无 origin 校验、mukaku 故障冷却表超限全量清除）待决策修复；13 Important / 12 Suggestion 已记录

### 测试

- 新增 **url-detector.spec（45 用例）**：33 页面类型判型 + 子页优先顺序契约 + mediaType 推断（此前 0 覆盖）
- 新增 **adult-av-models.spec（14 用例）**：normalizeAvId/extractBaseId 键规范化（javdb/sehuatang/background 三处复用，此前仅 1 条间接断言）
- 新增 **data-scheduler-semantics.spec（5 用例）**：缓存命中短路/执行后写缓存/invalidateCache 强制重跑/HIGH 优先/队列满拒绝
- 全量 **676 单元测试通过**（+64）

## [5.11.1] - 2026-08-08

### 修复与优化

- **挂载链重复读取消除**：豆瓣详情页 onMounted 同 key `DB_GET` 4 次→1 次（auto-save / linkedIds 对账 / NeoDB 注入共用单次读取 + 写后同步内存值），省 2 次消息往返
- **i18n 状态文案统一**：legacy 内容脚本 '✅ 已玩' → '玩过'（与 shared/status-labels.ts Decision-1 对齐），zh-CN/HK/TW 6 处
- **v13 迁移写路径防护**：jav_ids 拷贝与 video 键规范化的 `put/delete` 补 onerror+preventDefault（与读路径对称）；键迁移先写新键成功再删旧键，写失败保留旧键防数据丢失
- **DB_QUERY/DB_COUNT 死链路删除**：消息类型/switch/handler/客户端包装/MediaDatabase.query() 整链无发送方，全部移除
- **create-overlay 空哨兵修复**：`null as unknown as HTMLElement` 守卫删除（document_start 保证 documentElement 存在）
- **doulist-tabs 笔误修复**：CSS 定义 `.umm-doulist-tabs`（单 s）与模板 `.umm-doulists-tabs`（多 s）不一致导致容器样式永不生效——统一为多 s 命名，tabs 容器样式恢复
- **繁体块简体字修复**：zh-HK/zh-TW locale 块的 game 状态文案 '玩过' → '玩過'（繁体），简体块保留；i18n 完整性检查通过
- **调试日志清理**：doulist-api.ts 移除 3 处 API 响应原文 console.log（含豆列名称个人数据）；仅保留失败路径 warn 日志
- **迁移死 store 守卫**：migrate v8 块加 `oldVersion >= 6 && oldVersion < 8`——全新安装不再创建 legacy sehuatang_avids 死 store（对齐 L8 sync_logs 决策）

### 架构重构

- **models.ts 拆分（921L→638L）**：v6→v13 全部迁移逻辑抽至 `features/database/migrate.ts`（283L），`migrateSchema(db, oldVersion, request, deps)` 经依赖注入破 import 环；init() 缩为薄壳；db-migration 特征测试锁定
- **collect 家族提取收敛**：book/music/user-media 三页消费者迁移到既有 `extractCollectPageShell`（-376 行内联重复），user-media 的 `|` 过滤在调用处保留
- **statusLabelKey 单一权威**：`utils/dom.ts` 与 `bangumi-list-extract.ts` 同构闭包合并为共享纯函数
- **video-overlay 拆分（861L→574L）**：样式模板 → video-overlay-styles.ts（128L）、进度追踪 → video-progress-tracker.ts（175L）
- **doulist-replace 拆分（702L→455L）**：API 客户端 → doulist-api.ts、主题令牌 → doulist-theme.ts
- **mukaku 去重**：watched-id 刷新逻辑（epoch 守卫 + 30s TTL）抽 `refreshWatchedIdSets()`，消除详情页/列表页逐字重复
- **RecordService 活规则直接测试**：删除死影子 `decideNeoDBTargetSync`/`mergeTargetLinkedIds`（340L 特征测试锁死实现），新增 record-service-sync.spec（11 用例）直接锁定 create/update/keep-rating/skip 规则
- **分页解析富契约**：`parseDoubanPaginatorDetail`（currentPage/totalPages/data-total-page + 排序 + thispage 插入）在薄版之上扩展，doulist-detail/series/game-collect 三处手写解析迁移（-125 行）；薄版 5 消费者契约零破坏
- **UmmPageLinks 链接型分页组件**：book-reviews/user-reviews（逐字节重复对）+ doulist-detail/series 四页模板替换（-30 行）；外层 v-if 差异保留各页
- **collectTitleLabel 共享纯函数**：user-media/book/music/game-collect 四页 titleLabel computed 收敛（game 页 `'do'` key 参数化，-32 行）
- **CSS 死选择器删除（-654 行）**：userbar 四副本（doulists/user-reviews/user-celebrities/user-media，190L）、statbar 三副本（book-profile 逐字节副本 + user-profile 旧手写 + movie-profile 冲突版，187L）、paginator 死别名 28L、detail/homepage/artists-overview/following 等 15 处；`umm-rec-title` 等 3 处审计误报经核实保留
- **review-detail 合并（-160 行）**：book-review-detail.css 174L→14L（仅 accent 覆盖），preset 复用 review-detail chunk（shared→page 注入顺序核实）
- **设计令牌收敛（-77 行）**：22 个 design-tokens 死变量 + 5 个 :host 死变量删除（z-index 存活变量实测保留）；`--umm-brand-accent` 单一来源（7 文件 accent 收口 + game-explore 10 兜底）

### 清理

- 删除 19 个全库 0 引用死符号（database/api ×7、neodb/api ×9 含连锁 getWorkDetail、overlay theme ×2、extractBannerItems、storeNameForPlatform）+ 死类型 + getRequest 助手
- shared/theme-sync.ts 整文件（0 导入者 compat 壳）删除
- .gitignore 去重（289→180 行）+ `.localref/` 忽略恢复 + `.playwright/` 补齐；test-results 产物清洁

### 安全

- 变更面安全审计（STRIDE/信任边界/XSS/注入/SSRF）：**0 EXPLOITABLE**；migrate 三路径（0→13/7→13/8→13）推演无数据丢失；npm audit 2 项（dompurify moderate/nanoid high）均不可达

### 测试

- 新增 Identity.spec（30 用例）：400L 跨平台 URL 解析器首个特征锁定（fromUrl 全平台/canonicalizeUrl/buildCanonicalUrl/storeKey/equals）；**锁定 YouTube fromUrl 已知限制**（canonicalizeUrl 剥 query 破坏 ?v= 参数）；发现 `Identity.isLinkedTo` 生产 0 调用者（死方法候选）
- 新增 parse-douban-paginator-detail.spec（7 用例）、collect-title-label.spec（7 用例）、status-label-key.spec（10 用例）
- 全量 612 单元测试通过

## [5.11.0] - 2026-08-07

### 新增功能

- **mukaku 缓存策略重构（失败永不缓存 + 实时判定）**：探测失败（网络错误/超时/非 200/响应不可用）一律不写内存、IDB、会话冷却，卡片 30s 失败冷却后自动重试；映射缓存（mvId → douban/imdb id）仅在成功获取且 ≥1 个有效 id 时持久化（shouldPersistProbe 门控），确认无关联仅存页面会话冷却（导航即失效）；dimmer 判定改为「映射 → 实时查询本地 douban/imdb 已看记录」，移除 mvId 级已看/未看判定缓存（历史键启动时自动清理）——用户标记/取消记录后 ~1s 内淡入淡出
- **mukaku 搜索页淡化支持**：站点搜索卡片为无链接 div（mvId 仅存在于 Vue 组件状态），新增 getVideoList 列表 API 按图片文件名匹配整页关联映射（一次请求免逐卡探测）；卡片提取增强支持 `to` 属性与后代链接（首页/分类页 `<a to>` 形态）

### 修复与优化

- **watchedIdCache 写回竞态修复**：epoch 代数守卫——记录事件失效缓存后，进行中的扫描不再复活旧缓存（列表页 + 详情页双处），新记录即时反映
- **DB 读取失败不再污染 30s 缓存**：降级空集继续扫描，但不写入缓存，下次扫描自动重查
- **探测失败重试语义（GOAL 1）**：失败卡片清除 processed 标记 + 30s per-card 冷却，可重新收集探测（此前失败卡片被标记永久跳过）
- **列表 API 失败冷却 per-key**（搜索词 A 失败不阻塞 B）；图片匹配 key 归一化（忽略 query/hash 后缀）；列表映射重复写守卫
- **日志分级规范**：debug 链路细节 / info 低频关键事件 / warn 可恢复失败 / error 异常降级

### 安全加固

- **解析层防御**：`IMDB_number`/`doub_id` 空串与纯空白 → null（杜绝 `'tt'` 伪映射持久化 7 天）；getVideoList 数组 2000 条上限；每扫描卡片 500 上限；会话冷却集合 2000 上限（敌意 API 响应 / 页面注入防护，安全审计 S1-S3）
- **失败路径审计确认**：所有探测失败路径（网络/超时/非 200/invalid payload）不触碰任何缓存（Code Review R1-R4 修复落地）

### 测试

- 新增 mukaku-api / mukaku-dom 测试文件：真实响应结构契约（错误信封→invalid、payload 不作数据源、空串→null、falsy 防御、列表解析、2000 条 cap、图片匹配 key 归一化）；全量 560 单元测试通过

## [5.10.0] - 2026-08-05

### 新增功能

- **PT 站点淡化实时化**：M-Team / NexusPHP 列表页订阅 record:updated/deleted 事件（300ms 防抖），标记记录后 ~1s 内淡化/恢复淡化，不再依赖 DOM 突变或等待 30s 缓存过期；事件后清除 resolved 标记重新评估
- **mukaku 站点淡化实时化 + 路由切换修复**：订阅事件总线（仅 douban/imdb 记录变化触发）；SPA 路由切换时 resetForPage 断开 observer、清空缓存，杜绝前页 data-umm-mukaku-processed / umm-dimmed 残留的"视觉停滞"；isProcessing 丢弃语义改为合并串行 runner；修复 MutationObserver 每次导航泄漏
- **豆瓣首页/音乐/读书/豆列详情徽章实时刷新**：useRecordCache 订阅 record:updated，其他标签页标记后徽章即时更新

### 修复与优化

- **数据链路实时性**：IMPORT_DATA / WebDAV 下载同步 / adult-av 批量写入 / 跨平台 linked 写入后立即失效 scheduler L1 缓存并广播（key:'*' bulk 语义），消除 5-10s TTL 窗口内的陈旧读取（含缓存 null 误判）
- **状态门控修正**：getWatchedIds 仅返回 status=2（已看），doing(3)/wishlist(1) 不再触发淡化（isWatchedStatus 谓词，符合 #2110）
- **getWatchedIds 性能**：全表游标扫描改为 status 索引双游标（numeric 2 + legacy 'done'），O(N)→O(watched)；characterization 测试锁定新旧输出等价
- **mukaku 批量性能**：每卡串行 DB 探测改为单次 dbGetBulk 预填；watched ID 双消息改为单消息双 store；批量已看集 Set 化（includes→has）；每卡 ttl_cache 读改写改为周期末 2 次落库（每周期消息数 N×3 → 6）
- **mukaku 探测并发修复**：卡片循环不再逐卡 await 网络探测（曾使 RequestQueue maxConcurrent=10 形同虚设、实际并发仅 1），改为两阶段——先并行发起全部 needs-probe 请求、再统一处理结果；探测失败静默跳过不标记未看（防瞬时错误抑制淡化）；新增 RequestQueue 并发契约测试
- **PT 淡化性能**：ptcache-bulk 缓存 key 抖动修复（排序 URL 页面级 memo）；scanner 去除 bulk miss 后的冗余单查
- **整表扫描消除**：tmdb / bangumi / bilibili·youtube 推荐位 / 豆瓣首页等改为可见 ID 定向 dbGetBulk（保留空集回退）
- **adult-av 批量写入**：N+1（每项 get+put）改为单 batchGet + 单 batchPut

### 测试

- 新增 8 个测试文件 +87 用例：cache-invalidation / watched-status / pt-dimmer-refresh / mukaku-refresh / mukaku-processing / mukaku-resolve / mukaku-cache / pt-dimmer-cache-memo / nexusphp-rowmap / adult-av-batch / get-watched-ids-characterization（含 5000 记录规模等价性验证）；全量 515 单元测试通过

## [5.9.0] - 2026-08-05

### 新增功能

- **Bangumi 平台接入评分/关联管理**（options）：平台下拉新增 Bangumi；bgm.tv / bangumi.tv / chii.in subject URL 自动检测（autoDetectPlatform）+ 解析/查询/保存；纯数字 ID 规范键统一为 `tv::<id>`（与 Identity.fromUrl / 内容脚本一致，防同 subject 双键）；status=3（在看）标签 + 颜色映射

### 修复与优化

- **豆瓣搜索实时规范化恢复 + 防抖强化**：输入停顿 400ms 后应用完整规范化（"Mean.Streets.1973.CC" → "Mean Streets 1973"），新增 `normalizeSearchQueryLive`（完整规范化 + **尾部单空格保护**，不重蹈 f80913b 覆辙）；UmmDynamicIsland 防抖接线 + 光标恢复（nextTick + selectionStart）+ 搜索触发 flush 防抖（无竞态）+ 卸载清理
- **video-overlay 纯函数单一来源**：双副本 6 纯函数 + 3 组状态常量收敛到 video-overlay-pure.ts（import 别名 + re-export 保持导出面）；删除无引用死文件 video-overlay-styles.ts / video-overlay-tracker.ts
- **normalizeStoreRecordKey 去重**：webdav.ts 本地函数 + data.ts 内联三元收敛到 models.ts 单一导出
- **LD 格式 chip 颜色缺口**：media-formats 契约测试（新增 7 用例）抓到 FORMAT_COLORS 缺 LD 键 + media-chips.css 缺亮/暗色 .umm-chip-ld
- **UmmStatusBadge 双 union 冗余**：删除本地 UmmBadgeType，统一共享 MediaType

### 安全加固

- **CWE-532 凭据泄漏**：WebDAV 超时错误消息剥离 URL 内嵌 user:pass@（stripUrlCredentials）
- **CWE-409 压缩炸弹**：unpackageDataset 增加 50MiB blob + 100k 记录硬上限
- **CWE-915 注入属性保留 + 数组放行**：normalizeStoreRecord 边界硬化（非对象/数组拒绝 INVALID_RECORD、8 字段白名单剥离未知键、status/rating 越界回退中性值、linkedIds 非对象丢弃）

### 测试

- 新增 3 个测试文件 +32 用例：auto-detect（Bangumi URL 检测 + 全平台回归）/ media-formats（格式契约）/ normalize-record（导入边界安全契约）；全量 415 单元测试通过

### 文档

- ADR-009 补记：Decision-1（game done 统一 '玩过'）、collect 页标签统一（读过→已读 等）、FAMILY 1/2 提取函数保留决策（T14 测试锁定）

## [5.8.0] - 2026-08-04

### 新增平台

- **Bangumi 平台支持**（ADR-010）：详情页 umm-status 注入（复用 createDetailPageHandler + resolveIdentity 钩子）、列表页已看标记、Platform.KNOWN / Identity.fromUrl / STORE_NAMES.BANGUMI / DB_VERSION 12 全链路注册，零新增消息类型

### 架构优化（全面优化执行，ADR-009 后续）

- **DB v13 迁移**：bilibili/youtube store key 统一为 `movie::`（normalizeVideoKey，`video::`/裸键自动迁移）+ v8→v9 jav_ids 数据补拷贝（existing wins 防御）
- **DB_GET_BULK 批量读取消息**：三处契约同步，detail 推荐区从全库扫描 ~1MB → 仅 ~10 key 定向读取（~99% 消息体缩减）；mukaku 改 dbGetWatchedIds
- **batchPut 单事务多 key 版本化写入**：WebDAV 下载/同步/导入从逐条事务 → 每 store 1 事务；导入/同步任务 60s 超时（原 8s 误杀大库）
- **video-overlay 共享模块**（bilibili 837→167L / youtube 875→321L）：VideoProgressTracker/主题/模态/推荐位装饰参数化共享，写读改走类型化 Store 消息层
- **Douban 共享模块**：parse-douban-paginator / status-labels（game done 统一 '玩过'）/ detail-ui / record-cache-core / douban-extract（extractUserProfileInfo）/ media-formats
- **neodb sync 委托 RecordService**：128 行内联双实现收敛（fork (b) + status>0 门控防降级）
- **CSS 共享波**：5 页 paginator 变体并入共享文件 + accent token；修复 css-map.ts 缺失 paginator preset
- **死代码清理第二轮**（净删 ~1,900 行）：~40 符号 + types/messages.ts + shared barrel + skeleton-loader 组件 + dormant BILIBILI_* 消息链路
- **平台 SSOT 补齐**：storePlatformMap / Statistics / usePlatformMeta 补 bangumi + mukaku

### 备份与版本管理（ADR-011）

- **BACKUP_STORES 白名单**：jav_ids（javdb/sehuatang 成人记录）纳入 WebDAV 三路径备份（原仅 ZIP 导出包含）
- **数据集版本语义**：CURRENT_DATASET_VERSION + validateDatasetVersion（too old/too new 校验），ZIP 打包写真实版本
- **导入/恢复自动迁移**：handleImportData + WebDAV 下载/同步对每条记录跑 normalizeStoreRecord 逐级迁移 + normalizeVideoKey 键归一化

### Bug Fixes

- **P0：v13 迁移在 onupgradeneeded 内裸调 db.transaction() 抛 InvalidStateError**（W3C 规范）→ 升级事务 AbortError → DB 打不开 → 全面数据加载失败；改用 request.transaction（升级事务本体）+ 全部请求 onerror 补 preventDefault + try/catch 防砖库（fake-indexeddb 实证）
- **bilibili 首页/搜索徽章全灭**：bilibili-homepage 仍读 `video::` 键 → 改 storeKey()
- **DB_GET_BULK 缓存写后不失效**（5s 陈旧状态）：invalidateStoreCaches 补 `bulk:` 前缀精确失效
- **batchGet 读路径缺 normalizeStoreRecord**（与 get/getAll 对齐）
- **loadRecord 2s 兜底竞态**：晚到 DB 响应触发重绘，不再卡 '未看'；catch 补日志
- **neodb.read_text 键缺失**（en-US/zh-CN）：书籍页 done 检测失效 → 补全 4 语言块
- **waitForElement 超时整页静默失败**：工厂内 try/catch 优雅跳过注入
- **T12 门控收紧**：neodb 无本地记录时恢复 stub/关联目标创建，done-target skip 保留

### 统计

- popup 移除 bangumi 独立平台计数卡；bangumi 记录按类型（movie/tv/music/book/game）划分统计，与 douban 同机制

### Testing

- 新增 11 个测试文件：db-migration（fake-indexeddb）/ bulk-invalidation / backup-stores / dataset-version / video-overlay / parse-douban-paginator / migration-keys / status-labels / neodb-sync / detail-ui / record-cache / data-scheduler / pt-mteam（375+ 单元测试）

## [5.6.0] - 2026-08-02

### Architecture & Maintainability

- **死代码清理（净删 ~3,300 行）**：删除无调用者的 `MediaDatabase.syncPageRecord` / `getRecordVersion`、`RecordService` 死方法（bulkUpdateStatus/deduplicate/merge/getWatchedKeysAcrossStores）、死模块 memoizer/memory-manager/OptimisticLock/TtlCacheStore、不可达 legacy Douban handler 链（content.ts 已 excludeMatches 全部 Douban 域）、无发送方的 SEHUATANG_* 消息类型
- **跨平台 sync 收敛为单一实现**：`RecordService.syncRecord` 经 `IRecordRepository`（收窄为 findByKey/save）→ `mediaDB.put`（自带缓存失效）
- **去重合并**：`parseRating` ×6 副本 → `shared/douban-extract.ts`；collect 家族 7 页分页四件套 → `shared/composables/usePaginator.ts`；`errorMessage()` ×5 副本 → `utils/error-message.ts`；16 个页面 config retry 循环 → `shared/retry.ts` withRetry
- **新增共享模块**：retry.ts / usePaginator.ts / douban-extract.ts / cross-platform-links.ts（extractCrossPlatformLinks 自 legacy 迁移）

### TypeScript

- **Provider 类型派生自 `Platform.KNOWN`**（消除 config/domain 双平台清单漂移）；`STATUS` 字符串派生自 domain `Status.legacyString`；`MediaTypeId` 字面量联合
- **消息层全链路类型化**：`send<K extends MessageType>` 泛型、handler payload 类型化、`RuntimeMessage.type: MessageType` + payload 非可选 → 26 处 `message.payload!` 归零
- **77 处 untyped catch → `catch (e: unknown)`**，复用 errorMessage() 收窄

### Performance

- **PT 站 dimmer N+1 消除**（nexusphp.ts）：逐行 `ptIdCacheGet` → 单次 `ptIdCacheGetBulk`，并跳过 `data-umm-resolved` 行避免 MutationObserver 全表重扫
- **`handlePtIdCacheGetBulk` 单事务批量**：新增 `MediaDatabase.getCacheEntries()`，O(n) 串行事务 → O(1)
- **useHomepageObserver 容器引用清理**（DOM 已移除节点不再保留）

### Security

- **修复 3 个页面开放重定向防护缺失**（user-media / user-celebrities / doulists 的 onPageChange 缺少 `isSafeDoubanUrl` 同源校验，其余 collect 页均有）

### Modern Syntax

- 22 处内联 `new Promise(r => setTimeout(...))` → `sleep()`；12 处星标字符串循环 → `'★'.repeat()`（Math.max 保护负边界）；3 处拷贝排序 → `toSorted()`；`??=` / `== null` / `dateKey()` 共享工具

### Bug Fixes

- **豆瓣搜索输入框空格处理** (`src/content/douban/components/UmmDynamicIsland.vue`):
  - 输入时允许 1 个末尾空格（2+ 空格折叠为 1），左右空格去除延后到触发搜索时执行（`doSearch` → `normalizeSearchQuery` 已含 trim）
  - 新增 `collapseInputSpaces()`；移除每次击键的完整归一化回写与 `isNormalizing` 重入标志
- **PT 资源名特殊标记适配** (`src/utils/search-normalizer.ts`):
  - 新增 CC / Criterion Collection / RESTORED / THEATRICAL / DUBBED 前置标记剥离：`Mean.Streets.1973.CC.2160p.UHD.BluRay.x265.10bit.DV.FLAC.1.0-ADE` → `Mean Streets 1973`
  - 强标记截断列表新增 UHD / DV / HDR / HDR10 / IMAX 与音频标志（DTS/FLAC/DDP/AAC/AC3/Atmos/TrueHD）
  - 修复 `WEB-DL` 截断死正则（连字符预处理转空格后永不匹配，改为 `WEB.DL` 通配符适配空格形式）
  - strip 列表增加 CJK 负向前瞻守卫：`CC字幕` / `DC动画电影宇宙` 等中文短语不再被误剥离
  - UNCUT / DC 刻意排除：与真实标题碰撞（Uncut Gems、AC/DC、DC League of Super-Pets）

### Tests

- 新增 32 个测试（search-normalizer 本文件 64 个全过）：特殊标记剥离、真实标题碰撞回归、CJK 守卫、空格输入行为、幂等性
- 新增 `tests/unit/optimization-shared.spec.ts` 14 个测试：parseRating / isSafeDoubanUrl 守卫 / withRetry 重试时序 / dateKey 格式化
- 全量单元测试 164 个通过，`vue-tsc --noEmit` 零错误，`npm run build` 通过，`npm audit` 0 漏洞

## [5.5.0] - 2026-08-01

### Features

- **豆瓣评分 5分制 → 10分制 全链路适配** (`src/content/douban/shared/rating-scale.ts`):
  - 新增 `rating10ToDoubanStars`（10制→5星，UI 回填）/ `doubanStarsToRating10`（5星→10制，DB 写入）/ `shouldWriteRecord`（auto-save 守卫）
  - `Rating.fromStars()` 领域工厂: 5星制 ×2 转换为 0-10 制，校验 1-5/0.5 步进
  - 修复豆瓣详情页已看记录评分未正确存储与后续不更新的 bug（initialRating 反向转换 + auto-save 守卫放开 + 页面未评分不覆盖已有评分）
  - `src/utils/search-normalizer.ts` 复用评分转换（`doubanStarsToRating10` 委托领域层，消除重复）
- **搜索组件 IMDb 链接识别与提取** (`src/content/douban/shared/imdb-extract.ts`):
  - 从搜索结果 abstract/abstract_2/url 或顶层 imdb 字段提取 tt-xxx ID
  - 支持完整 URL / `IMDb: ttxxx` 标签（半角/全角冒号）/ 裸 tt-id
  - 搜索卡片显示 IMDb 徽章链接（点击跳转 imdb.com）

### Bug Fixes

- **PT 文件名 V2 版本标记剥离** (`src/utils/search-normalizer.ts`): `Wrinkles.2011.V2.1080p...` → `Wrinkles 2011`
  - 新增 `V\d+` 独立 token 剥离 + `-` 预处理转空格（修复 `2Audio-ADE` 残留）
  - CJK 连字符标题回归保护（`X-战警` → `X 战警`）
- **IMDb 链接搜索输入规范化**: `https://www.imdb.com/title/tt22084616/` → `tt22084616`
  - 在字符替换前提取 tt-id，避免 URL 被拆成垃圾 token
- **game-detail 页 HTML 消毒**: 对齐 detail 页，`extractMetaRows`/`extractSynopsis` 增加 DOMPurify.sanitize

### Security

- **IMPORT_DATA 设置白名单收紧** (`src/entrypoints/background/handlers/data.ts`):
  - import 白名单改为 `IMPORT_SETTINGS_KEYS = EXPORT_SETTINGS_KEYS`，排除 webdavUrl/webdavUsername/webdavPassword 凭据键
  - 修复恶意备份可重定向 WebDAV 同步导致数据外泄的漏洞（安全审计 #4a）
- **WebDAV 远程数据校验** (`src/entrypoints/background/handlers/webdav.ts`):
  - download/sync 双路径增加 `RECORD_STORES` 校验 + record 结构校验
  - 修复恶意 WebDAV 端点可向任意 store 写入的漏洞（安全审计 #4b）
- **经 5 成员安全审计团队验证**: 3 猎人 + 2 PoC 工程师，双轮独立验证，0 可利用漏洞

### Refactors

- **Vue 组件 defineModel 化**: Input / SegmentedControl / OptionPicker / UmmSearchFilter
- **TypeScript erasableSyntaxOnly 兼容**: 11 处 parameter properties 改写为显式字段声明（TS7 前置）
- **类型收紧**: catch-unknown 收窄、SendResponse `any`→`unknown`、`Record<string, any>`→`unknown`
- **UmmSearchCard 嵌套 `<a>` 修复**: IMDb 徽章重构为独立链接 + CSS 定位

### Build / Dependencies

- **Vite 8.2.0**（Rolldown 默认打包器）: `build.rollupOptions` → `build.rolldownOptions`
- **WXT 0.21.3**（ModuleRunner 重写）: 破坏性变更审计通过，无 url: imports 等阻塞项
- **Vue 3.5.40 / vue-router 5.2.0 / vue-i18n 11.4.8 / @vueuse 14.4.0** 等 18 依赖升级
- **TypeScript 6.0.3 保持**（官方稳妥路线，TS7 因 vue-tsc 不兼容暂缓）: tsconfig 启用 `erasableSyntaxOnly` + lib ES2024
- **修复 scripts/package.js + data-export.js 读取不存在 manifest.json 的打包崩溃**（改为读 wxt.config.ts/package.json）

### Tests

- 新增 16 个测试: 评分制式适配（8）、IMDb 提取（10）、import 白名单安全回归（3）、V2/IMDb URL/CJK 回归（5）
- 全量单元测试 125 个通过，`vue-tsc --noEmit` 零错误，`npm run build` 通过，`npm audit` 0 漏洞

## [5.4.1] - 2026-07-31

### Bug Fixes

- **豆瓣搜索规范化修复** (`src/utils/search-normalizer.ts`):
  - 季/集标记保留实际季数: `S03E1` / `S03.E01` / `S3E1` → `Season 3`（此前硬编码为 `Season 1`）
  - 新增强信号 release 标记截断（分辨率/来源/编码 token）: 无年份的 PT 文件名 `A.Knight.of.the.Seven.Kingdoms.S01.1080p.WEB-DL.DDP5.1.x265.10bit-Yumi@FRDS` → `A Knight of the Seven Kingdoms Season 1`
  - 移除年份截断（`slice` 到年份末尾会误删年份后的标题词），函数保持幂等，搜索页回填查询不再二次变换
  - **CJK 搜索词保护**: 截断点后含 CJK 字符时不截断（`4K修复版` / `大话西游 4K修复版` 等中文搜索词不再被清空）
  - 弱信号列表扩展: TRUHD/DUAL/MULTi/HYBRID（无分辨率标记伴随的音频/语言标志）
  - 回溯正则改 lazy 量化符（`\s+?`/`\s*?`），消除 O(n) 二次回溯

### Tests

- 新增 `tests/unit/search-normalizer.spec.ts`: 28 个用例（季标记/ release 截断/ CJK 保护/ 垃圾 token/ 幂等性）
- 验证: `vue-tsc --noEmit` 零错误，`npm run build` 通过，全量单元测试 86 个通过

## [5.4.0] - 2026-07-22

### Features

- **豆瓣音乐收藏页深度适配**: 新增 `music.douban.com/mine?status=*` / `music.douban.com/people/{uid}/collect|wish|do` 页面完整注入
  - 新页面类型 `music-collect` → `url-detector.ts` / `early.ts` / `hide-nav.ts` / `main.ts` / `css-composer.ts` / `css-map.ts`
  - Vue 覆盖层: 用户信息栏（头像/昵称/导航链接）、排序切换（时间/评价/标题）、专辑网格卡片（1:1 封面比例）、评分展示（豆瓣音乐 1-3 星 → 10 分制映射）、分页器
  - DOM 数据提取: 支持 `mine?status=*`（无 userId 路径）和 `people/{uid}/collect` 两种 URL 格式
  - 导航隐藏: 全局导航栏 + 音乐导航栏

- **豆瓣音乐个人主页深度适配**: 新增 `music.douban.com/people/{uid}/` 页面完整注入
  - 新页面类型 `music-profile` → `url-detector.ts` / `early.ts` / `hide-nav.ts` / `main.ts` / `css-composer.ts` / `css-map.ts`
  - Vue 覆盖层: Hero 头像区域、统计栏（听过/添加条目数）、最近听过专辑网格、喜欢的艺术家标签列表、音乐豆列列表
  - DOM 数据提取: 从 `.music-user-profile` 提取头像/用户名，`#db-music-mine` 提取专辑，`#musicians` 提取艺术家，`.aside .mod.doulist` 提取豆列

### Code Quality

- **代码审查修复**: 5 轴审查（正确性/可读性/架构/安全/性能），修复 1 个 Important + 4 个 Suggestion：
  - `music-profile-data.ts`: 空 `href` 守卫（专辑/艺术家/豆列条目）
  - `music-collect/App.vue`: `toRatingScore()` 公式修正（n=3 → "10.0"）
  - `music-profile/App.vue`: 参数重命名避免 shadowing

### Security

- **0 项安全漏洞**: 安全审计确认——所有 DOM 提取使用 `textContent`，URL 经 `startsWith('http')` 守卫 + `/subject/\d+/` 正则过滤后使用，无 innerHTML 渲染/无 eval/无硬编码密钥
- `npm audit`: 3 项已知漏洞（adm-zip/esbuild/shell-quote），均为 dev 依赖，无可用的修复版本，不影响生产

### Chores

- `.localref/` Windows Zone.Identifier 工件清理
- `test-results/` 过期 Playwright 报告清理（545KB）
- 测试验证: `vue-tsc --noEmit` 零错误, `npm run build` 通过
- Code review: 1 Important + 4 Suggestion 全部修复
- Assisted-by: DeepSeek V4 via OpenCode

- **豆瓣丛书系列页面深度适配**: 新增 `book.douban.com/series/{id}` 页面完整注入
  - 新页面类型 `series` → `url-detector.ts` / `early.ts` / `main.ts` / `css-composer.ts` / `css-map.ts`
  - Vue 覆盖层: 丛书标题/出版社/册数/简介、排序切换（收藏数/出版时间）、书籍列表含封面高清图（/s/→/l/）、评分展示、记录状态徽章（已读/想读/在读）、分页器
  - 书籍记录状态从 IndexedDB 异步加载（`loadRecordMap('book')`），每本书自动显示阅读状态
  - 排序按钮动态识别 `?order=time` URL 参数，无需依赖 DOM 文本解析
  - 跨页总数估算：有分页器时使用 `totalPages × itemsPerPage`

### Code Quality

- **Oracle 代码审查**: 5 轴审查（正确性/可读性/架构/安全/性能），修复 3 个 Critical 问题：
  - `totalCount` 从 `items.length`（仅当前页）改为分页器估算
  - `volumes` 提取从全页 `body.textContent` 扫描改为 `.clear-both` 精准定位
  - 简介提取从 `div[style*="margin-bottom:25px"]` 脆弱选择器改为 `h2:contains("简介")` 兄弟元素
- **注释精简**: App.vue 冗长 JSDoc 移除，data.ts 保留必要英文注释
- **formatCount 统一**: 移除不一致的 `k` 单位，统一使用中文 `万` + `toLocaleString`

### Security

- **0 项安全漏洞**: 安全审计确认——所有 DOM 提取使用 `textContent`（无 innerHTML），URL 经 `startsWith('http')` 守卫 + `/subject/\d+/` 正则过滤后使用，无 eval/innerHTML/Function 动态执行，无硬编码密钥，无 SSRF 向量

### Chores

- Version bump 5.3.0 → 5.4.0
- `.gitignore` 扩展: +82 行防御性条目（IDE/Fleet/Docker/DevContainer/Sass/Rollup/Sentry/Storybook/Cypress/Playwright 等）
- 测试环境清洁: 无残留测试进程，无过期测试产物，Playwright 浏览器二进制已忽略
- 测试验证: `vue-tsc --noEmit` 零错误, `npm run build` 通过
- Code review: 3 Critical + 2 Important + 1 Important + 4 Suggestion 全部修复，Oracle 安全审计通过
- Assisted-by: DeepSeek V4 via OpenCode

## [5.3.0] - 2026-07-22

### ⚠️ Dependency Upgrades

- **pinia** 3.0.4 → **4.0.2** (major): Added `@vue/devtools-api ^8.1.5` as explicit
  dependency (previously bundled). API-compatible — no breaking changes for consumers.
- **adm-zip** 0.5.18 → **0.6.0** (major): Security fix (CVE-2026-39244 — ZIP bomb
  memory exhaustion). Removed `@types/adm-zip` (types now bundled).
- **vue** 3.5.38 → 3.5.40, **vue-router** 5.1.0 → 5.2.0, **vite** 8.1.4 → 8.1.5,
  **@vitejs/plugin-vue** 6.0.7 → 6.0.8, **tailwindcss** 4.3.2 → 4.3.3,
  **@tailwindcss/vite** 4.3.2 → 4.3.3, **vue-i18n** 11.4.6 → 11.4.7, **tsx** 4.23.0 → 4.23.1

### Performance

- **Page Visibility API**: New `intervalWhenVisible()` utility pauses polling
  when the tab is hidden. Applied to 5 key timers: router SPA poll (1s),
  detail/game-detail record refresh (3s each), TMDB card scan (2s), YouTube
  URL watch (3s). Eliminates unnecessary CPU work in background tabs.
- **background.ts switch splitting**: Extracted 400-line `handleMessage()` switch
  into 3 dedicated handler modules (`db.ts`, `bilibili.ts`, `download.ts`).
  Reduces background.ts by ~246 lines, improves single-responsibility.
- **Router log cleanup**: 11 `console.log` calls migrated to runtime-gated
  `infoLog`/`errorLog` — silently disabled in production builds.
- **Dead code removal**: Deleted `useBadge.ts`, `IIdentityRepository.ts`,
  `IdentityFactory.ts`.
- **Throttle/debounce consolidation**: Unified 3 duplicate `throttle` and 5 inline
  `debounce` implementations into shared `@/utils` exports.

### Fixes

- **SEHUATANG_ADD**: Wrapped in DataScheduler to respect rate limits and retry
  policy (was bypassing the queue).
- **BILIBILI_SAVE**: Added `broadcast('record:updated')` so content scripts
  receive real-time updates when a Bilibili record changes.
- **visibility.ts `paused` not checked**: `intervalWhenVisible.tick()` now
  consults the `paused` flag — programmatic `pause()`/`resume()` actually works.

### Maintenance

- Updated `.gitignore` with script runtime artifacts and snapshot diff patterns.
- Removed unused `@types/adm-zip` dependency.
- Added TypeScript 7 compatibility assessment: blocked by vue-tsc
  `require.resolve('typescript/lib/tsc')` — pending upstream Volar update.

## [5.2.3] - 2026-07-22

### Fixes

- **Douban detail page data sync**: Auto-save records to IndexedDB when the
  Douban API confirms a watched/wishlist status but the legacy DOM-based scan
  fails (missing `form[action="remove"]` for no-rating entries) — closes a gap
  where API-detected statuses never entered the local DB
- **Cross-platform linkedIds reconciliation**: On every page load, extract
  IMDb/TMDB IDs from the current DOM and merge any new ones into the stored
  record. Automatically creates the corresponding platform store entries
  (`imdb_records`, `tmdb_records`) for newly detected associations
- **NeoDB "Open" button**: `neoDBInjector` now loads the actual DB record
  instead of using a stale closure variable or `null` — the "Open in NeoDB"
  button reliably appears when `linkedIds.neodb` exists
- **Rating dialog 403 guard**: `fetchInterest()` no longer unconditionally
  clears initial status/rating on 403/302/301 responses — preserves valid
  values loaded from IndexedDB or DOM detection

### Performance

- **DB_GET_ALL cache invalidation**: Added `all:{store}` cache invalidation
  to `DB_PUT`, `DB_DELETE`, and `DB_SYNC_PAGE_RECORD` handlers — content
  scripts using `Store.dbGetAll()` no longer receive stale data for up to
  5 seconds after a write

### Security

- No new vulnerabilities introduced; all changes operate within the existing
  content script ↔ Service Worker message-passing boundary
- Inputs are DOM-extracted content-script data serialized through structured
  clone — no injection surface

### Chores

- Version bump 5.2.2 → 5.2.3
- `.gitignore` expanded: runtime/daemon artifacts (`nohup.out`, `*.pid`),
  Playwright browser binaries, Yarn Berry state, macOS resource forks
- Code review: 5-axis audit — correctness, security, readability, architecture,
  performance (all passed)
- Security audit: 0 new findings — all changes are read/write within existing
  `chrome.runtime.sendMessage` patterns
- Test verification: `vue-tsc --noEmit` zero errors, `npm run build` passes
- Assisted-by: DeepSeek V4 via OpenCode

## [5.2.2] - 2026-07-21

### Fixes

- **Douban detail page text selection**: Removed `:host { user-select: none }` from shared page-layout and 5 per-page CSS files — the overlay's title, aka/alias meta chips, music track list, synopsis, comments, and all other text content are now selectable. Interactive UI elements (status badges, interest bar, search chips, gallery overlay) keep their own `user-select: none` rules and remain non-selectable

### Chores

- Version bump 5.2.1 → 5.2.2
- `.gitignore` fix: removed `tests/` directory-level ignore — the 5 test source files are tracked by git (test artifacts continue to be ignored via `test-results/` and `playwright-report/`)
- Build verification: `npm run build` + `npm run type-check` passed
- Security audit: 11 vulnerabilities reviewed — all transitive from `wxt` → `web-ext-run` (dev toolchain only, none exploitable in production)
- Code review: passed — CSS-only changes, zero I/O or data exposure risk
- Test verification: 58 unit tests all pass
- Cleared stale `test-results/` artifacts

## [5.2.1] - 2026-07-19

### Fixes

- **Douban detail pages**: Restored doulist dialog functionality — the "添加到片单" button now opens the dialog correctly on overlay-based detail pages
- **Theme consistency**: Fixed doulist dialog panel theme mismatch — the dialog now correctly follows the extension's dark/light theme setting

### Chores

- Version bump 5.2.0 → 5.2.1
- Code review: passed — minimal changes, no regression
- Security audit: passed — no I/O touch, no data exposure, no execution risks
- `.gitignore` audit: comprehensive coverage confirmed
- Removed stale `test:integration` script (target directory does not exist)
- Cleaned up stale test artifacts

## [5.2.0] - 2026-07-19

### Architecture

- **Domain layer wiring**: Created `RecordRepositoryAdapter` implementing `IRecordRepository`, wired `RecordService` into background handler chain — domain DDD layer is now connected to runtime for the first time
- **DataScheduler routing**: All 14 handler paths (export/import, statistics, WebDAV, adult-av, Sehuatang) now route through `DataScheduler` for rate limiting, retry, and monitoring
- **IndexedDB transaction fixes**: `put()` atomicity — read version and write in single transaction; `syncPageRecord()` two-phase read (separate transactions) → write (single `readwrite` transaction) — eliminates race condition
- **Event broadcasting**: Added `broadcast()` calls to data, WebDAV, and adult-av handlers — content scripts now receive `record:updated` and `sync:completed` events from all data paths
- **Cache fixes**: `TtlCacheStore.clear()` implemented, `DbAdapter` interface extended with `clear()` method
- **RecordService fixes**: `deduplicate()` now properly groups records by shared `linkedIds` instead of being a no-op stub

### NeoDB

- **Book detail page support**: Added `neodb.social/book/` URL parsing, content script matches, router dispatch, and i18n `read_text` keys — NeoDB books now have status chips and cross-platform sync
- **Auto-sync restoration**: Refactored `onCrossPlatformSave()` into 3 explicit cases (no link, link + status changed, link + status unchanged) with rating protection. Added `syncNeoDBOnLoad()` companion check — when auto-sync is enabled, existing watched records on Douban pages are automatically verified and linked on page load
- **NeoDB push button refresh**: `syncNeoDBOnLoad()` now calls `injectNeoDBPushButtons()` after creating a new NeoDB link — the "Open in NeoDB" button appears immediately

### CSS Consolidation

- **7 shared CSS patterns**: Extracted scrollbar (`base.css`), media format chips (`media-chips.css`), title bar left stripe (`titlebar.css`), empty state (`empty-state.css`), NeoDB button colors (`design-tokens.css` variables), paginator (`paginator.css`), user bar (`userbar.css`) — eliminating ~600 lines of duplication across 35 files
- **Dark theme token alignment**: Fixed `--umm-color-surface-secondary`, `--umm-color-text-secondary`, `--umm-color-border` values in `design-tokens.css` to match `style.css` (hue 230→240)

### Code Quality

- **Mukaku refactor**: Decomposed 776-line `mukaku.ts` into 7 focused modules (`config.ts`, `toast.ts`, `dom.ts`, `cache.ts`, `api.ts`, `handler.ts`, `index.ts`) — `(Store as any)` casts consolidated from 4 call sites to 2 typed wrappers in `cache.ts`
- **Barrel cleanup**: Removed 4 re-export indirection layers from `src/shared/`; deleted dead `src/features/identity/` module; moved `src/shared/types/toast.ts` → `src/shared/toast.ts`
- **Naming fixes**: `GameDetailData.ts` → `game-detail-data.ts`; `StoreRecord` interface renamed to `StoreRecordSnapshot` (with backward-compatible type alias)
- **Dead code removal**: Deleted `makeRecordKey()` (unused), `IRecordRepository.syncRecord()` (unimplemented), `features/identity/` (empty shim), `enhancers/douban-search-bar.ts` (confirmed dead)
- **Platform expansion**: `Platform.KNOWN` extended from 4 to 9 platforms (added bilibili, youtube, javdb, mukaku, sehuatang); `displayName` fixed for special cases (IMDb, TMDB, NeoDB, JavDB, Bilibili)

### Injection Architecture

- **Eliminated 3x Douban injection**: Migrated `injectGlobalStyles()` and `SHOW_TOAST` handler into `mountDoubanMain()`; added `excludeMatches` to `content.ts` for 9 Douban URL patterns — legacy `content.ts` now only runs on non-Douban sites (IMDb, NeoDB, PT, TMDB, etc.)
- **Legacy bridge**: Created `src/content/douban/shared/legacy-bridge.ts` — stable import target for 5 dependencies from the legacy system, enabling the new Douban overlay to function without the legacy `content.ts`

### MCP / Tooling

- **Updated `MediaType.require()` error message**: Added `game` to the list of valid types
- **Updated `.gitignore`**: Added `docs/plans/`, `docs/superpowers/specs/`; fixed `.agents/` directory slash

### Testing

- **58 unit tests**: Added Playwright-based tests for all domain value objects — `Status` (14), `Rating` (12), `Platform` (10), `StoreRecord` (12), `MediaType` (10)

### Security

- `npm audit` reviewed: 11 vulnerabilities (1 low, 2 moderate, 5 high, 3 critical) — all transitive from `wxt` → `web-ext-run` (Firefox extension tooling), none exploitable in production
- No secrets in codebase
- All external data flows through `safeSendMessage` with typed message passing

## [5.1.0] - 2026-07-18

### Features

- **YouTube 全链路集成**: 新增 YouTube 平台全线管理
  - 详情页 WXT 内容脚本 (`youtube-homepage.content`)，浮动按钮 + 状态弹窗 + 播放进度自动标记
  - 深浅主题适配：MutationObserver 监听 `html[dark]` + `prefers-color-scheme`
  - SPA 导航适应：popstate/pushState/replaceState 拦截 + 3s 轮询兜底，自动跟随视频切换
  - 首页/搜索/频道列表页视频卡片注入 UMM 状态徽章 + 暗淡效果
  - 详情页推荐列表/UMM 状态徽章注入（覆盖新格式 `yt-lockup-view-model`）
  - 播放列表面板适配 (`ytd-playlist-panel-video-renderer`)
  - URL 自动识别：`youtube.com/watch?v=` 和短链接 `youtu.be/`
  - Popup Dashboard 新增 YouTube 统计卡片，Options 全线管理页面集成
  - 新增 `youtube_records` store（DB_VERSION=10→11），`Identity.fromUrl()` 支持 `/watch?v=VIDEO_ID`
- **Bilibili 首页瀑布流注入**: 新增 `bilibili-homepage.content` 入口点，首页和搜索结果页视频卡片注入 UMM 状态标签（未看/想看/已看/在看），已看自动淡化，评分展示，动态加载
- **Bilibili 视频进度自动标记**: VideoProgressTracker 根据视频时长动态计算阈值（55%-70%），播放到达阈值自动标记为"已看"
- **Bilibili 投币检测自动标记**: 检测到投币按钮显示"已用完"时自动标记为"已看"(rating=7)
- **Bilibili 推荐列表状态注入**: 详情页推荐视频卡片注入 `data-umm-rec-badge` 状态标签
- **Bilibili 合集列表页适配**: 支持 `/list/{seriesId}?bvid=BVxxx` 合集/系列页面，BVID 从 URL query params 提取
- **TMDB 内容脚本集成**: 新增 TMDB (themoviedb.org) 支持
  - 首页视频卡片注入 `.umm-homepage-badge` 状态徽章
  - 详情页注入 `.umm-status-chip` 状态标签
- **豆瓣登录过期检测**: useInterest 新增 `isDoubanLoggedIn()` 检测 DedeUserID cookie，403 时弹出 FloatingToast 提示重新登录

### Performance

- **Mukaku 链路优化**: 手术级性能与内存优化
  - 添加 handler 级 `watchedIdCache`（30s TTL），消除重复 `dbGetAll` 调用（减少 ~90%）
  - `probeCache` 添加 LRU 上限（500 条），消除内存泄漏
  - 批量读取 watched/unwatched 集合，替代逐卡片 2N 次 IndexedDB roundtrip
  - IntersectionObserver 替代全 document MutationObserver，降低 CPU 占用
  - Toast 更新改用 `requestAnimationFrame`，简化节流机制

### Fixes

- **Bilibili 详情页保存**: 增加 `saveRecord` 回调检查，确保保存操作可追踪错误
- **Bilibili 平台分布**: `handleGetAllRecords` 统一 Bilibili 记录 type 为 `video`，Options OverviewTab 添加类型安全网归一化
- **Options 总览缺 B站统计**: StatsGrid 三数组同步追加 `bilibili` 条目
- **YouTube/Bilibili 暗淡卡片悬停恢复**: 移除 `pointer-events: none`，改用 CSS `:hover` 规则
- **热力图色阶**: 改用 `log2` 对数压缩替代 `sqrt`，避免大 maxDaily 时低值坍缩到 level 1

### Changed

- **wxt.config.ts**: 添加 `*://www.bilibili.com/*`、`*://search.bilibili.com/*`、YouTube、TMDB 到 `host_permissions` 和内容脚本 matches

### Chores

- Code review 通过：YouTube/Bilibili/TMDB 内容脚本，安全审计通过
- 安全审计：无 innerHTML/document.write/eval，无 as any/@ts-ignore，无硬编码密钥
- `.gitignore` 复核通过：目录级模式全覆盖
- 测试产物清洁：无过期测试产物或残留进程
- type-check + build 通过
- 添加简洁英文注释

## [5.0.0] - 2026-07-14

### Features

- **Bilibili 集成**: 全新 WXT 内容脚本入口点 (`bilibili.content`)，在 Bilibili 视频详情页注入悬浮按钮 + 评分弹窗
  - 状态跟踪：未看 / 想看 / 在看 / 已看 循环切换
  - 评分输入：0-10 分，仅"已看"状态可评
  - 深浅主题适配：MutationObserver 监听 `html[data-theme]` + `prefers-color-scheme`
  - SPA 导航适应：pushState/replaceState 拦截 + 3s 轮询兜底，自动跟随视频切换
  - 风格统一：`data-umm-bili-*` 属性前缀，hover/active 动效，状态色光阴影
- **Bilibili 平台支持**: 全线管理页面集成 B站
  - Options 评分管理：URL 自动识别 + BV 号验证（`BV[a-zA-Z0-9]+`）
  - Options 关联管理：URL/BV ID 自动检测 + 跨平台关联
  - Popup 统计看板：B站 计数卡片
  - 后台统计聚合：GET_STATISTICS / GET_ALL_RECORDS 含 bilibili 数据
- **新增 Domain 类型**: `video`（视频），用于 Bilibili 等纯视频平台
- **自动检测平台切换**: 输入 bilibili URL 或 BV 号自动切换到 B站 平台

### Architecture

- **Bilibili 链路重构**: 死代码清理 + WXT 规范化
  - 删除 `icons/bilibili-float.js`（旧版 raw JS，放在 icons/ 目录）
  - 删除 `src/entrypoints/content/handlers/bilibili.ts`（无引用的死代码）
  - 移除 wxt.config.ts 手动 content_scripts，WXT 自动发现 entrypoint
  - 数据 KEY 格式统一：`video::BVID` 替代裸 `BVID`
- **样式模板化**: 提取 `s*()` 函数模板（sBtnFloat, sBadge, sCard 等 10+ 模板）
- **主题观察器**: `startThemeWatch()` + `applyModalTheme()` 实时响应主题变化

### i18n

- 新增 `platform.bilibili` 键（zh-CN/zh-TW: B站, en: Bilibili）
- 新增 `stats.bilibili` 键（Bilibili 统计标签）
- 新增 `stats.video` 键（视频类型标签）
- 总 keys: 180 (3 locales, 100% 覆盖)

### Chores

- Version bump 4.13.3 → 5.0.0
- npm audit 审计：9 项漏洞（全部在构建工具链，非运行时依赖）
- Gitignore 审计：已全覆盖
- 测试目录审计：tests/ 7 个单元测试文件，无过期产物

## [4.13.3] - 2026-07-12

### Architecture

- **Identity 系统合并**: `shared/identity.ts` 消除 URL 解析重复逻辑，委托给 `domain/identity/Identity.ts`，代码缩减 71%（-272 行）
- **CSS token 对齐**: `design-tokens.css` 颜色值与 `style.css` 同步（light/dark 双模式），间距从 px 统一为 rem
- **死代码清理**: 删除 `enhancers/douban-search-bar.ts`（无引用）
- **导入路径规范化**: 8 个文件从 `@/features/identity` 迁移至 `@/shared/identity`
- **脚本修复**: `add-umm-prefix.js` 硬编码绝对路径改为动态路径

### Documentation

- **README.md 重写**: 更新至 4.13.2 架构，Mermaid 架构图，完整项目结构
- **README.en.md 重写**: 英文版同步更新
- **AGENTS.md 重写**: 全面架构文档，包含所有入口点、域层、CSS 三系统、消息类型等

### Chores

- Version bump 4.13.2 → 4.13.3
- 架构审计报告 6 份写入 `docs/audit/`

## [4.13.2] - 2026-07-12

### Fixed

- **Mukaku 已看判断误将"想看"(status=1)视为"已看"**: `getIdSet()` 使用 `record.status >= 1` 筛选，将 wishlist 记录错误归入已看集合，导致非已看视频在 Mukaku 页面被标记为已看并置灰
  - `mukaku.ts`: `getIdSet()` 过滤条件 `>= 1` → `>= 2`，对齐 DB 层 `getWatchedIds()` 定义

### Chores

- Version bump 4.13.1 → 4.13.2
- 清理迁移残留的空目录 (`entrypoints/`)
- `.gitignore` 补充遗漏的临时目录模式

## [4.13.1] - 2026-07-12

### Fixed

- **NeoDB 同步后本地记录未保存**: 手动/自动 NeoDB 推送成功后，当 `linkedIds.neodb` 未变化或 status 与已有记录一致时，douban record 的 `Store.dbPut` 被条件跳过，导致 `updatedAt` 从不刷新、记录状态停滞
  - `sync-neodb.ts`: 推送后无条件保存 douban record + 刷新 `updatedAt`；neodb record 的 `updatedAt` 始终刷新
  - `douban-neodb.ts`: 移除 `linkedIds.neodb` 变化判断，推送后始终保存 douban record
  - `neodb-push.ts`: 推送后刷新 douban record 的 `updatedAt` 和 neodb record 的 status/rating/updatedAt
  - `useCrossPlatformSync.ts`: 推送后刷新 douban record 的 `updatedAt`

## [4.13.0] - 2026-07-11

### Added

- **豆瓣游戏探索页深度适配**: 新增 `www.douban.com/game/explore` 页面完整注入
  - 页面类型 `game-explore` → `url-detector.ts` / `early.ts` / `main.ts` / `css-composer.ts` / `css-map.ts`
  - 数据提取: `GlobalData` JS 对象解析（支持 key-by-key 赋值格式） + DOM 回退（items/filters/sorter）
  - 筛选栏: 类型/平台两组 chip 按钮，选中态根据当前 URL 参数动态映射，点击 toggle 选中/取消
  - 排序: 评分/按时间排序，`currentSort` 直接读 URL `?sort=` 参数
  - 游戏卡片: 单列列表，封面+标题+内联状态徽章（玩过/想玩/在玩）+类型/platform chips+评分+短评
  - 加载更多: `GET /j/ilmen/game/search?more=N` 游标分页，总结果数精确显示
  - 灵动岛: 新增"游戏"导航入口，游戏搜索使用 `?q=` 参数同站导航（保留当前 filter/sort）
- **豆瓣游戏详情页标记状态增强**: `scanDoubanPageStatus()` / `GameDetailData.ts` 使用精确匹配 `我玩过`/`我想玩`/`我最近在玩` 而非子串
- **游戏页搜索框预填**: 从 URL `?q=` 直接读取初始搜索关键词

### Added

- **豆瓣游戏详情页深度适配**: 新增 `www.douban.com/game/{id}` 页面完整注入，沿用电影详情页风格
  - Vue 覆盖层: 封面海报、评分卡片(分布条)、元数据(类型/平台/开发商等)、简介、媒体画廊(视频+图片16:9)、推荐网格(含UmmMediaCard+DB状态) 和 热门短评(含游戏平台标签)
  - 列表转芯片: 类型/开发商/发行商等多值字段自动分割为 `umm-meta-chip`
  - 收藏状态: 玩过/想玩/在玩 通过 UmmInterestBar 按钮状态显示，短评支持从 DOM 回退提取
- **添加到豆列**: `DOULIST_CAT_MAP`/`LABEL_MAP` 新增 `game` 类型，Vue 模板添加 `.umm-dl-trigger` 按钮
- **全链路数据同步**: `router.ts` + `content.ts` 添加游戏URL匹配，`fullInit()` 覆盖游戏页；`scanDoubanPageStatus()` 扩展 `.collection-section` DOM 扫描；`extractCommentFromPage()` 增加游戏页 `.collection-comment` 提取
- **身份标识/组件体系**: `Identity.fromUrl()` 解析 `www.douban.com/game/{id}`；`UmmStatusBadge` 新增 `game` 类型({已玩,想玩,未玩,在玩})；`UmmDynamicIsland`/`UmmMediaCard`/`UmmPageLayout`/`UmmStatusBadgeWrapper` props 支持 `'game'`

### Fixed

- **游戏详情页子路径误匹配**: 视频/图片/评论等 `/game/{id}/XXXX` 子页面不再触发详情注入 — `isGameDetailPage()`/路由匹配/content.ts 全面加 `\/?$` 结尾约束
- **NeoDB/cross-platform 异步链路**: `App.vue onMounted` 调用 `fetchInterest()` 后注入 NeoDB 按钮；`onCrossPlatformSave` 完整执行跨平台同步+NeoDB推送
- **NeoDB 自动同步评分保护**: 已有本地 NeoDB 记录且 status 相同时，`syncNeoDBRecord()` 将 `pageRating` 设为 0 使 API 跳过评分更新（`markItem` 中 `rating_grade` 仅在 `rating > 0` 时发送），保护用户手动设置的精确评分（NeoDB 支持 0.5 分跨度）
- **NeoDB 自动同步重复记录防护**: `syncNeoDBRecord()` 中 `linkedIds.neodb` 新增 guard（仅不同时写入），`neodbKey` 优先使用已有 `linkedIds.neodb` 防止 API 返回不同 UUID 时创建重复记录
- **NeoDB 手动推送本地记录未同步**: `performNeoDBPush()` 更新已有 NeoDB 记录时补全 `status`/`rating`/`updatedAt` 同步（之前仅更新 `linkedIds`）
- **NeoDB 自动同步本地记录未同步**: `syncNeoDBRecord()` 更新已有 NeoDB 记录时补全 status 变化时的 `status`/`rating`/`updatedAt` 同步（之前仅更新 `linkedIds`）

### Chore

- codereview 通过：Shadow DOM 隔离、`credentials: include` API 调用、textContent/innerHTML 只读提取
- 安全审计通过：纯 DOM 提取 + Vue 模板插值，无 XSS/注入风险；Content Script Shadow DOM 隔离避免样式污染
- `.gitignore` 补充 AI 辅助目录、MCP 配置等 11 条模式
- 清理 `test-results/` 运行产物
- type-check + build 通过
- 63 项单元测试全部通过
- 新增 `performNeoDBPush` 写入后立即读回验证日志

### Added

- **豆瓣读书书评主页适配**: 新增 `book.douban.com/people/{uid}/reviews` 页面类型 `book-reviews`，覆盖用户书评列表的封面、标题、评分、内容预览、阅读统计、分页
- **豆瓣读书书评详情页适配**: 新增 `book.douban.com/review/{id}/` 页面类型 `book-review-detail`，覆盖书评正文、作者栏、评分、侧边栏书籍信息(作者/出版/页数)、阅读统计
- **豆瓣读书收藏页适配**: 新增 `book.douban.com/people/{uid}/{collect|wish|do}` 页面类型 `book-collect`，覆盖读过/想读/在读三种状态的书籍网格、排序、分页
- **豆瓣读书收藏作者页适配**: 新增 `book.douban.com/people/{uid}/authors` 页面类型 `book-authors`，覆盖作者头像、身份、作品网格
- `isBookUserReviewsPage()` / `isBookReviewDetailPage()` / `isBookCollectPage()` / `isBookAuthorsPage()` URL 检测 + PageType 联合类型
- `pages/book-reviews/`, `pages/book-review-detail/`, `pages/book-collect/`, `pages/book-authors/` 四个模块
- `styles/book-reviews.css`, `book-review-detail.css`, `book-collect.css`, `book-authors.css` Shadow DOM 样式
- 共享 CSS 安全网: `userbar.css` (UmmUserBar 样式 Shadow DOM 副本), `paginator.css` (UmmPaginator 样式 Shadow DOM 副本)

### Fixed

- **Shadow DOM scoped CSS 失效**: Vue 3 scoped CSS 在 `cssInjectionMode:manual` 下不会被注入 Shadow DOM；创建共享 `userbar.css`/`paginator.css` ?raw 导入作为安全网，覆盖所有使用 UmmUserBar/UmmPaginator 的 7 个页面类型
- **书评列表标题提取错误**: `querySelector('.nlst h3 a[href*="/review/"]')` 会匹配展开箭头链接，改为 `.nlst h3 > a` 直接子元素选择器
- **设置页 body 样式被覆盖**: `overlay.css` 的 `html { background }` 通过模块级静态导入对所有 book.douban.com 页面生效；添加 `excludeMatches: ['*://*.douban.com/settings/*']` 从 manifest 级排除
- **分页导航安全加固**: `book-collect`/`book-authors` 的 `onPageChange()` 增加 `isSafeDoubanUrl()` 域名校验，防止 open redirect

### Chore

- codereview 通过：无 Critical 问题，5 个 Warning 已记录
- 安全审计通过：全部 textContent 提取，v-html 仅限星号转换，CSP 合规
- .gitignore 复核通过：127 行覆盖完整，无遗漏
- type-check + build 通过
- 22 个新增文件添加简洁英文注释
- `isBookUserProfile()` URL 检测 / `PageType` 联合类型 / `detectPageType()` 入口
- `pages/book-profile/` 模块 (types/data/config/App.vue)
- `styles/book-profile.css` Shadow DOM 样式 (StatBar override + Profile Nav + Author Grid + Timeline)

### Fixed

- **豆瓣图书详情页目录提取不完整**: `extractTOC()` 增加 `_full` / `.all` 三层回退策略，优先读取隐藏的完整目录 DOM 而非截断版本；同时过滤 `(更多)`/`(收起)` 等截断标记文本
- **Shadow DOM StatBar 样式缺失**: `book-profile.css` 补全 `umm-statbar-item`/`val`/`lbl`/`--clickable` 覆盖层

### Chore

- codereview 通过：`rel="noopener noreferrer"` 补全、冗余 DOM 查询移除
- 安全审计通过：纯 DOM 提取 + Vue 模板插值，无 XSS/注入风险
- type-check + build 通过
- 63 项单元测试全部通过
- `.gitignore` 复核通过

### Added

- **领域模型层**: 新建 `src/domain/` 目录，10 个领域实体 (Identity, StoreRecord, Platform, MediaType, Status, Rating) + 仓储接口 + 领域服务
- **领域模型层**: 新建 `src/domain/` 目录，10 个领域实体 (Identity, StoreRecord, Platform, MediaType, Status, Rating) + 仓储接口 + 领域服务
- **CSS 设计 Token 系统**: 新建 `design-tokens.css`，统一 HSL 色彩体系，浅色/深色双主题覆盖
- **PageMountFactory 模板化**: `definePageMount()` 工厂函数消除 19 个重复 mount 函数，`main.ts` 656→84 行
- **页面配置化**: 20 个 `pages/*/config.ts`，页面挂载配置与实现分离
- **Overlay 模块化**: `overlay.ts` 210 行拆分为 5 个聚焦模块 (create-overlay, mount-app, theme-sync, dismiss)
- **共享组件库**: UmmPaginator (分页器), UmmUserBar (用户栏), UmmStatBar (统计栏) — 覆盖 12 个页面
- **内容脚本句柄拆分**: `douban-sync.ts` 拆分为 3 模块 (sync-db, sync-neodb, sync-cross-platform)
- **详情页数据拆分**: `detail-data.ts` 拆分为 5 模块 (types, extractor, extra-extractor, record-loader)
- **CSS 响应式 Grid 变量**: `breakpoints.css` 13 级断点增加 `--umm-grid-cols` (2→14 列)

### Changed

- `.gitignore` 去重并补充 `.envrc`/`.direnv`/`.flox`/`.vite`/`.eslintcache` 等模式
- 依赖更新: TypeScript 6.0.3, `@types/dompurify` 3.2.0

### Fixed

- **豆瓣图书详情页 "添加到书单" 文本错误**: `doulist-replace.ts` 所有 12 处 "片单" 硬编码改为动态标签（片单/书单/歌单）
- **Dialog 无障碍**: 添加 `role="dialog"` / `aria-modal` / `aria-labelledby`
- **Dialog 标题样式**: `<h3>` 改为 `<div role="heading">` 防止豆瓣页面 h3 样式污染
- **`genre.css` 深色模式缺失**: 补全 `:host(.umm-theme--dark)` 块
- **11 个页面 CSS 自定义变量深色覆盖**: 补全 accent/card-bg/border 等暗色值
- **z-index 硬编码 token 化**: 10 处 → `var(--umm-z-*)`
- **`common.css`/`base.css` 去重**: 删除 `common.css` (375行)，消除每页冗余 CSS 注入
- **`design-tokens.css` 深色 shadow 覆盖**: 增加 4 个 `--umm-shadow-*` 白色阴影值
- **CSS 基础样式变量更新**: `base.css` 使用新 `--umm-color-*` 设计 Token
- **挂载失败处理**: `mount-app.ts` 挂载失败时移除加载动画+显示错误提示
- **主题监听器泄漏**: `startThemeSync` 返回清理函数，dismiss 时移除监听器
- **`doulist-replace.ts` 正则 Bug**: `/(\\d+)/` 双转义修复
- **`StoreRecord.ts` JSDoc**: 修正 `recordVersion` 描述（领域层不递增，仓库层递增）

### Removed

- `common.css` (被 `base.css` 取代)
- `components.css` (合并至 `base.css`)
- 19 个重复的 mount 函数 (被 `definePageMount` 取代)
- `overlay.ts` 单体文件 (拆分为 `overlay/` 5 模块)
- `douban-sync.ts` 单体 (拆分为 3 模块)
- `detail-data.ts` 单体 (拆分为 5 模块)
- `shared/theme-sync.ts` 独立文件 (合并入 `overlay/theme-sync.ts`)

### Chore

- code-review 通过：3 文件 +17/-2 行，CSS-only 变更
- 安全审计通过：CSS-only，无用户输入/数据流/执行风险
- 63 项单元测试全部通过
- `.gitignore` 复核通过：无需补充

### Added

- **豆瓣图书详情页深度适配**: `book.douban.com/subject/*` 全功能覆盖
  - 书名/副标题/原作名/作者/出版社/ISBN 等元信息完整提取
  - 评分条平铺结构兼容（`.starstop` + `.power` + `.rating_per` 兄弟节点）
  - 内容简介从 `#link-report .intro` 提取（支持多段合并）
  - 创作者/作者信息从 `#authors` 提取（过滤 `.fake` 占位元素）
  - **作者简介**卡片：提取"作者简介"章节 HTML，DOMPurify 消毒后渲染
  - **目录**卡片：从 `[id^="dir_"]` 提取按 `<br>` 分隔的目录项
  - **原文摘录**卡片：从 `.blockquote-list` 提取引用文本/来源/用户/赞数
  - **其他版本**卡片：从"这本书的其他版本"区域提取版本列表
  - `UmmInterestBar` 新增 `book` 类型标签（想读/在读/已读）
  - `detectStatusFromDom()` 支持图书状态文字（我读过/我在读/我想读）
  - 海报使用 2:3 竖版比例（`ASPECT_RATIO.POSTER`），按钮文字显示"添加到书单"
  - 推荐项 `.subject-rate` 评分提取兼容图书 `dl` 结构
  - 过滤空推荐项（跳过 `<dl class="clear">` 占位元素）

### Changed

- **detail-data.ts** — `extractDetailData()` 新增 `isBook`、`subtitle`、`authorBioHtml`、`tocItems`、`blockquoteItems`、`editionItems` 字段
- **App.vue** — 提取 `mediaType` computed 属性，消除 4 处重复类型分支
- 图书简介/作者/目录/原文摘录/其他版本卡片位于创作者区域下方

### Chore

- code-review 通过：4 文件 +122/-30 行，仅 DOM 读取 + DOMPurify 输出，零安全风险
- 安全审计通过：所有 HTML 输出经 DOMPurify 消毒，无 XSS 向量，无密钥泄露
- `.gitignore` 复核通过：`localref/` + `.localref/` 均已覆盖
  - 3 个 entrypoint matches 全面注册，`url-detector.ts` 新增 `book` mediaType
  - 主 overlay 挂载流程支持 book 类型：`cat=1001` URL 构造，`loadRecordMap('book')` 加载记录
  - 搜索结果卡片适配：POSTER 比例封面（同电影），隐藏 labels/chips/演职员行
  - 分页器完整支持（首页/上一页/下一页/末页/跳转输入）
  - 搜索标题显示"图书搜索"，不显示 all/movie/TV 筛选器

### Chore

- 测试产物清洁：删除 `test-results/` 目录
- 安全审计通过：仅 URL 匹配和条件渲染变更，零用户输入处理，Vue 模板自动转义
- `.gitignore` 复核：所有 AI 目录/产物模式已覆盖
- 简洁英文注释补充：`UmmSearchCard` 组件 JSDoc 更新

### Fixed

- **Options RatingTab/LinkedTab 豆瓣图书适配**: book 类型映射修复
  - `parseRatingInput()`: `book.douban.com` URL → `type: 'book'`（原被映射为 `'movie'`）
  - ID 输入时图书 URL 正确构造为 `book.douban.com/subject/{id}`
  - `autoDetectPlatform()`: `book.douban.com` 域名正确识别为 `'book'`
  - `Domain` 类型扩展支持 `'book'`，类型约束完整覆盖
- **豆瓣图书页面短评提取修复**: 嵌套 `.j.a_stars` DOM 结构干扰
  - 选择器 `.j.a_stars` → `div.j.a_stars`，排除嵌套的 `<span>` 评价格式区
  - 修复前：提取到 `"我的评价: 力荐"` 而非真实用户短评
- **短评更新丢失修复**: 空串无条件覆盖已有短评
  - `syncToLocalStorage()`: 当页面未提取到短评时，保留数据库中已有短评（`|| existingRecord?.comment` 守卫）

### Changed

- **Popup 布局优化**: 避免统计卡片 Y 轴溢出
  - 宽度 480px→600px，统计卡片 2 列→4 列（5 卡排成 2 行）
  - Options 按钮无需滚动直接可见

### Chore

- `.gitignore` 重构：去重 5 组重复条目（`.env`、`.env.local`、`.env.*.local`、`playwright-report/`、`test-results/`）
  - 新增 `.vercel/` `.netlify/` `.history/` 模式
- 63 项单元测试全部通过
- 安全审计通过：所有变更经正则输入验证 + `textContent` DOM 读取 + 无动态代码执行

## [4.11.0] - 2026-07-09

### Added

- **豆瓣图书首页深度适配**: `book.douban.com/` 页面全覆蓋
  - 新书速递：响应式 Grid 卡片区，复用 `UmmMediaRow`/`UmmMediaCard` 组件（`type="book"`）
  - 每月热门图书榜：排行列表 + 排行趋势指示器（↑↓N）
  - 读书活动：背景覆盖式活动卡片
  - 封面 `aspect-ratio: 2/3` 自适应 + hover 上浮动效
- **图书状态徽章全链路**: `UmmStatusBadge` 新增 `book` 类型（已读/想读/未读/在读）
  - 新书速递 Grid 卡片：悬浮于封面上角（`variant="small"`）
  - 排行榜列表：inline 嵌入标题前（`variant="inline"`）
  - 状态从 IndexedDB 异步加载
- **图书身份识别**: `Identity.fromUrl()` 支持 `book.douban.com/subject/{id}` → type `'book'`
  - `Identity.buildUrl()` 新增 `douban + book` 路径
- **图书详情页扫描**: `douban-scanner.ts` 图书状态文字适配（我读过/我想读/我在读）
- **图书首页导航入口**: UmmDynamicIsland 新增「图书」按钮（书本 SVG 图标）
- **全链路统计集成**: `useStats.ts` 新增 `book` 计数器
  - Popup Dashboard 新增 Book 统计卡片（Book 图标）
  - Options OverviewTab StatsGrid 新增 Book 条目 + platformStats 推断
- **图书类型埋点**: `host_permissions` + `matches` 三入口注册 `*://book.douban.com/*`
- **图书详情页路由**: `router.ts` 新增 `book.douban.com/subject/` 路由 → `handleDoubanDetailPage()`
- **图书详情页隐藏导航**: `hide-nav.ts` 支持 `bookNav`（`#db-nav-book`）

### Fixed

- **封面全屏溢出**: `css-composer.ts` 补充 `homepage.css` 到 book-homepage CSS preset，grid-track 约束 `aspect-ratio`

### Security

- 安全审计通过：所有 DOM 读取使用 `textContent`（非 `innerHTML`），URL 经 `new URL()` + 协议白名单过滤，Vue 模板 `{{ }}` 自动转义，无 `v-html`，外部链接含 `rel="noopener noreferrer"`

## [4.10.0] - 2026-07-09

### Added

- **豆瓣「用户片单」分类导航栏 UI**: `www.douban.com/people/{uid}/subject_doulists/{category}` 页面适配
  - 新增 `.xbar` 分类标签（豆列/片单/书单/地点）的提取与 UI 重建，胶囊式标签 + 当前 tab 高亮
  - 新增 `XbarCategory` 接口和 `xbarCategories` 数据字段
- **豆瓣「片单详情页」深度适配**: `www.douban.com/doulist/{id}/` 页面信息提取与 UI 重建
  - 水平三明治布局：固定封面列 + 信息列（垂直三明治：标题/创建者 → 统计/筛选/条目网格 → 分页器）
  - 条目卡片展示：海报、标题、星级评分（含评价人数）、导演/演员/类型/年份元数据
  - 记录状态集成：已看（含用户评分）和想看徽章，通过 IndexedDB recordMap 异步加载
  - 全部分类筛选 tab（全部/我没看过的/我看过的/可播放）
  - 数字排序分页器，正确识别当前页 `thispage` 位置
  - 共享 `umm-status` 组件样式（渐变胶囊徽章）
  - 浅色/深色主题自动适配（通过 `--dd-*` 本地变量 + `theme.css`）
- **NeoDB 自动同步 UI 实时刷新**: 自动同步成功后调用 `injectNeoDBPushButtons()` 刷新按钮组件
- **跨平台 Record 健康检查**: 每次已看页面加载时检查 IMDb/TMDB/NeoDB record 是否存在且状态正确
- **NeoDB URL 统一构建**: 处理 `show:`/`season:`/`episode:` 前缀
- **UmmStatusBadge 4 状态完整支持**: 新增 `doing`（在看/在听）状态类型
- **Color tokens (wish/doing)**: 全套颜色 Token（含 light/dark）
- **i18n 状态标签**: 4 个 locale 新增 wish/doing 相关标签
- **Personage 页面作品记录状态**: 加载 `loadRecordMap()` 填充记录状态与评分
- **豆瓣个人主页全面重建**: 新增 `#doulist`/`#friend`/`#review`/`#statuses` 区块提取
- WXT 内容脚本匹配：`*://www.douban.com/doulist/*` 加入 3 个入口点

### Fixed

- **豆瓣「片单列表」navLinks 域名错误**: `www.douban.com` 页面导航链接被错误重写为 `movie.douban.com`
- **豆瓣「片单列表」meta 提取不兼容书单/音乐**: 正则扩展为 `(?:看过|读过|听过)`，支持多介质格式
- **豆瓣「片单列表」activeTab 检测**: 新增 `?owned=followed` 查询参数检查
- **豆瓣同步/关联链路全面优化**: 修复 4 个同步链路问题
  - 非已看记录（想看/在看）同步到 IMDb/TMDB/NeoDB
  - 状态变更重新触发 NeoDB 推送
  - 跨平台对应记录缺失时自动创建
  - 新增 "在看"(doing) 状态支持（status=3）
  - `normalizeStatus` 修正 status=1 归为 done 的 bug
- **UmmStatusBadge 判断丢失**: 核心组件未处理 status=3(doing)
- **首页/详情页/演员页 Stale Render**: `UmmMediaCard` 动态 key 修复
- **详情页推荐区状态折叠**: `RecItem.isDone` → `recStatus`
- **搜索徽章 / 状态标签 二进制折叠**: status 映射扩展为完整 4 状态
- **User reviews list expand/collapse**: 超过 400 字显示展开/收起
- **User reviews list data extraction**: `.nlst h3 a` → `.nlst h3 > a` 选择器修复
- **IMDb clickable links on Douban detail page**: IMDb ID 包装为可点击链接
- **NeoDB "Open" button on Douban detail page**: 动态渲染打开按钮
- **豆瓣个人主页豆列/关注/广播提取**: 区块选择器和解析逻辑修复
- **Stat Bar 用户ID**: 从硬编码改为动态 `data.userId`

### Changed

- **依赖升级**: 升级多个依赖至最新兼容版本
  - `@types/chrome` 0.1.x → 0.2.x, `@types/node` 25.x → 26.x, `@types/archiver` 7.x → 8.x
  - `reka-ui` → 2.10.1, `vue` → 3.5.39, `vue-tsc` → 3.3.7, `vite` → 8.1.4
  - `wxt` → 0.20.27, `playwright` → 1.61.1, `tailwindcss` → 4.3.2, `tsx` → 4.23.0
  - `sharp` → 0.35.3, `adm-zip` → 0.5.18
- **url-detector.ts**: 新增 `isDoulistDetailPage()`, 扩展 `isDoulistsPage()` 正则
- **early.ts/main.ts/css-composer.ts/hide-nav.ts**: 新页面类型全链路注册
- **App.vue**: 移除未使用的 `activeFilter` ref（代码清理）
- **豆瓣注入架构**: 12 级自适应断点字体系统、分类徽章、悬浮缩放在封面动效等 UI 优化

### Security

- All external links use `target="_blank" rel="noopener noreferrer"`
- IMDb ID matching uses strict `/^tt\d+$/` regex — no XSS vector
- NeoDB URL is constructed from internal IndexedDB data, not user input

## [4.9.0] - 2026-07-07

### Architecture

- **豆瓣注入架构重构**: 三套并行注入系统（douban-early/douban-main/content.ts）统一通过 `shared/` 模块建立正式契约
  - 新建 6 个共享模块：`url-detector.ts`、`hide-nav.ts`、`extract-subject-id.ts`、`load-record-map.ts`、`theme-sync.ts`、`useCrossPlatformSync.ts`
  - `early.ts` 140→60 行（移出内联 URL 检测/CSS 组合/SPA 观察者）
  - `main.ts` 514→370 行（去除 8+ 处重复 mount 样板、导航隐藏逻辑、CSS 组合代码）
  - 删除 `useMusicHomepageObserver.ts` 和重复 CSS 声明，净减 ~490 行
  - 解决 12 类重复模式（R1-R12）和 1 个架构问题（A11 跨平台同步）

### Added

- **首页横向滚动→Grid 自适应**: 电影首页筛选/热门区域从横向滚动改为 CSS Grid 自适应布局
  - `.umm-grid-track` 容器：`auto-fill, minmax(150px, 1fr)` → 固定列数（6-9 列，跨 1280-3200px 断点）
  - `UmmScrollRow` 新增 `mode="grid"` prop 切换滚动/网格模式
  - `UmmMediaCard` 新增 `mode="grid"` 渲染路径
  - `homepage.css` 新增 grid 布局、行间距 `var(--umm-space-lg)`、hover 上浮动画
- **音乐详情推荐区域**: 修复音乐详情页推荐内容缺失（`#db-rec-section` 选择器）
  - `detail-data.ts` 推荐提取兼容 `#recommendations`（电影）和 `#db-rec-section`（音乐）
  - 封面使用 1:1 正方形比例（`:type="d.isMusic ? 'music' : 'movie'"`）
  - 图片 URL 尺寸升级：`s_ratio_poster`→`xl`、`/[slm]/`→`/xl/`、`/[slm]pic/`→`/xl/`

### Fixed

- **详情页推荐区域 rating 字体巨大**: `detail.css` 中 `.umm-rating-score { font-size: var(--umm-font-display) }` 为裸类选择器，泄漏至 Shadow DOM 内所有评分元素 → 限定作用域为 `.umm-rating-score-section .umm-rating-score`
- **首页 grid rating 大屏偏小**: 新增 `.umm-grid-track .umm-rec-item .umm-rating` 12 级自适应 `clamp(0.75rem, 0.55rem + 0.45vw, 1.125rem)`
- **音乐详情推荐封面始终 2:3**: `.umm-rec-cover` 硬编码 `aspect-ratio: var(--umm-aspect-poster)` → 移除以允许内部 `UmmImage` 动态控制
- **音乐条目主封面 URL 未升级至 xl**: `detail-data.ts:143` 仅处理 `s_ratio_poster`（电影），增加 `/subject/m/`→`/xl/` 替换
- **详情页添加到片单按钮浅色主题不可见**: W1.9 CSS 清理误删 `--umm-accent: #6366f1` → 恢复 `detail.css` 浅色变量
- **首页 grid 三明治样式错误**: `homepage.css` 补全 `.umm-rec-item/cover/title/rating` 卡片基类样式
- **首页 grid 大屏列数过多**: `auto-fill` 改为固定列数断点（6-9 列），宽屏防止过多列挤压
- **一周口碑榜元素样式**: `.umm-billboard-title` 增加 `max-width: 220px` + ellipsis 截断

### Changed

- **`.gitignore` 精简**: 去重 `playwright-report`×2 / `Thumbs.db`×2 / `.DS_Store`×2，合并同类条目

### Chore

- **版本升至 4.9.0**: 同步 `package.json` + `wxt.config.ts` manifest
- **测试产物清洁**: 删除 `test-results/` 目录，63 个单元测试全部通过
- **安全审计**: CSP/消息传递/Shadow DOM 隔离/凭据管理确认安全
- **英文注释补充**: `css-composer.ts` 模块 JSDoc + `?raw` 约束说明，`constants.ts` 导出简短注释

## [4.8.0] - 2026-07-07

### Added

- **音乐专辑多版本页面全屏覆盖层**: `music.douban.com/albums/{id}` — 版本列表 grid，1:1 方形专辑封面 + 介质 chip（CD/DVD/磁带/数字/黑胶 等）+ 评分 + IndexedDB 状态徽章
- **豆瓣音乐搜索结果优化**: 专辑封面宽度比从 2:3 改为 1:1 正方形比例；解析元数据中的介质信息（CD/DVD/磁带/数字/流媒体），在封面下方展示多色系 chip（亮/暗主题）
- **介质 chip 色系系统**: 11 种介质各配独立色值（亮色/暗色双主题），白字 ≥4.5:1 WCAG AA 可读性
- **i18n 音乐状态键值**: `common.listened`/`common.unlistened` 三语言（zh-CN/zh-TW/en）

### Fixed

- **音乐搜索结果状态徽章显示电影用语**: UmmSearchCard 缺失 `:type` prop → 加入 `:type="isMusic ? 'music' : 'movie'"`
- **专辑版本页状态徽章同问题**: albums/App.vue 固定 `type="music"`
- **Options RatingTab 音乐类型标签**: `getStatusLabel()` 当 `type='music'` 时返回 `common.listened`/`common.unlistened`
- **Options LinkedTab 音乐类型标签**: `getStatusText()` 之前忽略 `_type` 参数 → 使用 `type` 参数正确分支音乐/电影

### Changed

- **删除孤儿代码**: `useStatus.ts` composable（全库零引用）

### Chore

- **版本升至 4.8.0**: 同步 `package.json` + `wxt.config.ts` manifest

## [4.7.0] - 2026-07-07

### Added

- **豆瓣音乐首页全屏覆盖层**: `music.douban.com/` — 热门音乐人分类 pills + 新碟榜 grid（1:1 封面）+ 流行音乐人圆形头像
- **豆瓣音乐人概览页全屏覆盖层**: `music.douban.com/artists/` — 推荐艺人轮播、推荐活动、音乐视频、流派导航
- **豆瓣音乐流派页全屏覆盖层**: `music.douban.com/artists/genre_page/*/` — 流派艺人 grid
- **全局宽高比常量**: `ASPECT_RATIO.POSTER/SQUARE/WIDE`（TS 常量）+ `--umm-aspect-poster/square/wide`（CSS 变量），消除 33 处硬编码比例值
- **UmmInterestBar `type` 属性**: movie 上下文显"想看/在看/已看"，music 上下文显"想听/在听/已听"
- **音乐详情页优化**: 曲目列表（含序号）、表演者标题行、meta row chip 拆分表演者、正方形 1:1 专辑封面、简介/表演者标题适配
- **音乐详情页标记状态初始化**: 优先 IndexedDB record → DOM 检测（`#interest_sect_level`）→ fallback null，消除 API 返回空值时状态丢失

### Fixed

- **NeoDB 自动同步不持久化**: `App.vue` `onInterestSave()` 推送成功后将 `catalogUuid` 写入 `linkedIds.neodb` + 创建 `neodb_records` 本地记录 + 更新 IMDb/TMDB 记录的 NeoDB 反向链接
- **DataScheduler 缓存键隔离 Bug**: `DB_PUT`/`DB_DELETE`/`DB_SYNC_PAGE_RECORD` 写操作仅失效自身前缀的缓存键（`put:*/delete:*/sync:*`），`get:*` 缓存未被清除导致后续读取返回陈旧 null。三个写 handler 新增显式 GET 缓存失效
- **`DB_SYNC_PAGE_RECORD` 响应破损**: 返回体丢失 `result` 字段，`dbSyncPageRecord()` 始终返回 `{changed:false}`
- **NeoDB 推送失败 Toast 降级**: 从 `info` 恢复为 `error`，确保用户感知推送失败
- **豆瓣音乐详情页标记状态覆盖**: `fetchInterest()` API 返回空 `interest_status` 时不再覆盖已有的初始状态（来自 IndexedDB 或 DOM 检测）
- **音乐表演者标签提取**: `pl.textContent` 误包含嵌套 `<a>` 链接文本 → 改用 `pl.firstChild?.textContent` + 移动子节点至 wrapper 外再移除 `<span class="pl">`
- **音乐详情页空白标题**: `#content h1` 选择器在音乐页面不命中 → 添加 `#wrapper > h1` 回退
- **`UmmMediaCard` 滚动模式封面比例**: 缺少 `aspectRatio` prop，图片无约束拉伸
- **调试日志清理**: 移除 `useInterest.ts` 中遗留的 `console.log`

### Changed

- **豆瓣音乐首页入口匹配**: `douban-early.content` matches 从 `*://music.douban.com/subject/*` 扩展为 `*://music.douban.com/*`，覆盖首页/流派/艺人页
- **版本升至 4.7.0**: `package.json` + `wxt.config.ts` manifest

## [4.6.1] - 2026-07-06

### Changed

- **统一 z-index 层级体系**: 14 个文件中 15 个硬编码 z-index 值全部替换为 8 级语义化 CSS 变量（backdrop:10 / sticky:50 / floating:100 / tooltip:150 / overlay-host:200 / overlay:300 / dialog:400 / toast:500），消除 `9999`/`10000`/`999999`/`2147483647` 等随机值。Toast 从 `999999`（等于 overlay）提升至 `500`，确保始终在 dialog 之上。

### Fixed

- **照片页面总数显示为 0**: `photos-data.ts` — 单页照片列表无 `.paginator` 元素时 `extractPagination()` 返回 `totalCount=0`，增加回退逻辑使用实际 `photos.length` 作为总数

## [4.6.0] - 2026-07-05

### Added

- **设计规范文档体系**: 新增 `docs/DESIGN_GUIDE.md`（1205 行/11 节，含三层样式架构、token 引用、组件层级、命名规范、主题系统）、`docs/CONSISTENCY_CHECKLIST.md`（9 维度/28 条一致性规则）
- **暗色主题支持 — 全局注入 UI**: `tokens.ts` 新增 32 个 `_DARK` 颜色常量；`global.ts` 新增 `ALL_STYLES_DARK` 块通过 `[data-umm-theme="dark"]` 选择器注入暗色覆盖
- **主题同步监听**: `content.ts` + `douban.ts` 添加 `chrome.storage.onChanged` 监听 `umm:appearance`，跨上下文（popup/options/overlay）主题实时同步
- **CSS 架构**: `components.css` 共享 CSS 变量文件；`theme.css` 添加 `--umm-color-*` 统一 token 别名、`--umm-z-*` z-index 层级缩、`--umm-color-error` 变量（light + dark）
- **`useRecordCache` 共享化**: 从 `homepage/composables/` 提取至 `content/douban/shared/composables/`，消除 homepage/search 页面 DB 加载重复
- **预存 TS 错误修复**: `douban-neodb.ts` overlay 作用域修复、`neodb-push.ts` optional chaining 修复

### Fixed

- **早期注入浅色主题闪烁**: `overlay.css` 添加 `@media (prefers-color-scheme: light)` 匹配 OS 偏好；`overlay.ts` JS 注入 `<style>` 覆盖显式主题设置
- **meta-card a 标签蓝色突兀**: `.umm-meta-chip a` 改为 `color: inherit`，hover 使用 `opacity` 而非蓝色文字
- **`.umm-photo-badge` 黑字不可读**: `color: #fff`（图片叠加标签始终白色文字）
- **`.umm-comment-status--wish` 暗色主题不可见**: 添加 `:host(.umm-theme--dark)` 覆盖（`#f59e0b`）
- **`.umm-rating-better` / `.umm-better-chip` 暗色背景缺失**: 添加 `:host(.umm-theme--dark)` 覆盖
- **`#e74c3c` 硬编码无暗色变体**: 替换为 `var(--umm-color-error, #e74c3c)` CSS 变量

### Changed

- **全局注入样式暗色主题修正**: `UI_COMPONENT_STYLES` fallback 从深色默认值（`#1e1e1e`/`#333`）修正为浅色默认值（`#ffffff`/`#e5e7eb`）；新增 `ALL_STYLES_DARK` 响应 `[data-umm-theme="dark"]`
- **链接统一新标签打开**: 豆瓣重构页面中全部元素跳转默认新标签（`target="_blank" rel="noopener noreferrer"`），搜索页搜索导航除外
- **遮罩层 z-index 统一**: 所有 overlay 使用 `var(--umm-z-overlay, 999999)`，消除 `9999`/`999999` 不一致
- **NeoDB 按钮样式对齐**: `global.ts` 与 `interest.css`（canonical source）统一 padding/shadow/transition
- **`components.json` 配置修正**: CSS/Utils/Tailwind 路径对齐 `src/shared/styles/style.css`
- **版本升至 4.6.0**: `package.json` + `wxt.config.ts` manifest

[4.5.0] - 2026-07-01

### Added

- **全部演职员页面全屏覆盖层**: `/subject/{id}/celebrities` 支持影人分组网格，2/3 头像 + 代表作标签，12 级响应式断点
- **单个影人页面全屏覆盖层**: `www.douban.com/personage/{id}/` 含 profile header（2/3 头像 grid）、简介（meta OG 全文提取）、图片、获奖、作品三明治卡片（UmmMediaCard）、合作人物卡片网格、未上映作品列表
- **www.douban.com host_permission**: 新增 `*://www.douban.com/*`，扩展 content script 覆盖到豆瓣主站
- **`Identity.fromUrl()` 影人 ID 解析**: `www.douban.com/personage/{id}` 路径识别，type=movie, provider=douban
- **作品卡片复用 UmmMediaCard**: personage 页面 recentWorks/popularWorks 复用 UmmMediaCard grid 模式
- **作品提取重试兜底**: 5 次指数退避重试，解决豆瓣原生 JS 替换底部 sections DOM 的竞态问题

### Fixed

- **人物简介截断**: 从 `meta[property="og:description"]` 提取全文，替代原生 DOM 截断片段
- **工作区清洁**: `dist/`、`.wxt/` 构建产物清理
- **代表作链接新标签**: celebrities 页面代表作标签改为 `@click.prevent` + `window.open` new tab
- **影人卡片新标签**: celebrities 页面点击影人卡片改为 `@click.prevent` new tab
- **CSS 变量统一**: celebrities/personage 全量硬编码值替换为 `--umm-*` 带 fallback 变量
- **12 级断点体系**: 所有 grids 补齐 375px→5120px 完整 12 级断点

### Changed

- **合作人物卡片**: 从横向 flex 改为纵向卡片网格（2/3 封面 + 名称 + 合作数），hover 上浮阴影
- **Section heading 主题色**: 下划线统一使用 rosered accent (`--umm-personage-accent`)
- **"更多影视作品"按钮**: 从 `<a>` 内联样式改为统一 `.umm-personage-btn` 带 hover 效果

### Added

- **预告片/视频页面统一注入**: `/subject/{id}/trailer` 列表页网格 + `/trailer/{id}/` `/video/{id}/` 详情页内嵌视频播放器，原生 DOM 移除防止音频穿透
- **预告片详情页导航按钮**: 从 `.aside .links` 原生数据提取，"去本片全部视频"/"去影片页" 两个 `@click` 按钮新标签页打开
- **all_photos 页面导航按钮**: 从 `.aside .links` + `.mb30` 提取，显示剧照/海报/壁纸类型切换 + 影片页链接
- **全屏画廊 bottom-bar 动画**: Vue `<Transition>` 实现索引数字切换的淡入淡出动画，两端固定布局防重建

### Fixed

- **trailer selectors DOM 层级修复**: `h2 ~ ul.video-list` 改为 `.mod:has(h2#trailer) > ul.video-list`
- **trailer 路由优先级**: `isTrailerPage()` 移至 `isDetailPage()` 之前，防止双 overlay 冲突
- **详情页主演空 chip**: `metaToChips()` 在 `/` 分隔符后跳过闭合标签，展开 `display:none` 演员
- **照片页 all_photos `extractSidebarLinks` 函数缺失**: 修复 `ReferenceError`
- **早期注入白色闪烁**: 新增 `overlay.css` 通过 manifest `content_scripts.css` 注入，在浏览器渲染前设置 `<html>` 深色背景
- **预告片页面 subject ID 提取**: 改为从 DOM `<h1> <a href="/subject/{id}/">` 提取
- **Popup/Options 白闪及配色紊乱**: WXT CSP (`script-src 'self'`) 禁止 inline script——改用纯 CSS `html.dark { background; color-scheme }` 方案，零 JS 依赖
- **Popop/Options `color-scheme` 与扩展主题脱节**: CSS `html.dark { color-scheme: dark; }` + `@media` 兜底，消除系统颜色与扩展主题不一致
- **豆瓣 overlay Vue 主题 store 与宿主 `data-theme` 不同步**: `mountUmmOverlay()` 在 Vue 挂载前写入 `localStorage`，使主题 store 读取正确的扩展主题而非 OS 偏好
- **popup/options HTML 恢复 `@media (prefers-color-scheme: dark)`**: `color-scheme` 使用 OS 偏好 + 扩展主题兜底

### Changed

- **版本升至 4.4.0**: package.json + wxt.config.ts manifest
- **全局设计系统变量统一**: detail.css/photos.css :host 移除与 theme.css 重复的 font-family 和基础变量，统一继承；theme.css 新增 `--umm-link-hover` 变量
- **search.css 响应式化**: 标题/元数据字体、页面/空状态间距使用 `--umm-font-*` `--umm-space-*` 变量
- **detail.css 间距变量化**: `.umm-detail-left` gap 改用 `var(--umm-space-xl)`

### Added

- **共享 UmmMediaCard 组件**: defineComponent props 驱动双模式（grid + scroll），grid 模式 `@click="window.open"`，scroll 模式 `<a>` 包裹，详情页推荐区/首页媒体行统一使用
- **戏票/剧照/推荐 13 级响应式断点**: `detail.css` 网格列数从 3-4 级扩展为 320px-5120px 13 级自适应
- **meta 信息 chip 化**: 导演/演员/类型等元数据用 `/` 分割为独立 chip（`.umm-meta-chip`），保留原生 `<a>` 链接
- **better-than chip 化**: 评分对比区"好于 X%"从 `/` 拼接改为独立 chip（`.umm-better-chip`）
- **个人评分覆盖**: 已看推荐项 badge 显示 IndexedDB 个人评分，替代豆瓣大众评分
- **默认 footer**: `UmmPageLayout` 默认 footer 包含原生豆瓣链接 + GitHub 图标 + 扩展版本号，可通过 `#footer` slot 覆写
- **Doulist 主题系统**: 抽取 `createDialogTheme()` 替代 `c(l,d)` 内联 lambda，37 个语义化主题属性

### Fixed

- **演职员 @click 迁移**: 海报/排行榜/获奖提名/演职员/剧照/短评 9 处 `<a :href target="_blank">` → `@click="openLink()"`
- **Homepage 异步加载稳定性**: staggered re-parse（800/2500/6000ms）+ observer class 属性跟踪 + 轮询窗口 30s→60s + `start()` 立即首次解析
- **演职员 grid 列宽撑开**: 添加 `min-width: 0` 阻止长名撑开 CSS Grid `1fr` 列
- **Dark theme 颜色**: 新增 `--umm-text-primary/secondary/muted/link` 深色主题变量，提升评论、状态文字对比度
- **douban-neodb.ts 生产日志泄漏**: 15 处 `console.log` → `infoLog()`（production 默认静音）
- **CSRF 防护缺失**: `addToDoulist`/`removeFromDoulist` 补充 `X-Requested-With: XMLHttpRequest` 头
- **neodb-push.ts null safety**: `interestSect` 加 `?.` 可选链防止空值错误

### Changed

- **详情页字号缩减**: section heading `--umm-font-lg`→`--umm-font-md`，meta `--umm-font-md`→`--umm-font-sm`，正文 `--umm-font-md`→`--umm-font-base`
- **剧照/推荐 grid 最大列数**: 从 8/8 缩减至 4 列（base→480px→768px+ 三级递进）
- **海报列宽响应式**: 从固定 320px 扩展为 13 级（320px→5120px，320px→700px）
- **detail.css 移除 `:host` 独立变量**: 9 个 font 变量和 5 个 spacing 变量替换为 breakpoints.css 令牌，仅保留 `--umm-font-3xl`（标题）和 `--umm-font-display`
- **评分栏标签自适应**: `.umm-bar-label`/`.umm-bar-pct` 固定宽度改为 `flex-shrink: 0; min-width` 防止大字包裹

### Security

- **background.ts sender 校验**: `chrome.runtime.onMessage` 确认 `sender.id === chrome.runtime.id`（已有）
- **Doulist fetch**: 补充 CSRF 头 `X-Requested-With: XMLHttpRequest`
- **日志安全**: NeoDB handler 全部 `console.log` → `infoLog()`（DEVel 环境自动静音）

## [4.2.3] - 2026-06-29

### Added

- **标记 dialog 完整交互**: 支持"想看/在看/已看"三态选择、5星评分、标签(tags)推荐+自定义、短评输入(350字限制)，POST 豆瓣 API + IndexedDB 持久化
- **跨平台同步 (IMDb/TMDB/NeoDB)**: 第一次标记已看时自动扫描页面提取 IMDb/TMDB 链接，写入对应平台记录；NeoDB 自动推送（需配置）
- **我的短评展示**: 标记对话框保存的短评显示在 `#umm-interest-actions` 标记按钮下方
- **热门短评区域**: 从页面 `#comments-section` 解析热门短评并渲染到详情页 body
- **NeoDB 同步组件注入 Shadow DOM**: 页面加载+标记保存后注入到 overlay 内 `#umm-neodb-actions`，带按钮 loading 反馈和 toast 通知
- **演职员/剧照入口链接**: 复用原始页面的计数（全部 N / 预告片N / 图片N），点击跳转豆瓣原生页面

### Fixed

- **NeoDB 按钮操作失灵**: 使用事件委托 + `container.querySelectorAll` 替代 `document.getElementById` 穿透 Shadow DOM
- **NeoDB 容器样式丢失**: 移除内联 style，改用 CSS class（`.umm-neodb-push-buttons`）接入 Shadow DOM 设计令牌
- **NeoDB 首次注入时机**: 初始 `neoDBInjector` 在 Vue 挂载前运行 → 回退原生 DOM 被遮盖；改为 `onMounted` 中 `fetchInterest` 完成后主动触发
- **NeoDB 容器重复注入**: 清理旧按钮时优先 `shadowRoot?.getElementById`，兜底 `document.getElementById`
- **NeoDB watermark 层叠错误**: 补回 `.umm-neodb-btn { position: relative; z-index: 1 }`
- **添加到片单按钮缺 loading**: fetch 期间按钮显示"加载中…" + `[data-loading]` 属性
- **添加到片单 dialog 简化**: 移除"取消"/"保存"按钮，替换为"关闭"；二次确认携带片单名
- **"添加到片单"按钮浅色主题兼容**: `color: #fff` 替代 `--umm-text-primary`
- **年份显示不清晰**: `--umm-text-muted` → `--umm-text-secondary`，提升对比度
- **标记 dialog 保存无 toast**: 补全 DB 保存/跨平台同步/NeoDB 同步各阶段 toast 反馈

### Changed

- **UmmInterestBar 改用 Vue 渲染**: 从纯 `defineComponent("h")` 渲染，替代早期内联 HTML；dialog 及其交互状态通过 props 控制
- **useInterest composable**: 抽取豆瓣 interest API 封装（GET + POST），支持 MaybeRef subjectId，提供 loading/error 响应式状态
- **extractCrossPlatformLinks 接入**: 从页面 `#info` 提取 IMDb/TMDB 链接并双向同步记录

## [4.2.2] - 2026-06-28

### Added

- **豆瓣详情页"想看/已看"标记功能**: 在 Shadow DOM 详情页 overlay 中集成 `UmmInterestBar` 组件，支持下方面两项操作并通过豆瓣 API 同步状态:
  - "想看" / "看过" 开关按钮
  - 5-星评分选择器（选中"看过"后显示）
  - POST 至 `/j/subject/{id}/interest` 并持久化到 IndexedDB
  - CSRF token 从页面 `input[name="ck"]` 和 cookie 自动提取

### Fixed

- **详情页推荐评分丢失**: 修复 `.subject-rate` 选择器作用域错误（`linkEl` → `dl`），豆瓣 DOM 中评分元素不在 `<a>` 内部
- **添加到片单按钮在 Shadow DOM 中失灵**: 使用 `e.composedPath()` 替代 `e.target.closest()` 穿透 Shadow DOM 边界
- **片单 API 首调用返回空列表**: 添加 1 次重试（500ms 延迟），始终打开 dialog
- **添加到片单 `skind` 参数错误**: 修正为 `subject.cat`（cat_id 如 `1002`），原传入了 `kind`（`movie`）

### Added

- **创建新片单功能**: POST `/j/doulist/add`，footer 新增"＋ 新建片单"按钮，含名称输入、私密切换、自动刷新列表
- **加载动画反馈**: dialog 加载中 spinner、toggle 操作旋转动画、保存按钮 spinner+文字反馈

## [4.2.1] - 2026-06-28

### Added

- **统一模板注入框架 UmmPageLayout**: 创建 defineComponent 布局组件，header (UmmDynamicIsland) + content (slot) + footer (slot) 三明治结构，page-layout.css 共享布局样式
- **UmmRating 统一评分组件**: defineComponent 渲染分数+金色分段 (5+/7+/8+ 三级 gold low/mid/high)，适配亮暗主题
- **UmmMediaRow 首页媒体行组件**: 封装 UmmScrollRow + UmmMediaCard + record 查找，消除 3 处重复 App.vue 模板
- **useDoubanSection 通用工厂**: 替代 3 个 composable 的 ref/parse/watch 重复模式
- **UmmSearchCard 搜索结果卡片组件**: 多行标题 (2-line clamp)、cover hover 缩放、左边条视觉增强
- **UmmSearchFilter 搜索结果筛选器**: ALL/电影/剧集三档切换，基于豆瓣 labels 元数据判断类型，右侧结果计数显示
- **搜索结果卡片重构**: cover 100×140px、视觉层级 (title→rating→meta→cast 渐进淡化)、gap 8px 间距
- **Cover hover 动画统一优化**: 全线使用 cubic-bezier(0.22, 0.61, 0.36, 1) + will-change + backface-visibility，修复搜索页/详情页 transition 错放 :hover 导致鼠标离开瞬间回弹
- **12级断点自适应**: .umm-status--inline/--small font-size 从固定 px 改为 var(--umm-font-xs)
- **统一滚动条美化**: :host::-webkit-scrollbar 6px 圆角细条，Chrome+Firefox 双浏览器覆盖

### Changed

- **首页组件化**: App.vue 从 4 个独立 UmmScrollRow→3 行 UmmMediaRow，删除 3 个旧 composable
- **搜索结果组件化**: App.vue 删除内联模板，改用 UmmSearchCard + UmmSearchFilter
- **详情页图片 hover**: 修复海报/影人/剧照/推荐图片 CSS 选择器（旧 .umm-*-img→实际 .umm-image-img）
- **首页评分**: 移除 UmmMediaCard 的 starNum 计算 + ★ 渲染，统一使用 UmmRating
- **首页 Rank 增强**: billboard 金银铜牌勋章圈 + 渐变 + 辉光 + 左边色条

### Fixed

- **Cover hover 动画瞬间回弹**: transition 属性从 :hover 块移至基态，确保进出双向平滑
- **搜索结果筛选无效**: isTvItem 从抽象启发式改为直接检查豆瓣 labels 元数据 (.text === '剧集')

### Removed

- **useDoubanScreeningItems / useDoubanBillboard / useDoubanHotSection**: 被 useDoubanSection 工厂替代
- **UmmMediaCard 冗余 UmmImageWrapper 内联封装**: 改用共享组件导入

### Added

- **共享 UI 组件系统**：创建 4 个可复用组件，消除 Options 页面重复渲染模式
  - `OptionPicker`：提取 AppearanceTab 主题/语言 3 列按钮网格
  - `PlatformSearchForm`：提取 RatingTab/LinkedTab 重复搜索表单（4字段 Select + Input）
  - `SettingRow`：提取设置项 label+control 水平布局
  - `SkeletonLoader`：统一 App.vue/SyncTab 加载骨架屏

### Fixed

- **Options 页面 Switch 开关不响应**：reka-ui v2 SwitchRoot 改用 `modelValue/update:modelValue`，SettingsTab 绑定改为 `v-model`
- **Options 页面内容无法渲染**：移除 `<Transition mode="out-in">` 包裹 `<Suspense>`（Vue 3 不兼容）
- **CardContent 缺少 padding-top**：`px-6 pb-6` → `p-[var(--umm-card-padding)]`，四边统一流体间距
- **CardHeader 固定间距**：`p-6 pb-4` → `p-[var(--umm-card-padding)] pb-4`
- **豆瓣注入元素主题实时同步**：`applyOverlayTheme` 同时更新 `data-theme` 和 `umm-theme--*` CSS 类
- **Options 统计图颜色硬编码**：`barColor`/`platformColor` 从 JS `isDark` 检测改为 CSS 变量驱动
- **WebDAV 跨标签同步**：`chrome.storage.onChanged` 改用 `changes.newValue` 直接读取
- **Export 数据字段不完整**：`handleExportData` 导出全部 12 个 AppSettings 字段

### Changed

- **网格间距优化**：StatsGrid/Weekly 统计卡片 grid gap 从 `12px` 扩大为流体 `var(--umm-section-gap)`（16-56px自适应）
- **`:root` 补充 surface 颜色**：`--umm-color-surface-*` 亮色值补全（之前只在 `.dark` 有定义）
- **Options 各项 inline style**：统一为 Tailwind class（`umm:mb-3`, `umm:gap-2` 等）
- **`.gitignore`**：新增 `coverage/`、`*.crswap` 等模式

### Security

- **热力阴影硬编码 rgba**：`box-shadow` 改用 `hsl(var(--foreground) / 0.2)` 适应双主题
- **bar chart 样式**：CSS 变量 `--umm-bar-base-s/l`、`--umm-bar-platform-l` 在 `:root`/`.dark` 双定义

### 豆瓣注入体系统一：6个独立 WXT entrypoint 合并为2个薄层入口点 (`douban-early` / `douban-main`)，全部逻辑迁移到 `src/content/douban/`

- `early.ts`：3个 early overlay 合并为 URL 路由的工厂函数
- `main.ts`：3个 idle 入口合并为 URL 路由工厂，动态导入 page 模块
- `UmmImageWrapper` / `UmmStatusBadgeWrapper` 提取到 `components/`，消除搜索/详情页重复 defineComponent
- **模板统一系统**：创建函数式模板构造架构，消除3个豆瓣入口点的重复代码
  - 共享 `UmmImage` 组件 (defineComponent + shimmer 覆盖式 loading，修复 `display:none` 导致 lazy 加载死锁)
  - 共享 `UmmStatusBadge` 组件 (纯渲染函数，无 computed 开销，三态 done/none/wish + 3种变体)
  - 共享 `mountUmmOverlay` 工厂函数 (beforeMount→createApp→afterMount 生命周期编排)
  - 共享 `composeStyles` CSS 组合工具
  - 共享 `douban-theme.css` (:host变量源) + `douban-common.css` (shimmer/status badge 样式)
  - 共享 `useStatus` composable (MaybeRefOrGetter 适配)
- **灵动岛统一**：`UmmDynamicIsland` 提取为跨三页共享组件，新增 `newTab`/`type`/`initialQuery` props
  - 搜索页：`newTab=false` 同标签导航；详情/首页：`newTab=true` 新标签
- **数据链路 v4：DataScheduler 调度中心** — 请求优先级队列 + 令牌桶限流 + 指数退避重试
  - `src/features/data-scheduler/`: PriorityQueue (HIGH/MEDIUM/LOW 三级)、RateLimiter (token bucket + timestamp refill)、RetryPolicy (exponential backoff + jitter)、SchedulerMonitor (P50/P95/P99 + 错误率 + 缓存命中率)
  - DataScheduler 编排器：缓存检查 → 限流 → 排队 → [重试循环] → 监控事件
  - 集成到 background.ts：所有 DB 消息通过 scheduler.schedule() 执行
- **多级缓存系统 CacheManager** — L1 (LruCache LRU 内存) + L2 (TtlCacheStore IndexedDB 持久层)
  - `src/features/cache/`: LruCache (可配 maxSize/TTL、deleteByPrefix)、TtlCacheStore (DbAdapter 接口)
  - 替换 MediaDatabase.readCache (Map → LruCache 500条 LRU 淘汰)
  - 替换 DataScheduler 内部缓存 (Map → CacheManager DI 注入)
- **查询优化层** — `query-utils.ts`: queryPage (limit/offset cursor pagination)、batchGet (单事务批量读取)
- **乐观锁 OptimisticLock** — 版本式写冲突检测，StoreRecord 新增 recordVersion 字段，put() 自动版本递增，optimisticPut() 条件写入
- **性能优化工具** — MemoryManager (Observer/Listener/Timer 生命周期管理)、Memoizer (计算结果记忆化缓存)
- **批量 ADULT_AV_CHECK_BATCH** — 一次性批量查询番号，避免并发消息超时
- **ADULT_AV_CHECK 跨源扫描** — 超出已知 sources 时游标扫描全 store 匹配任意 source
- **导入错误诊断增强** — BOM 剥离、JSON 前80字符预览、响应结果校验

### Fixed

- **vue-i18n SyntaxError: 9** — 双花括号 `{{level}}`/`{{count}}` 被 vue-i18n 解析为嵌套占位符触发 `NOT_ALLOW_NEST_PLACEHOLDER` (错误码 9)，改为单花括号
- **Toast 背景色丢失** — `@theme` 中 `--umm-color-state-*` 改为 `--color-state-*`，Tailwind 正确生成 `umm:bg-state-*`
- **图片加载死锁**：UmmImage 从 FunctionalComponent 改为 defineComponent，`loading="lazy"` + `display:none` 导致浏览器不触发加载
- **UmmStatusBadge**：移除 FunctionalComponent 内的 `computed` 误用
- **Dark 主题变量**：`--umm-text-muted`/`--umm-text-secondary` 暗色值交换
- **Promise 拒绝**：`mountUmmOverlay.finalize()` 添加 `.catch()`
- **CSS 组合**：`composeStyles` 每 chunk 尾部添加换行，防止注释粘连
- **搜索页重复搜索栏**：移除 `enhanceSearchPageSearch()` 调用，消除与 Vue App 重复注入
- **详情页灵动岛边距**：`.umm-detail-root` padding-top 0 → 16px
- **Wrapper 组件 props 类型**：从 loose array props 改为带类型声明的 props 对象
- **safeSendMessage null 处理** — AdultAvStore.has() 添加 try/catch

### Changed

- 共享组件和 CSS 集中到 `src/entrypoints/content/shared/`，3个入口点统一引用
- **CSS 变量集中化**：`--umm-island-*` 系列变量从 homepage.css/detail.css 迁移到 theme.css
- **CSS 去重**：删除 detail.css 中 `.umm-pill-wrap`/`.umm-search-bar` 等残留样式
- **构建优化**：`douban-main.js` 215→209 kB；`content.js` 168→162 kB
- `database/models.ts` — put() 自动 recordVersion、新增 optimisticPut()/queryPage()/batchGet()
- `data-scheduler/data-scheduler.ts` — CacheManager 构造函数注入
- `background.ts` — 注入 CacheManager/DataScheduler、新增 ADULT_AV_CHECK_BATCH 路由
- `locales/*.ts` — 统一单花括号占位符格式

### Removed

- 6个旧 Douban 入口点目录 (`douban-homepage-overlay.content/`, `douban-search-overlay.content/`, `douban-detail-early.content/`, `douban-homepage.content/`, `douban-search.content/`, `douban-detail.content/`)
- `entrypoints/content/shared/` 目录

### Security

- 全面审查 XSS/CSS 注入/数据流：DOMPurify 验证、搜索桥接安全性确认、Shadow DOM 隔离
- javdb.ts: textContent 替代 innerHTML，AdultAvStore 异常安全返回 false

### Fixed

- **热力图溢出**：修复活跃度热力图方块在 hover 放大时向上溢出被裁剪的问题
- **Tooltip 残留**：优化 tooltip 防抖配置，快速移动鼠标时不再出现残留轨迹
- **Tooltip 暂停**：移除关闭动画，消除 tooltip 关闭时的视觉暂停

### Changed

- Title card layout: horizontal title + original name + year row, responsive stack on small screens
- Rating card redesign: larger score (42px), focal score section, better bar design, `border-top` separator
- Status chip moved from actions area to top of title block
- Poster URL: `s_ratio_poster` → `xl` for high-resolution images
- Celebrity card: circular avatars → 2:3 portrait rectangles
- Search navigation uses `location.href` (same-tab) instead of `window.open` (new tab)

### Added

- Full-page overlay injection on Douban search page (`search.douban.com/movie|music/subject_search`)
  - New `src/entrypoints/douban-search-overlay.content/` content script (`document_start`)
  - New `src/entrypoints/douban-search.content/` Vue app with search results grid
  - Data extraction via 4-layer fallback: `window.__DATA__` → script tag regex → injected bridge → DOM parsing
  - Search bar with real-time input normalization and debounce
  - Watch-status badges integrated from IndexedDB
  - Dynamic pagination with page window and jump-to-page input
  - Music/movie search type auto-detection
  - Same-tab navigation for search, new-tab for result links
  - Themed scrollbar and fade-in transition
- Full-page overlay injection on Douban homepage (`movie.douban.com`) with `document_start` CSS blocking
  - New `src/entrypoints/douban-homepage-overlay.content/` content script
  - Early CSS injection prevents flash of original content
  - Shadow root container houses the entire Vue-enhanced homepage UI
  - Themed scrollbar (5px, `--umm-border` color, light/dark adaptive)
  - `user-select: none` on overlay (except search input)
  - Dynamic theme sync via `chrome.storage.onChanged` (`umm:appearance` key)
- Moved Dynamic Island styles from component `<style scoped>` to shadow DOM stylesheet (`style.css`)
  - Fixes Vue scoped styles not applying inside Shadow DOM
- Glassmorphic pill-shaped search bar on Douban detail and search pages, replacing native form
  - New `src/utils/search-normalizer.ts` shared normalizer (extracted from UmmDynamicIsland)
  - New `src/entrypoints/content/enhancers/douban-search-bar.ts` enhancer
  - Detail page integration via `handleDoubanDetailPage` in `douban.ts`
  - Search page integration via `startSearchEnhancer` in `douban-search.ts`
  - URL `search_text` prefilling on search result pages
  - Smart query normalization: PT release names → clean search terms (dots, brackets, season/episode → `Season 1`, year truncation)
  - 500ms debounce on blur for input normalization (no cursor jump during typing)
  - CSS isolation via inline styles + injected stylesheet with `!important` overrides
  - Responsive breakpoints: mobile (40px), tablet (42px), desktop
  - Dark mode support via `prefers-color-scheme`

### Security

- XSS prevention: DOMPurify integrated for all `v-html` usage
- Tabnabbing prevention: `rel="noopener noreferrer"` added to all `target="_blank"` links
- Dead code cleanup: Removed unused `vue-sonner` and `gsap` dependencies

## [4.1.0] - 2026-06-25

### Added

- Unified design system with Tailwind CSS v4 `prefix(umm)` configuration (v4 variant-style prefix)
- Design tokens consolidated in `src/style.css` `@theme` block (merged from `design-tokens.css` and `typography.css`)
- 13-level responsive breakpoint system (320px to 3200px) with 3K (2880px) support
- Fluid typography using `clamp()` for all text sizes
- `src/shared/` module for unified exports (utils, composables, stores, types)
- `scripts/add-umm-prefix.js` automation for adding `umm:` prefix to Tailwind classes

### Changed

- All shadcn/vue components now use `umm:` prefixed Tailwind classes (126 files updated)
- Options page and popup components updated with `umm:` prefix
- Custom components (HeatmapCalendar, PlatformDistribution, ToastContainer, StatCard, ConfirmDialog) updated with `umm:` prefix
- Variant files (index.ts) for Button, Badge, Alert, Toggle, Sheet, NavigationMenu, Avatar updated with `umm:` prefix
- `handleDoubanDetailPage` simplified from 1994→30 lines — overlay handles UI, handler does background sync only

### Fixed

- Tailwind CSS v4 prefix format: changed from `umm-` (v3 style) to `umm:` (v4 variant style)
- `data-[state=on]:` prefixed classes now correctly skip shadcn token classes
- Nested parentheses in `cn()` calls (e.g., `[&:has([role=checkbox])]`) now handled correctly
- Multi-line `:class="cn(...)"` bindings now processed correctly
- `size-*` Tailwind utility classes now receive `umm:` prefix
- `border-b` (without number suffix) now correctly identified as Tailwind utility

### Removed

- `src/styles/design-tokens.css` (merged into `src/style.css`)
- `src/styles/typography.css` (merged into `src/style.css`)
- `src/utils/theme.ts` (consolidated into `src/shared/`)
- Debug toggle (`Shift+\``) for showing/hiding overlay to inspect original page
- Status chip moved from actions area to top of title block
- Poster URL: `s_ratio_poster` → `xl` for high-resolution images
- Celebrity card: circular avatars → 2:3 portrait rectangles

- Full-page overlay injection on Douban search page (`search.douban.com/movie|music/subject_search`)
  - New `src/entrypoints/douban-search-overlay.content/` content script (`document_start`)
  - New `src/entrypoints/douban-search.content/` Vue app with search results grid
  - Data extraction via 4-layer fallback: `window.__DATA__` → script tag regex → injected bridge → DOM parsing
  - Search bar with real-time input normalization and debounce
  - Watch-status badges integrated from IndexedDB
  - Dynamic pagination with page window and jump-to-page input
  - Music/movie search type auto-detection
  - Same-tab navigation for search, new-tab for result links
  - Themed scrollbar and fade-in transition
- Full-page overlay injection on Douban homepage (`movie.douban.com`) with `document_start` CSS blocking
  - New `src/entrypoints/douban-homepage-overlay.content/` content script
  - Early CSS injection prevents flash of original content
  - Shadow root container houses the entire Vue-enhanced homepage UI
  - Themed scrollbar (5px, `--umm-border` color, light/dark adaptive)
  - `user-select: none` on overlay (except search input)
  - Dynamic theme sync via `chrome.storage.onChanged` (`umm:appearance` key)
- Moved Dynamic Island styles from component `<style scoped>` to shadow DOM stylesheet (`style.css`)
  - Fixes Vue scoped styles not applying inside Shadow DOM
- Glassmorphic pill-shaped search bar on Douban detail and search pages, replacing native form
  - New `src/utils/search-normalizer.ts` shared normalizer (extracted from UmmDynamicIsland)
  - New `src/entrypoints/content/enhancers/douban-search-bar.ts` enhancer
  - Detail page integration via `handleDoubanDetailPage` in `douban.ts`
  - Search page integration via `startSearchEnhancer` in `douban-search.ts`
  - URL `search_text` prefilling on search result pages
  - Smart query normalization: PT release names → clean search terms (dots, brackets, season/episode → `Season 1`, year truncation)
  - 500ms debounce on blur for input normalization (no cursor jump during typing)
  - CSS isolation via inline styles + injected stylesheet with `!important` overrides
  - Responsive breakpoints: mobile (40px), tablet (42px), desktop
  - Dark mode support via `prefers-color-scheme`

### Changed

- Search navigation uses `location.href` (same-tab) instead of `window.open` (new tab)

## [4.0.0] - 2026-06-24

### Changed

- **Background service worker refactored**: Split 1,439-line monolithic `background.ts` into modular handler architecture
  - `background/handlers/webdav.ts` — WebDAV sync handlers (test, upload, download, merge)
  - `background/handlers/neodb.ts` — NeoDB push rating handler
  - `background/handlers/data.ts` — Settings, export, import, statistics handlers
  - `background/handlers/toast.ts` — Toast notification handler with inline fallback
  - `background/handlers/adult-av.ts` — Adult AV ID operations + legacy sehuatang handlers
  - Main `background.ts` reduced to message routing entry point (457 lines)
- **Content script refactored**: Extracted NeoDB push logic from `content.ts` (707→272 lines)
  - New `content/neodb-push.ts` — NeoDB push button injection and push logic (312 lines)
  - New `content/shared/overlay.ts` — Shared shadow DOM overlay creation (127 lines)
- **Early scripts consolidated**: 3 near-identical douban early scripts now use shared `createOverlay()`
  - `douban-detail-early.content/index.ts` — 109→25 lines
  - `douban-homepage-overlay.content/index.ts` — 74→21 lines
  - `douban-search-overlay.content/index.ts` — 74→21 lines
- **Design tokens extracted**: New `content/styles/tokens.ts` with shared color constants
  - `global.ts` updated to import tokens instead of hardcoded values
  - UI component styles (`umm-panel`, `umm-overlay`, `umm-btn`) added to `global.ts`
- **UI panels refactored**: `manual-add-panel.ts` and `check-viewed-panel.ts` use CSS classes instead of inline styles
- Added 3K resolution breakpoint (`--bp-3k: 2880px`) to `design-tokens.css`

### Security

- Security audit passed: XSS prevention via `escapeHtml()` in toast handler, store name validation in DB operations, settings whitelist in import
- Known low-risk items deferred to 4.2.0: toast payload input validation, webdav credential leakage in error messages, import data structural validation

## [3.6.1] - 2026-06-20

### Fixed

- Fixed PT dimmer not activating on some sites after SPA navigation
- Removed redundant regex scan loop in list page handler causing unnecessary DOM queries for 6 sites
- MTeam pollTimer over-fetching cached data on every poll cycle
- MTeam pollTimer cascade triggering after observer attachment
- Scroll/resize event bursts triggering excessive reprocessing during SPA navigation

### Added

- Background scan support for 6 NexusPHP sites: pt.btschool.club, discfan.net, hhanclub.net, hdfans.org, pt.soulvoice.club, hdtime.org

### Security

- Added URL validation for external resource fetches
- Sanitized console output to prevent URL and data exposure

### Changed

- Router URL detection restored with setInterval polling and hashchange listener
- Removed redundant JSDoc, Chinese comments, and section headers from core modules
- Bumped version to 3.6.1
- Added `Thumbs.db` to .gitignore

---

## [3.5.2] - 2026-06-19

### Added

- **PT Dimmer 模块化重构**: 单文件 `pt-dimmer.ts` 重构为 `enhancers/pt/` 多模块架构（12 个文件，~1700 行）
  - `config/` — 站点配置注册表（`SITE_CONFIGS`），支持 17+ NexusPHP 站点
  - `scanner/` — 后台扫描队列（信号量并发控制、随机延迟、缓存优先、60s 冷却）
  - `dimmer/` — 处理器编排（MTeamHandler + NexusPHPHandler），per-task 回调实时淡化
  - `types.ts` / `utils.ts` — 共享类型和工具函数
- **NexusPHP 列表页扫描**: 后台请求详情页提取豆瓣/IMDb 平台 ID，IndexedDB 缓存，双保险策略（后台扫描 + 详情页手动访问）
- **17+ PT 站点适配**: ptsbao.club, audiences.me, hdhome.org, hdarea.club, ourbits.club, pterclub.net, pthome.net, haidan.cc, pt.btschool.club, discfan.net, hhanclub.net, hddolby.com, hdfans.org, pt.soulvoice.club, hdtime.org, piggo.me
- **豆瓣 ID 格式兼容**: 支持 `douban.com/subject/`（无 `movie.` 前缀）和 `movie.douban.com/subject/` 两种格式

### Changed

- **PT Dimmer 架构**: 从单文件 `enhancers/pt-dimmer.ts`（874 行）重构为模块化 `enhancers/pt/`（12 文件，1686 行）
- **数据属性提取**: `extractIdsFromRowLinks` 同时扫描 `<a>` 链接和 `data-doubanid`/`data-imdbid` 属性
- **性能优化**: `enableBackgroundScan: false` 时跳过 IndexedDB 缓存查询；`getScanner()` 单例支持动态更新并发参数

### Fixed

- **内存泄漏**: `waitForElement` observer 使用类属性而非本地变量，`cleanup()` 可正确断开
- **单例配置**: `getScanner()` 后续调用的 `concurrency`/`delayRange` 参数不再被忽略
- **userdetails.php 误匹配**: `extractDetailUrlFromLink` 跳过 `userdetails.php` 链接
- **DOMParser base URL**: `extractIdsFromDoc` 改用 `getAttribute('href')` 避免 `about:blank` 前缀
- **空结果缓存**: 无平台 ID 的详情页也写入空缓存条目，避免重复扫描
- **详情页更新**: 用户手动访问详情页时提取并更新缓存，双重保险

## [3.5.1] - 2026-06-19

### Added

- **Dynamic Island 搜索栏**: 豆瓣首页顶部新增悬浮搜索栏，集成电影/音乐/个人主页快捷入口
  - 左侧导航：电影（🎬）、音乐（🎵）、个人主页（👤）图标按钮
  - 右侧搜索框：支持实时规范化输入（去除 PT 发布组后缀、年份后内容）
  - 搜索按钮 loading 动画：提交时旋转 spinner + 800ms 脉冲防抖
  - 所有链接通过 `window.open` 新标签页打开，不使用原生 `<a>` 元素
- **12 级响应式 CSS Token 系统**: 全新 `breakpoints.css` 定义流体排版、间距、卡片尺寸
  - 覆盖 320px（手机）→ 5120px（5K）完整分辨率范围
  - 3 个显式断点覆写：2560px（2K）、3840px（4K）、5120px（5K）
  - 所有 CSS 硬编码 `px` 值替换为 `var(--umm-*)` token
- **深浅主题联动**: 支持 `auto`/`light`/`dark` 三种模式
  - 从 `chrome.storage.local` 读取扩展主题设置
  - `auto` 模式跟随 `prefers-color-scheme` 媒体查询
  - 监听系统主题变化实时切换
  - CSS 变量系统：`--umm-bg`, `--umm-text-primary`, `--umm-island-bg` 等
- **封面悬浮效果**: 仅封面图片盒浮动，标题/评分/徽章保持静止
- **useBadge 抽取**: 共享徽章计算逻辑抽取为独立 composable，消除 UmmMediaCard 和 UmmBillboardCard 重复代码
- **href 协议验证**: `sanitizeHref()` 函数验证 URL 仅允许 http/https 协议，阻止 javascript:/data:/vbscript: 注入

### Changed

- **重构为独立 WXT 入口点**: `src/entrypoints/douban-homepage.content/` 替代旧 `enhancers/douban-homepage/` 模块
  - 使用 `createShadowRootUi` Shadow DOM 隔离，无需 `all: initial` + `!important` CSS hack
  - 从 `content/router.ts` 解耦，独立匹配 `https://movie.douban.com/`
- **dbGetAll 优化**: `useRecordCache` 仅加载 `{ status, rating }` 字段，减少内存占用
- **搜索查询规范化**: 去除点号、括号、特殊字符，合并多余空格，年份后内容截断
  - 支持双年份场景（使用第二个年份作为截止点）
  - 防死循环：`isNormalizing` 标志 + `setTimeout(0)` 重置
- **所有导航链接**: 从原生 `<a>` 元素改为 `<button>` + `@click` 事件处理，统一新标签页打开

### Fixed

- **matchMedia 监听器泄漏**: `applyTheme` 每次调用新增监听器但从未移除 → 模块级 `activeMqHandler` 追踪 + `removeMqListener()` 清理
- **重复 `:host` 声明**: `style.css` 中 `:host` 声明两次，移除底部重复块
- **冗余注释清理**: 移除 `index.ts` 和 `App.vue` 中 8 条仅重述代码的内联注释
- **console.error 泄露**: `useRecordCache.ts` 移除 error 对象，仅记录通用错误信息

### Removed

- **旧 enhancers 模块**: 删除 `src/entrypoints/content/enhancers/douban-homepage/` 目录（cache, card, index, row, sections, styles, utils 共 7 个文件）
- **router.ts 豆瓣首页路由**: 移除 `content/router.ts` 中豆瓣首页增强器路由规则（21 行）

## [3.4.0] - 2026-06-16

### i18n

- **vue-i18n 体系**: 集成 vue-i18n v11.4.5，支持中文简体/繁体/英文三语言
  - 异步 locale 检测：`chrome.storage` → `navigator.language` → `zh-CN` 兜底
  - 用户语言选择持久化至 `chrome.storage.local`，全局生效
  - Vue 应用（popup/options）使用 `createAppI18n()` 异步 bootstrap，挂载前完成 locale 检测
  - Content script 使用独立 i18n 模块，与 Vue 应用共享 `chrome.storage.local` 语言设置
- **Options 页面**: 全量迁移 — 概览、评分管理、关联查询、数据同步、外观、设置等所有标签页已替换为 `t()` 调用
- **Content script**: NeoDB 推送按钮、Toast 通知、状态标签等注入 DOM 元素使用 `t()` 调用统一本地化
- **共享组件**: HeatmapCalendar（活跃度热力图）、PlatformDistribution（平台分布）使用 `t()` 调用
- **语言切换**: 外观设置新增语言选项（简体中文/繁體中文/English），切换后即时生效

### Added

- **每日详情平台名称**: 标签宽度从 48px 扩展至 80px，防止英文平台名（Sehuatang/IMDb 等）被进度条遮挡
- **热力图悬浮提示**: 热力方块悬浮时显示日期和活动条数 Tooltip 提示
- **热力图颜色图例**: 右下角新增「少 ↔ 多」渐变色阶示例条

### Fixed

- **活跃度计算**: 使用平方根曲线（`sqrt(count/max)`）替代线性映射，避免峰值日压制日常微小活动，层次更分明
- **活跃度色彩**: 暗色模式起点亮度提升至 29%、亮色模式起点设为柔和 82%，每级均匀步进，深浅度更易辨识
- **平台统计缺失**: JavDB/色花堂等成人视频数据现纳入概览页「平台分布」和「每日详情」统计
- **类型标签显示**: 平台卡片内的媒体类型（电影/剧集/音乐/书籍/成人视频）由原始 code 改为本地化显示名称
- **跨标签数据一致**: 多标签页下语言切换/配置修改现自动同步至所有打开的选项和弹出页
  - 使用 `useLocaleSync` composable 通过 `useI18n().locale.value` 模式保持响应式链完整
  - Content script 新增 `startLocaleSync()` 监听语言变更
  - SettingsTab/WebDAVTab 使用 `chrome.storage.onChanged` 同步配置，`syncingFromStorage` 防止重复写入

### Changed

- **License**: 项目许可证从 MIT 切换为 Apache-2.0 ([LICENSE](LICENSE))

### Docs

- **README**: 修正项目名称展开为 UM Multimedia Manager（UM 即 UnforgetMemory），之前误写为 "Unified" / "Universal"
- **README**: 添加项目 Logo，优化布局与排版，统一双语文档风格
- **README**: 添加中英文 README 之间的语言切换导航链接，支持一键切换语言

## [3.3.0] - 2026-06-15

### Architecture

- **Pinia 状态管理层**: 新增 3 个 Pinia stores (`theme`, `app`, `confirm`)，替代模块级 reactive 单例，状态变更可追踪
- **依赖全量更新**: vue 3.5.38, vue-router 5.1.0, pinia 3.0.4, reka-ui 2.9.10 等 15 个包升级至最新稳定版
  - 移除废依赖 `@crxjs/vite-plugin`
- **@vueuse/core 集成**: `useThemeStore` 使用 `useStorage` / `useMediaQuery` 替代手写 localStorage/matchMedia

### Composables

- **useStats**: 提取 OverviewTab + DashboardPage 共用的统计分类计算逻辑
- **usePlatformMeta**: 平台名称标签/色相映射表，统一管理和复用
- **useRecordLoader**: 消息通信加载逻辑（已整合入 `useAppStore`）

### Components

- **StatCard**: 统计卡片通用组件，替代 DashboardPage + OverviewTab 中 8 处内联卡片
- **HeatmapCalendar**: 90 天活跃度热力图组件
- **PlatformDistribution**: 平台分布详情列表组件

### Refactoring

- **OverviewTab**: 601 → 380 行，使用 stores + composables + 组件替代内联代码
- **Popup App.vue**: 67 → 10 行，内联主题逻辑统一由 `useThemeStore` 管理
- **DashboardPage**: 内联数据加载迁移至 `useAppStore`，统计卡片使用 `StatCard`
- **ConfirmDialog**: 使用 `useConfirmStore` 替代 `useConfirmDialog.ts`
- **Content script 状态观察者**: `startRatingObserver` 独立至 `observers/rating.ts`
- **豆瓣详情页处理器拆分**: `handlers/douban.ts` 1243 → 189 行，拆分为 5 个聚焦文件：
  - `douban-scanner.ts` (页面扫描), `douban-sync.ts` (保存同步), `douban-neodb.ts` (NeoDB 推送), `douban-toast.ts` (通知), `douban.ts` (入口)
- **清除废弃代码**: 移除 `handleDoubanDetailPage`、`waitForElement`、`renderDoubanStatusChip` 等已替换的过期函数

### Security

- **XSS 防护**: 所有 `innerHTML` 写入使用 `escapeHtml()` + `textContent`，无注入风险
- **`.gitignore` 加固**: 新增 `*.tsbuildinfo` 模式，覆盖 TypeScript 增量构建产物

### Fixed

- **Pinia store 解包兼容**: `useStats` 改用 getter 函数模式，避免 Pinia 自动解包 ref 导致 `TypeError: not iterable`
- **Unicode 转义修复**: 替换 `.vue` 模板中所有 `\uXXXX` 转义序列为实际中文字符
- **Options 页侧边栏精简**: 移除重复的页脚和标签页标题，修复 `LinkedTab.vue` 缺失的 `Input`/`Label` 导入

### Removed

- 临时 jav_ids 导入入口
- 各处重复的 `showPageToast` 函数
- `<all_urls>` 过度权限

## [3.2.0] - 2026-06-14

### Added

- **jav_ids 体系支持**: 评分管理、关联查询全面支持成人视频 ID 体系
  - 新增"成人视频"平台选项，支持 JavDB、色花堂、本地来源
  - jav_id 格式自动识别（FC2-PPV-1234567, ABP-123 等），支持 -UC/-C/-U 后缀
  - 评分管理：查询、评分、保存支持 jav_ids 存储
  - 关联查询：查询 jav_ids 独立存储记录
  - 概览统计：支持 local 源标签显示为"本地"
- **Toast 通知系统**: 新增 `useToast` composable + `ToastContainer` 全局组件
  - 选项页内所有操作反馈（配置保存、WebDAV 同步、导入导出等）使用统一通知
  - 平滑淡入淡出动画，自动消失（3s）
- **统一确认对话框**: 新增 `ConfirmDialog` 全局组件
  - 选项页内所有危险操作（导入数据、云端覆盖等）显示风格统一的确认框
- **导出/导入支持 jav_ids**: 导出包含 jav_ids 存储，导入恢复 jav_ids 数据
- **WebDAV 同步支持 jav_ids**: 同步元数据包含 jav_ids 存储
- **host_permissions 扩展**: 添加坚果云等常见 WebDAV 服务器权限
- **数字等宽显示**: 添加 `.tabular-nums` 类，统计数据数字对齐优化

### Fixed

- **安全审计修复**:
  - 添加 sender ID 校验（content.ts, event-bus.ts）
  - 添加 DB store 名称白名单校验（DB_GET_WATCHED_IDS, DB_SYNC_PAGE_RECORD）
  - 添加 toast 类型白名单校验
  - 修复 linked platform 验证使用 return 而非 break 的问题
  - 移除 `<all_urls>` 权限，WebDAV 改用具体域名 + HTTPS
- **查询状态管理**:
  - 评分管理：添加 `hasQueryed` 标记，消除"未找到"闪烁
  - 关联查询：添加 `hasQueryed` 标记，消除"未找到"闪烁
  - 统一防抖逻辑 `debouncedQuery()`，防止查询重入
  - 平台/类型/来源切换时自动触发重新查询
- **UI 动画优化**:
  - 评分管理：查询状态使用 `<Transition>` 平滑过渡
  - 关联查询：查询状态使用 `<Transition>` 平滑过渡
  - 修复下拉菜单按钮 label 闪烁问题（添加全局动画 CSS 类）
- **CSS 动画合规**:
  - 添加 `@keyframes umm-enter/umm-exit` 动画定义
  - 添加 `animate-in/out`、`fade-in/out`、`zoom-in/out` 等工具类
  - 修复 `@keyframes` 命名冲突（添加 `umm-` 前缀）

### Changed

- **代码质量优化**:
  - 提取共享 `auto-detect.ts` 模块，统一自动检测逻辑
  - 使用 `useToast` 替代各处重复的 `showPageToast`
  - 移除 `Badge`、`Alert` 等未使用导入
  - `VALID_TOAST_TYPES` 提升到模块作用域
  - `ConfirmDialog` 图标类型标注
  - Reka-ui 触发器排除全局主题过渡
- **配置优化**:
  - `.gitignore` 补充 `.env.*` 变体、包管理器配置、构建产物等规则
  - WebDAV host_permissions 限制为 HTTPS 仅
- **导出功能**: jav_ids 空存储时不在导出中包含（节省空间）

### Removed

- 临时 jav_ids 导入入口
- 各处重复的 `showPageToast` 函数
- `<all_urls>` 过度权限

## [3.1.0] - 2026-06-12

### Fixed

- 选项页独立配置页面侧边栏精简：移除冗余 footer 和 tab 标题
- 关联查询 LinkedTab 缺少 Input/Label 组件导入

[3.4.0]: https://github.com/UnforgetMemory/um-multimedia-manager/compare/v3.3.0...v3.4.0
[3.3.0]: https://github.com/UnforgetMemory/um-multimedia-manager/compare/v3.2.0...v3.3.0
[3.2.0]: https://github.com/UnforgetMemory/um-multimedia-manager/compare/v3.1.0...v3.2.0
[3.1.0]: https://github.com/UnforgetMemory/um-multimedia-manager/compare/v3.0.0...v3.1.0
