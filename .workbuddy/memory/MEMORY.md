# OrderAPP 项目长期约定

## 数据隔离（用户 2026-11-24 明确要求）
- 系统支持**多对情侣**同时使用，所有功能以「一对绑定的情侣」为单位，**情侣对之间数据不互通**。这是硬性约束，不是可选优化。
- `couple_*` 表用排序复合主键 `(member_a, member_b)` 隔离；`meals` / `posts` / `orders` 没有情侣对字段，唯一归属依据是 `member_id`，必须限定到当前绑定两人。
- 任何新增统计 / 聚合 / 列表功能都要先按情侣对过滤，**禁止全表统计**。`member_id` 为空的早期记录无法判定归属，一律不计入（可选回填见迁移 0048，仅在只有一对绑定关系时执行）。
- realtime 的 `postgres_changes` 是按「表」广播的：`useRealtime` 必须传 `pair`，由 `lib/pairGuard.ts` 的 `belongsToPair` 校验行里的 `member_a/member_b`，否则别对情侣的 `p.new` 会被 `setWeddingRow` 等直接写进本地 state。
- `useRealtime` 在 wss 探测失败时会降级轮询：需要即时反馈的状态（如同在邀请驱动 B 的红心）必须显式传 `POLL.hot`(10s)，用默认 `POLL.warm`(30s) 或 `POLL.cool`(120s) 会让对方等太久。
- **已知架构边界**：所有 RLS policy 目前是 `anon using(true)`，anon key 随前端 bundle 明文下发，无服务端会话。当前隔离是「应用层查询条件」，不是数据库强制隔离；拿到 anon key 可直接绕过。要强制隔离需引入 Supabase Auth（RLS 按 auth.uid()）或服务端 BFF，属架构级改造。
- 管理员视角（`role === 'me'`）看全站数据属预期内；`Admin*` 页面、`unreadCounts()` 全表统计只在管理员视角调用。

## 工程惯例
- 每次功能改动：在 `src/lib/changelog.ts` 顶部加版本记录 → `typecheck` + `lint` + `test` + `build` 全绿 → 重建 `dist`。
- 新增互动模块：`modules.ts` 登记（含 `newIn`）→ CouplePage 加 `lazy` 声明 + 分组卡片 + 统一 Suspense 内分支；`moduleFlags` 未配置的模块默认开放。
- 新模块优先复用 `Modal`（Portal）/ `EmptyState`+`SkeletonList` / `useConfirm` / `useToast`，不另造弹窗与空态。
- 纯计算逻辑抽到 `lib/*.ts` 并配 Vitest 单测；测试用本地时间构造 ISO（`new Date(y, m-1, d, h).toISOString()`），避免 UTC+8 跨天漂移。
- `package-lock.json` 保持 v1 格式（npm 10 默认升 v3，要显式 `--lockfile-version=1`）。
- **弹窗必须走 `components/Modal`（Portal 到 body）**，且 `index.css` 的 `.overlay` 必须是 `position: fixed`——这条规则丢失时弹窗会退化成文档流块堆在 `<body>` 末尾（v2.1.1 修过一次，改样式时别删）。
- **`html/body/#root` 的横向裁剪只能用 `overflow-x: clip`**：`hidden` 会让 `#root` 变成滚动容器，里面的 `position: sticky`（顶栏/分段条/分类条）全部失效。
- 订单状态链：`pending → accepted → cooking → done`（`cancelled` 为旁路），流转规则集中在 `lib/orderFlow.ts`，新增状态必须同步 `ORDER_STATUS` 与 AdminOrders 筛选。
- 菜系分组（`lib/dishGroups.ts`）：菜单 category 是自由文本，新菜系优先登记到 EXPLICIT 映射，别只依赖关键词兜底。
- 日期输入：**页面内**用 `components/DateField`（`floating` 用于窄触发器或表单单行）；**弹窗内**改用 `components/WheelDateField`（年 / 月 / 日**三个**子滚轮，各自滚完整数值，不是逐位数字；标签与数字列包在同一 `.wheel-group` 里保证居中对齐；Portal + fixed 不撑高弹窗，点浮层外部确认）。`DateField` 的 fixed 浮层在弹窗里会与遮罩/z-index 打架且撑出滚动条。
- 滚轮日历的程序化 `scrollTop` 在首帧会被 `scroll-snap` 吸到第一项：必须在 50ms / 120ms 补两次校正，且滚动事件要防抖 180ms 后读最终位置，否则「今日居中」会随机变成 2016/1 月。
- 骨架屏统一用 `States.tsx` 的 `SkeletonList`，`variant` 按真实行结构选（`countdown` / `rank` / `grid` / `card` / `row`）；扫光 `.skeleton` 为 1.5s linear，真实列表加 `.skeleton-fade` 淡入。深色配方与减少动效的呼吸在 `index.css` 末尾，`prefers-reduced-motion` 全局规则会杀动画，必须用 `.skeleton::after` 的选择器 + `!important` 覆盖。
- **评分类数据禁止挂 `order_items`**：`updateOrder` 是「先删明细再重插」，挂上去任何一次编辑订单都会清空评分、行 id 还会变。逐菜评分单独存 `couple_dish_ratings`，唯一键 `(order_id, dish_name, rater_id)`，`order_item_id` 只作弱引用。
- **`isMissingTable(error)` 要兼顾纯对象错误**：PostgREST 返回 `{code:'PGRST205'}` 时不是 `Error` 实例，只读 `.message` 会被 `String()` 成 `[object Object]`。已在 db.ts 里同时认 code 与 message。
- 关系温度计零新增表（`lib/warmth.ts`）：权重 三餐25/留言20/一起玩15/心意15/投喂15/动态10，各带 7 天满分阈值；采集 14 天内存切「本周/上周」算趋势；任一数据源失败只让该项计 0。
- 共建目标 `couple_goals` 一个目标一行（不是单行 jsonb），习惯打卡存 `checkins` 日期数组；写操作用 `updated_at` 乐观锁，0 行即「对方刚改过」→ 重拉合并。
- 爱心树（`lib/loveTree.ts` + `components/LoveTree.tsx`）：阶段阈值 0/2/6/16/30/50/80/120；枝干数量只看累计浇水（只增不减），芽/心/花/果看繁茂度（断签掉，花果归零）。心/花/果的点位顺序必须是「所有枝尖 → 树冠 → 枝中/细枝」，否则数量少时会全堆在树冠中心。`LOVE_TREE_MAX` 要与组件候选点位数量同步。

- 位置相关（迁移 0050，v2.3.0）：`couple_login_locations` 每次登录一个点（`event_key` 唯一，`local_date` 用本地日期），`couple_location_visibility` 每对一行同时存双向可见开关与 `together_*` 会话状态；**管理员只写 `a_sees_b/b_sees_a`，会话只写 `together_*`**，必须按列更新。`TogetherStatus` 五态：pending 阶段绝不显示距离，只有 accepted 且双端 2 分钟位置有效才显示；过期要惰性清理。`together_locations` 无 pair 列，realtime 除传 pair 外还要按 `member_id` 白名单兜底。
  - **500 米去重**（v2.4.3）：`LOGIN_POINT_SAME_PLACE_METERS=500`。写入端先查当天同 owner 点，最近点 ≤500m 就不插新行、只刷该行时间与精度（坐标保留首次）；展示端 `mergeNearbyLoginPoints` 按 `local_date` 分组在组内合并，**跨天绝不能合并**（否则「至今全部」丢天维度）。
- **登录定位采集只认真实登录**：`store/session.tsx` 中管理员切到某个她视角时保留了管理员的 `code:''`，因此 `LoginLocationCapture` 必须用 `role==='her' && code!==''` 排除代看误采集。浏览器拒绝/超时/非 HTTPS 一律静默跳过；WGS-84 存库、GCJ-02 只在渲染时转换。
- **地图合规**：只允许腾讯/高德/百度/天地图，本项目选高德 JS API 2.0。Key 与安全密钥由用户自行填入 `src/lib/amap.ts`（当前已填好，是用户明确选择；不要写进记忆/文档正文）。`isAmapKeyConfigured()` 检测未配置就不注入 SDK。`mapStyle` 必须是 `amap://styles/dark|light`；折线/标记用 `new AMap.LngLat(lng,lat)`；2021-12-02 后的 Key 必须在 SDK 加载前设置 `window._AMapSecurityConfig.securityJsCode`。**新增部署域名必须同步加入高德 Key 白名单**，否则报 `INVALID_USER_SCODE`。
- 位置轨迹入口在 **CouplePage 互动模块**（`modules.ts` 的 `locationTrack`，`newIn: '2.3.4'`），不是底栏 tab；路由 `/location-track` 只留作直达兼容。`LocationTrackPage` 带 `embedded` / `partnerName` 两个 prop，嵌模块时不再套页面级 max-w/padding。入口除了管理员模块开关，还必须有 `useLocationSettings().canViewTrack`；CouplePage 用 `moduleEnabled` 包装 `isEnabled` 统一过滤网格、深链与失权回退。轨迹三档：今天 / 指定日期 / 至今全部；`listLoginLocations` 的 `localDate=null` 表示不限日期并分页（500/页，上限 3000），全部档标记只取每天首点+末点，折线画全部点。

- **设计令牌**（v2.4.0）：新 UI 只用 `index.css` 的 `--surface / --surface-muted / --line / --ink / --ink-sub / --radius-card / --radius-control / --space-card`，Tailwind 对应 `bg-surface / border-line / text-ink / rounded-card / rounded-control`；深色只覆盖变量，不再写死色值。
- **轻量玩法三件套**（v2.5.0，迁移 0054）：`couple_doodles` 存量化整数笔画（0..999，≤48 笔×200 点，不存图）；`couple_puzzles` 只存 `placed` 编号（点一下自动归位，不做拖拽），碎片顺序用 `seededOrder(photo_url)` 确定性洗牌、不落库；积分三表（`couple_points` 钱包一对一行 + `couple_point_logs` **每天一条 daily 汇总**、`(pair,kind,day)` 唯一 + `couple_point_orders` 兑换单，商品模板在前端不建表）。三者都用 `rev`/`updated_at` 乐观锁，**不要改成实时长连接或全表扫描**，这是刻意压资源的实现。
  - **轮次与同步**（v2.5.2）：画画**落笔即存**（`saveDoodleStrokes` 只写 strokes+rev，不换轮主；交棒只换轮主），「本轮已画笔数」用 `turnStrokesOf`（末尾连续同侧笔画）推出来，**不要回退成「交棒才落库」**——那会重演换设备画布空。轮次铃铛走 `bumpTurnNotice`：doodle/puzzle **不按在线分流**（异步玩法），同类型未读只 update 不插行。**加任何新通知类型必须三处同步：`FeedNoticeType` 联合 + FeedNotifyPanel 的 ICON + openNotice 深链分支**（v2.5.3 就是漏了 tank 的分支，点通知跳到了饭圈）；深链 `?module=<key>&focus=1` 受 `moduleEnabled` 门控，模块 key 必须与 modules.ts 一致。
- **数据层结构**：`src/lib/db/index.ts` 是统一入口（旧 `from '../lib/db'` 全部有效），实现在 `db/core.ts` + 按域文件（现为 `db/location.ts`）。新增域优先拆文件，不要继续把 core.ts 撑大。
- **服务端状态**：已接入 TanStack Query（`main.tsx` 的 QueryClientProvider），`lib/queries.ts` 管 queryKey 与 hooks；realtime 到达时统一用 `invalidateQueries` 刷新，不要回退到手写本地缓存。
- **数据库级隔离边界**（0052，v2.4.0）：登录必须 `signInAnonymously()` + `bind_app_identity`；管理员代看调 `set_app_impersonation`；旧会话无 Auth JWT 会在启动强制重登。**只对 8 张关键表做了 RLS**（couple_login_locations、couple_location_visibility、together_locations、meals、posts、orders、feed_notifications、friendships），其余 couple_* 仍是应用层隔离。上线前必须打开 Supabase Anonymous Sign-Ins 并执行 0051/0052，否则登录报身份绑定失败。
  - **0052 的坑（0055 已修，v2.5.1）**：策略原先是「`member_id = app_current_subject()`」，也就是**只放行自己那一行**——A 看不到 B 的三餐/动态/订单，A 给 B 写 `feed_notifications` 被 WITH CHECK 静默拒绝，导致「对方打卡了我看不到、也没提醒」，所有按情侣对统计的功能（爱心树/温度计/三餐报告/积分/年度回顾/常点榜）都只算一半。0055 改成 `app_is_admin() OR member_id is null OR app_in_pair(member_id::text)`，通知 `recipient = 'me' OR app_in_pair(recipient)`（读仍限自己收件箱）。**改这两类策略时务必按「情侣对」而不是「单个成员」**。
  - `meals / posts / orders` 直到 0055 才加入 `supabase_realtime` publication，之前订阅了也收不到推送（只能靠 30~60s 轮询）。新增业务表记得同步 `alter publication ... add table`。
  - **评论/回复提醒（v2.5.4）**：链路是 `addComment → notifyFeedComment`，公开评论通知动态主人、定向回复通知 `replyTo`。**`post_comments.reply_to` 存的是「定向可见的收件人成员 id」，不是评论 uuid**——别拿它去 post_comments 反查（会查不到导致提醒静默丢失）。全库扫通知写入方时注意 `type: x ? 'a' : 'b'` 三元表达式会漏过字面量 grep。
  - 管理员（role='me'）没有 `members` 记录，他的三餐/订单/动态 `member_id` 为空；客户端用 `lib/memberScope.ts` 的 `ADMIN_MEMBER='__admin__'` 哨兵 + `scopeMemberIds(q, ids)` 统一翻译（真实 id→`in`，null/哨兵→`is null`，混合→`or(...)`）。**不要在业务里手写 `in('member_id', [a,b])`**，那会把管理员那一半查丢。
- **`supabase.ts` 的 `auth.persistSession` 必须是 `true`**（v2.4.2 修过）：0052 后请求都靠 Auth JWT，会话不持久化就会「刷新退回登录页」。配套 `autoRefreshToken: true`；启动校验只在 `getSession()` 返回 error 之外的「确实无会话」时才登出。登录走 `ensureAuthSession()` 复用现有会话，别每次新建匿名用户。位置采集的 `event_key` 用 `session.loginAt`（刷新不变），不能用随机 id，否则刷新一次多一个假登录点。
- 定时任务服务端化：`supabase/functions/scheduled-tasks` + 每日 GitHub Actions 调用；客户端推送只作兜底，服务端按 `post_id` 去重。**secret：`SUPABASE_SERVICE_ROLE_KEY` 必须用 `sb_secret_` 开头的新版服务端密钥**（2026-12-07 实测：本网关对 legacy `eyJ` 直接 401 `UNAUTHORIZED_LEGACY_JWT`，之前的旧结论已过时）。工作流里 Supabase 地址**写死 `https://supa.maoge.me`**（与应用一致、随 bundle 公开），不要从 `VITE_SUPABASE_URL` secret 读——2026-12-07 的 500 失败就是该 secret 还指向旧直连域名导致函数查不到表。curl 用 `--fail-with-body` 失败时能看到函数 JSON 错误体。网关行为速查：坏密钥 401、legacy 401、函数不存在 404、函数内部 rest/rpc 抛错 500（带 `{ok:false,error}` 体）。
- **设置页只给管理员**（用户 2026-12-06 明确）：`/settings` 的菜单项与路由都用 `isAdmin` 双重门控，普通用户走顶栏「个人资料」「一键换肤」，不要再把重复功能塞回普通用户视图。同时**普通用户页面不得出现「你的位置会被记录/他人可见」这类提示**——登录页说明已删，轨迹页空态只描述「TA 没有登录」。
- 成员性别：`members.gender`（`female|male|other`，null 表示未设置），迁移 `0053_member_gender.sql` 同时重写 `login_verify` 多返回 `member_gender`；性别随会话走（`session.memberGender` + `setMyGender`），**只用于资料展示，不参与权限判断**。
- **不做 GitHub 自动备份**（用户 2026-12-06 明确）：`backup.yml` 与 `scripts/backup-supabase.mjs` 已删除，不需要 `SUPABASE_DB_URL`；备份依赖 Supabase 自带 Backups。别再加回定时备份工作流。

## 协作偏好（用户 2026-11-26 明确）
- **Logo 方案已由用户自行选定**，`icon-options/` 六个方案不再是待决项，以后不要再提、也不要主动询问。
- 用户只关注「他主动提供的信息」：不要自作主张扩散范围，不要重复确认已定事项，问题来一条解决一条。

## 待决事项
- （无）
