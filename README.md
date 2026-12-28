# 🍱 点菜小屋（OrderAPP）

给两个人（或「我 + 多个她」）用的小应用：

- **她**：点菜下单（菜单选菜 / 自定义菜名、选餐次、期望时间、备注）＋ 记录每天一日三餐（自动发饭圈）
- **我**：后台实时收到订单（红点 + 铃铛通知），接单、看三餐记录、管菜单、管成员、审核她申请的新菜
- **饭圈**：她记录三餐后自动发带图动态；支持点赞 / 评论；**她与她之间互相不可见**，我能看到所有人的动态
- **头像**：顶部点自己的头像就能从相册换图（自动压缩上传），饭圈动态里也会显示；我还能在「成员」页帮每个她设置

技术栈：**React 18 + Vite 5 + TypeScript + Tailwind 3 + Supabase（免费版）+ GitHub Pages**（静态托管，手机「添加到主屏幕」即可当 APP 用）。

线上地址：`https://jevenm.github.io/OrderAPP/`

---

## 一、用到了哪些工具

| 工具 | 用来干什么 | 费用 |
| --- | --- | --- |
| **Node.js 20** | 跑开发服务器和构建（**必须 18+，Vite 5 不支持 Node 16**） | 免费 |
| **npm**（建议切 npmmirror 源） | 装依赖 | 免费 |
| **VS Code / CodeBuddy** | 写代码 | 免费 |
| **Git + GitHub** | 版本管理 | 免费 |
| **GitHub Actions** | 推送代码后自动构建 | 免费额度足够 |
| **GitHub Pages** | 静态托管，对外访问地址 | 免费 |
| **Supabase** | Postgres 数据库 + Realtime 实时订阅 + Storage 照片 + Edge Functions | 免费额度足够两人用 |
| **微信开发者工具** | ❌ 不用。已评估过小程序方案，**决定维持现有 PWA 方案** | — |

> 关于小程序：曾调研过做成微信小程序，可行且能 0 元，但要走**个人主体注册 + ICP 备案 + 提审**，且通知会从 Web Push 退化成「一次性订阅消息」、Supabase 需改用 `wx.request` 重写。**结论：不划算，维持现状。**

### 源码技术栈

| 依赖 | 版本 | 用途 |
| --- | --- | --- |
| React / React DOM | 18.3 | UI |
| react-router-dom | 6.26 | 路由（**HashRouter**，避免 GitHub Pages 子路径 404） |
| @supabase/supabase-js | 2.45 | 数据库读写 + 实时订阅 |
| Vite | 5.4 | 开发服务器 / 打包 |
| TypeScript | 5.5 | 类型检查 |
| Tailwind CSS | 3.4 | 样式 |

---

## 二、本地启动

### 1）环境准备

```bash
node -v    # 必须 ≥ 18，推荐 20。若显示 v16.x，需先升级 Node
```

本机已装的 Node 20 路径（如未在 PATH 中，可临时指定）：

```
C:\Users\xxx\.workbuddy\binaries\node\versions\20.18.0.installing.30176.__extract_temp__\node-v20.18.0-win-x64
```

npm 官方源在本机很慢，建议切国内镜像（已配置过可跳过）：

```bash
npm config set registry https://registry.npmmirror.com
```

### 2）安装依赖

```bash
npm install
```

### 3）配置环境变量

```bash
cp .env.example .env
```

填入（`.env` 已被 `.gitignore` 忽略，**不要提交**）：

| 变量 | 说明 |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase 项目 Settings → API → Project URL；手机/国内网络直连不稳时可填 Cloudflare 代理域名（见「十二」） |
| `VITE_SUPABASE_ANON_KEY` | 同上，`anon public` key |
| `VITE_INVITE_CODE` | 她的邀请码（本地随便填，线上由 Secret 决定） |
| `VITE_ADMIN_CODE` | 管理口令，可不填 |
| `VITE_APP_TITLE` | 可选，默认「今天吃什么」 |
| `VITE_ADMIN_NAME` | 可选，「我的昵称」默认值，默认 `我`（进「成员」页可随时改，改完存数据库） |

### 4）启动

```bash
npm run dev
```

打开 http://localhost:5173/。改代码会热更新。

### 全部可用命令

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 本地开发服务器（5173 端口） |
| `npm run typecheck` | 只做 TypeScript 类型检查（不打包） |
| `npm run lint` | ESLint 静态检查 |
| `npm run test` | Vitest 单元测试 |
| `npm run gen:types` | 由线上 Supabase 生成类型（需本地 `.env` 配 `SUPABASE_PROJECT_ID`） |
| `npm run build` | **先跑类型检查再打包**，产物在 `dist/` |
| `npm run preview` | 预览打包产物 |

---

## 三、本地调试

### 登录调试

- 本地（`npm run dev`）时，登录页当前的邀请码和管理口令在`.env`。
- 输入 `VITE_INVITE_CODE` → 进入「她」的视图；输入 `VITE_ADMIN_CODE`→ 进入「我」的管理后台。
- 登录态存在 **localStorage 的 `order-app-session-v2`**。想重置登录态：Chrome DevTools → Application → Local Storage → 删掉这个 key，或点页面右上角「退出」。

### 用管理员身份查看任意一个「她」

用管理员登录后，右上角有一个 👥 按钮（窄屏收在这里比下拉框省地方）：

- 点「我的管理视图」→ 回到后台
- 点某个成员昵称 → 以她的视角看她的点菜/三餐页
- 再点头像按钮右侧的 ⋯ → 更新日志 / 退出登录

这是**单向的**：用邀请码登录的她看不到这个下拉，也无法进后台。

### 手机真机调试

```bash
npm run dev -- --host
```

终端会打印局域网地址（如 `http://192.168.x.x:5173/`），手机连同一 WiFi 直接访问即可（数据是手机浏览器直连 Supabase，不经过电脑）。

### 调试 Supabase 数据

- **Table Editor**：直接看/改 `dishes / orders / order_items / meals / members` 表
- **SQL Editor**：跑查询和迁移脚本
- 页面报「加载菜单失败」「提交订单失败」时，优先去 SQL Editor 确认迁移脚本是否已执行、表是否存在
`https://supabase.com/dashboard/project/<你的 Supabase 项目 ref>/storage/files`
执行sql文件的时候打不开页面，可以使用右上角的AI，把内容复制到AI中，然后让他来执行


### 实时同步怎么验证

开两个浏览器窗口（或一个正常 + 一个无痕）：

1. 窗口 A 用邀请码登录成「她」，下一个单
2. 窗口 B 用管理员登录成「我」

B 的「订单」Tab 应立刻出现红点并弹通知。若没有，检查 Supabase 项目的 Realtime 是否开启（迁移脚本已把四张表加入 publication）。

---

## 四、改完代码如何更新到 GitHub Pages

> ⚠️ **最重要的一条**：`VITE_*` 变量是**构建期**烧进 JS 的，不是运行时读取。
> 所以**改代码**或**改 Secret**，都必须重新跑一次部署流程才会生效。

### 标准流程（改了代码）

```bash
git add -A
git commit -m "说明这次改了什么"
git push
```

推到 `master` 后，`.github/workflows/deploy.yml` **会自动触发**构建部署。

想手动触发（或 Actions 没自动跑）：

> 仓库 → **Actions** → 左侧 **Deploy to GitHub Pages** → 右上角 **Run workflow** → 分支选 `master` → Run

> `.github/` 刻意不纳入版本控制，换机或迁移仓库时需按 `docs/deployment.md` 恢复 `deploy.yml` 与 `scheduled-tasks.yml`（含每日 cron 模板与 Secrets 清单）。

### 等它变绿

- 通常 1 分钟左右。变绿后浏览器**强制刷新** `Ctrl+Shift+R`（Mac `Cmd+Shift+R`），否则可能还在用缓存的旧 JS。
- 变红了就点开那次运行看日志，最常见是构建报错或依赖装不上。

### 只改了 Secret（没改代码）

改完 Secret **不会自动重新构建**，必须手动跑一次：

> **Actions → Deploy to GitHub Pages → Run workflow**

然后同样强刷浏览器。

### 部署相关的 Secrets

仓库 → **Settings → Secrets and variables → Actions → New repository secret**

| Secret | 必填 | 值 |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | ✅ | `https://xxxx.supabase.co`，或 Cloudflare 代理域名（见「十二」） |
| `VITE_SUPABASE_ANON_KEY` | ✅ | `eyJhbGci...` |
| `VITE_INVITE_CODE` | ✅ | 她的邀请码 |
| `VITE_ADMIN_CODE` | ❌ | 不填则用默认管理员 |
| `VITE_APP_TITLE` | ❌ | 不填则为「今天吃什么」 |

> 安全提示：真实邀请码与管理口令只放在环境变量 / Secret 中，不要写进仓库文件、代码注释或更新日志。
>
> Secret 名**必须带 `VITE_` 前缀**且大小写完全一致，写成 `INVITE_CODE` 不会被读取，前端会读不到邀请码配置。

### Pages 的 Source 必须选对

仓库 → **Settings → Pages → Build and deployment → Source** 必须选 **GitHub Actions**。

如果选成「Deploy from a branch」，会把**未构建的仓库源码**直接当静态站伺服，现象是**页面全白 + `manifest.webmanifest` / `icon.svg` 404**。

---

## 五、数据库迁移（Supabase）

Supabase 控制台 → **SQL Editor**，按顺序执行：

| 脚本 | 作用 | 说明 |
| --- | --- | --- |
| `supabase/migrations/0001_init.sql` | 建 `dishes / orders / order_items / meals` 四表、开 RLS、加实时订阅、写入 20 道初始菜 | 幂等，可重复执行 |
| `supabase/migrations/0002_members.sql` | 建 `members` 表，`orders` / `meals` 加 `member_id` | **必须执行**，否则新代码会报 members 表不存在 |
| `supabase/migrations/0003_drinks.sql` | 追加奶茶 / 饮品类初始菜单（按菜名去重） | 幂等，可重复执行 |
| `supabase/migrations/0004_dish_requests.sql` | 建 `dish_requests` 表（她申请的新菜 + 我的审核状态） | **必须执行**，否则「新菜审核」不生效 |
| `supabase/migrations/0005_feed.sql` | 建 `posts` / `post_likes` / `post_comments` 三表（饭圈动态、点赞、评论） | **必须执行**，否则饭圈打不开（会提示加载饭圈失败） |
| `supabase/migrations/0006_settings.sql` | 建 `app_settings` 表，存「我的昵称」（她在饭圈里看到的名字） | 不执行也能跑，只是昵称固定为默认值 `我` |
| `supabase/migrations/0007_meal_photos_policy.sql` | 放开 `storage.objects` 的 anon 读写（照片上传） | **要传图就必须执行**，只建 bucket 会报 RLS 错误 |
| `supabase/migrations/0008_comment_privacy.sql` | `post_comments` 加 `reply_to` 列（针对性回复） | **要用「回复某人」就必须执行**，否则会报 reply_to 列不存在 |
| `supabase/migrations/0009_member_my_name.sql` | `members` 加 `my_name` 列（每个她看到的我） | **要用「她看到我叫」就必须执行**，不改旧数据，留空继续用统一昵称 |
| `supabase/migrations/0010_avatars.sql` | `members` 加 `avatar_url` 列，并建 `avatars` bucket + 放开读写 | **要上传头像就必须执行**，脚本已包含 bucket 创建，不用手动建 |
| `supabase/migrations/0011_friends.sql` | 建好友关系表，支持好友申请与接受 | **启用好友功能时执行** |
| `supabase/migrations/0012_members_unique_name.sql` | 为成员昵称增加唯一约束 | **启用好友功能时执行** |
| `supabase/migrations/0013_couple_messages.sql` | 建互动空间聊天消息表 | **启用互动空间时执行** |
| `supabase/migrations/0014_couple_wishes.sql` | 建秘密心愿表 | **启用互动空间时执行** |
| `supabase/migrations/0015_couple_sync.sql` | 建互动事件与同步抉择表并加入 Realtime，支持每道题提交自定义文字答案 | **启用互动空间时执行；已部署旧版时需重新执行以更新答案约束** |
| `supabase/migrations/0016_feed_notifications.sql` | 建饭圈通知表、未读查询策略并加入 Realtime | **启用饭圈通知时必须执行** |
| `supabase/migrations/0017_couple_quiz_history.sql、0018_backfill_couple_quiz_history.sql` | 保存同步抉择每次答题历史，并为当前会话关联历史记录 | **启用答题历史和管理员导出时必须执行** |
| `0019`–`0060` | 互动模块、位置轨迹与同在检测、订单与积分玩法、权限审计与加固 | 按编号顺序执行；`0048` 有两个文件（`0048_pair_ownership_backfill.sql` 先、`0048_user_activity.sql` 后）；`0052` 需先开启 Anonymous Sign-Ins，执行后所有用户需重新用邀请码登录一次；`0057` 修复同在检测双方读位置，`0058` 通知查重 RPC，`0059` 修复定时任务 `clear_together_session` 类型，`0060` 订单单步推进守卫；`0061` 起为历史 RLS 收敛迁移 |

> 多成员功能上线前产生的历史订单/三餐，`member_id` 为 NULL，后台显示为「未归属」，数据不丢。
> 新功能迁移请按编号顺序执行；重复执行幂等脚本不会影响已有数据。0019 之后的迁移摘要与注意事项见 `docs/deployment.md` 第 4 节。

照片上传（可选）：Storage → New bucket，名 `meal-photos`，**Public**。不建也不影响其它功能。

> ⚠️ 只建 bucket **还不够**：Supabase 的「Public」只代表图片能被公开读取，**上传仍然受 `storage.objects` 的 RLS 限制**。
> 建完 bucket 后**必须再执行 `supabase/migrations/0007_meal_photos_policy.sql`**（初期放开 anon 写入；后续 `0061+` 收敛迁移会改为基于身份的写入策略），
> 否则会报 `new row violates row-level security policy`。脚本最后有一条自检查询，看到 `public = true` 就说明配好了。
>
> 其它排查点：bucket 名必须一字不差 `meal-photos`；`Allowed MIME types` 留空或包含 `image/*`；单张图原始上限 50MB，建议让浏览器自动压缩后再传。

### 照片自动压缩

上传前会在浏览器里压到 **20KB 左右**再传（不是限制，是压缩）：先把长边降到 **1280px**，再逐步降 JPEG 画质，
还不达标就继续缩小像素上限循环，最后统一存成 `.jpg`（png 透明区域会自动铺白底，不会变黑）。

| 想调整 | 改哪里 |
| --- | --- |
| 压缩目标大小 | `src/lib/image.ts` 的 `TARGET_PHOTO_BYTES`（默认 `20 * 1024`） |
| 长边像素上限 | `src/lib/image.ts` 的 `MAX_EDGE`（默认 `1280`） |

压缩失败（老浏览器 / 图解码不了）会**退回上传原图**，不会挡着用户上传。
上传成功后 toast 会显示压缩效果，例如「图片已上传（**3.2MB → 19KB**）」。

---

## 六、通知方式

应用使用站内铃铛通知与浏览器通知：下单、订单进度、三餐报告、位置轨迹等事件会写入 `feed_notifications`，顶栏红点提示，点击可直接跳转对应页面；离线期间的通知在下次打开时补看。

如需浏览器桌面通知，点后台右上角「🔔 通知」授权；iOS Safari 需先「添加到主屏幕」再打开（iOS 16.4+ 支持）。

每日定时任务由 `docs/deployment.md` 中的 `scheduled-tasks.yml` 触发，负责三餐周期报告与同在会话过期清理，无需额外邮件服务。

---

## 七、登录与身份机制

| 输入 | 进入 | 能看到 |
| --- | --- | --- |
| 邀请码（由管理员提供） | 「她」的视图 | 点菜、三餐 |
| 管理口令 | 「我」的后台 | 订单、饮食、菜单、成员；可下拉切换查看任意一个她 |

- 她用自己的邀请码登录后，顶栏显示「嗨，**她的昵称** 👋」，饭圈里也显示她的昵称（昵称取自登录态，不需要成员表）。
- 顶部副标题对管理员显示「我是**我的昵称** · 她的动态实时同步」，统一昵称在「成员」页最上方改，存 `app_settings` 表，所有端实时同步。
- **每个她可以各叫一个名字**：「成员」页每个成员下面有「**她看到我叫**」，填了就以它为准（存 `members.my_name`），
  留空则用上面的统一昵称。例：A 看到我叫昵称甲、B 看到我叫昵称乙，互不影响。
- 顶部下拉切到「查看 A」后，饭圈里显示的我的名字就是 A 专属那个，可以直接预览效果。
- 登录页**只有一个输入框**，不显示任何「我是谁」的选择 —— 管理入口对外不可见。
- 顶部栏右侧有「**退出**」按钮（她的页面和后台都有），会二次确认并清空登录态。
- 退出时会把地址重置到 `/`，避免下次用她的邀请码登录却落到后台页面。

---

## 八、功能说明

| 页面 | 身份 | 能力 |
| --- | --- | --- |
| 点菜 | 她 | 按分类浏览/搜索菜单，`+/-` 选数量，选餐次（早/午/晚/加餐），填期望时间和备注，一键下单；下方看最近订单状态 |
| ↳ **想吃的菜** | 她 | 菜单里没有的菜，可在输入框直接写菜名加入购物车，与菜单菜混着一起下单；提交后同步发给他审核，通过即进菜单 |
| 三餐 | 她 | 选日期 → 早/午/晚/加餐 四张卡片，「吃了 / 吃得少 / 没吃」+ 内容备注 + 上传照片；**提交后自动发一条带图动态到饭圈**（同一天同一餐次只发一条，重复填会更新） |
| 订单 | 我 | 实时收订单（红点 + 铃铛通知），「接单 / 做好了 / 取消」，按状态筛选；标记「做好了」会自动把这顿同步成她的就餐记录 |
| 饮食 | 我 | 按日期看她的一日三餐，同一餐次按成员分条展示；可**修改 / 删除**任意一条记录；底部最近 7 天概览 |
| 菜单 | 我 | 新增/编辑/删除/上下架菜品（名称、emoji 分组选择、分类含奶茶/饮品、描述、价格、排序）；顶部审核她申请的新菜（收进菜单 / 婉拒），Tab 带红点 |
| 成员 | 我 | 新增多个「她」（各自昵称 + 独立邀请码），可改名 / 改码 / 删除；**每人单独设置「她看到我叫」**（专属称呼，留空用统一昵称）；顶部下拉切换查看对象；最上面可改**我的昵称**（统一昵称） |
| 饭圈 | 她 | 看「我发的 + 自己发的」动态，**自己也能手动发动态/删自己的**（只有我和她本人能看到）；**点赞 / 评论只看得到「我」的 + 自己的** |
| 饭圈 | 我 | 看到**所有人**的动态、点赞、评论（每个她都标了名字），自己也能发带图动态，可点赞 / 评论 / 删除任意动态；点评论的「回复」可发**只有那个人能看到**的回复 🔒；右上角🔔可查看动态、点赞、评论通知，打开面板后未读自动清零 |

---

### 饭圈的可见性规则（这块最容易搞混）

同一个数据库的 4 类数据，**谁看得到什么**不一样：

| 数据 | 我（管理员） | 某个她 |
| --- | --- | --- |
| 动态 | 所有人的 | 我发的 + 她自己发的（她现在也能自己发，别人看不到） |
| 点赞 | 所有人的 | **只有我点的** + 她自己点的 |
| 评论 | 所有人的 | **只有我发的公开评论** + 我专门回复她的 + 她自己发的 |
| 针对性回复（🔒） | 全部看得到（写明「仅某某可见」） | **只有被回复的那个人**看得到 |

- 她自己的点赞 / 评论对她自己是可见的（不然她点完赞连红心都不亮、发完评论看不见自己写的）。
- 针对性回复怎么用：我点评论右边的「**回复**」→ 输入框上方出现「🔒 正在回复 某某，只有她能看到」→ 发的内容
  只有那个 members 记录里的人能收到，别的她连这条评论都看不到。点「取消」就变回公开评论。
- 回复目标默认取**被回复那条评论的主人**；如果那条评论是我自己发的，就取**这条动态的主人**。
- 规则实现在 `src/lib/db/core.ts` 的 `listPosts`（前端过滤），数据库层面随 0052 起的 RLS 收敛逐步按情侣对隔离。

---

## 九、目录结构

```
src/
  App.tsx                 路由 + 底部 Tab + 顶部栏（成员切换 / 退出）
  pages/Login.tsx         邀请码 / 管理口令登录
  pages/OrderPage.tsx     她：点菜下单 + 自定义菜名
  pages/MealLogPage.tsx   她：一日三餐记录（自动同步饭圈）
  pages/FeedPage.tsx      饭圈：动态 / 点赞 / 评论（可见性按身份过滤）
  pages/AdminOrders.tsx   我：接单
  pages/AdminMeals.tsx    我：按日期看三餐（可改可删）
  pages/AdminDishes.tsx   我：菜单管理
  pages/AdminMembers.tsx  我：成员管理（多个她）
  lib/db/                 分域数据库读写（core / location / play / points）
  lib/supabase.ts         Supabase 客户端 + 匿名会话探测
  lib/notify.ts           浏览器通知 / 提示音
  lib/realtime.ts         实时订阅封装（WebSocket 连不上自动降级轮询）
  lib/types.ts            类型与常量（SLOTS、状态字典）
  lib/changelog.ts        更新日志数据 + 已读记录（localStorage）
  lib/image.ts            上传前图片压缩（统一 20KB）+ sizeText 体积格式化
  components/ChangelogModal.tsx  更新日志弹窗
  store/changelog.tsx     判断「这次版本看过没」→ 是否弹窗
  store/session.tsx       登录态、角色、isAdmin、当前查看的成员
  store/members.tsx       成员列表 + 实时刷新
  store/unread.tsx        未读红点 & 实时订阅
  store/settings.tsx      应用设置：我的昵称（app_settings 表）
supabase/
  migrations/0001_init.sql      建表 + 实时 + 初始菜单
  migrations/0002_members.sql   成员表 + member_id
  migrations/0003_drinks.sql    奶茶 / 饮品初始菜单
  migrations/0004_dish_requests.sql  她申请的新菜 + 审核
  migrations/0005_feed.sql      饭圈：posts / post_likes / post_comments
  migrations/0006_settings.sql  app_settings（我的昵称）
  functions/scheduled-tasks/    每日定时任务 Edge Function

docs/deployment.md       脱敏部署与运维清单（.github 不入库时的恢复模板）
CHANGELOG.md             更新日志静态导出（源数据见 src/lib/changelog.ts）
LICENSE                  MIT 许可
.githooks/pre-commit     提交前密钥与隐私扫描（git config core.hooksPath .githooks）
```

---

### 切换查看某个她时，全局都会跟着筛选

顶部下拉选「查看 A」后，**所有页面都只看 A 的数据**：

| 页面 | 切到 A 之后显示什么 |
| --- | --- |
| 点菜 / 三餐 | 就是 A 自己的页面（本来就按 member_id 走） |
| 饭圈 | 完全等同于 A 自己看到的内容（别的她的动态 / 点赞 / 评论都不出现） |
| 订单 | 成员筛选自动锁定为 A（顶部的下拉可以临时改成别人） |
| 饮食 | 同上，当天记录 + 近 7 天概览都只看 A |
| 新菜审核 | 只显示 A 提的申请 |
| 菜单 / 成员 | 共用数据，不跟着筛选 |

- 顶部会出现一条提示条：`👧 正在查看「A」，所有页面只显示她的数据` + 「**回到全员**」一键切回管理视图。
- 这个筛选只影响你浏览器当前看的视角，**不会改数据**；回到「我的管理视图」就恢复成全部成员。

---

## 十、更新日志（每次发版必看）

每次部署新版本后，**用户登录进来会第一次自动弹出更新日志**（显示这次新增 / 优化 / 修复了什么），
点「知道啦」关掉后就记住了，**后续无更新不会再弹**，直到下一次发版。

- 已读记录存在 **localStorage 的 `order-app-changelog-seen-v1`**，按登录身份（我 / 每个她）分别记录。
- 顶栏「**日志**」按钮可随时手动回看全部历史更新；仓库根目录的 `CHANGELOG.md` 是同一份数据的静态导出，便于版本追溯。
- 想重新看一遍弹窗：清掉上面那个 localStorage key 再刷新。

### 发版时要做的唯一一件事

在 `src/lib/changelog.ts` 的 `CHANGELOG` 数组**最前面**加一条，`version` 必须比上一条大：

```ts
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: '1.2.0',            // ← 必须比上一条大，这是「弹不弹」的判断依据
    date: '2026-10-10',
    title: '这次更新的一句话标题',
    items: [
      { kind: 'new', text: '新增了 xxx 功能' },     // 新增
      { kind: 'improve', text: '优化了 xxx 体验' }, // 优化
      { kind: 'fix', text: '修复了 xxx 的问题' },   // 修复
    ],
  },
  // ...历史记录保持在下面，不用动
]
```

> 只改了代码但**没加 version**，用户那边不会弹窗（因为版本号没变）。
> 这和 `VITE_*` 一样是构建期烧进去的，**必须推代码重新部署**才生效。

---

## 十一、常见问题速查

| 现象 | 原因 / 解决办法 |
| --- | --- |
| **页面全白 + `manifest.webmanifest` 404** | Pages 的 Source 被设成「Deploy from a branch」，伺服了未构建的源码。改成 **GitHub Actions** 并手动 Run workflow |
| **邀请码一直提示不对** | ① Secret 名写错（必须严格 `VITE_INVITE_CODE`）；② 改了 Secret 但没重跑 workflow；③ 浏览器用了缓存旧 JS，需 `Ctrl+Shift+R` 强刷 |
| **改了 Secret 但线上没变** | `VITE_*` 是构建期变量，改完必须 **Run workflow 重新构建** |
| **报 members 表不存在** | `0002_members.sql` 还没在 Supabase 执行 |
| **「加载饭圈失败」/ 饭圈空白** | `0005_feed.sql` 还没执行；点赞唯一索引冲突说明同一个人重复点了赞，刷新即可 |
| **她写的菜没出现在审核区** | `0004_dish_requests.sql` 没执行，或同名申请已在待审核中（自动去重，不重复推送） |
| **bucket 建好了仍提示上传失败（`row-level security policy`）** | `storage.objects` 没放开写入：执行 `0007_meal_photos_policy.sql`；bucket 必须勾选 Public、名字 `meal-photos` |
| **图片上传成功但显示不出来** | bucket 不是 Public，或 `Allowed MIME types` 把该类型排除了 |
| **照片压缩后有点糊 / 想更清晰** | 上传统一压到 20KB：调大 `src/lib/image.ts` 的 `TARGET_PHOTO_BYTES`（如 `50 * 1024`）和 `MAX_EDGE` 重新部署 |
| **登录报「校验邀请码失败：TypeError: Failed to fetch」** | 请求根本没到 Supabase：① 项目被暂停（Supabase 控制台 Restore）② `VITE_SUPABASE_URL` 写错/少了 `https://` ③ 部署站点没配 Secret 或改完 Secret 没重新构建 ④ VPN / 代理 / 插件拦截。登录页点「**网络自检**」会给出具体结论 |
| **输入用户名能进、点她的邀请码却连不上** | 两者都走 `login_verify` RPC 校验，邀请码还要查 `members` 表；本地检查 `.env`，线上检查 Secrets 是否真的注入（见上一条） |
| **头像上传失败 / 提示找不到 bucket** | 执行 `supabase/migrations/0010_avatars.sql`（自动建 `avatars` bucket + 放开 anon 读写），不需要手动建 bucket |
| **toast 显示「3.2MB → 3.2MB」没变小** | 浏览器不支持 canvas 压缩，走了原图兜底；换 Chrome / Safari 新版 |
| **控制台一直刷 `WebSocket ... ERR_CONNECTION_RESET`** | Supabase Realtime 的 ws 被网络拦截，**不影响功能**：`lib/realtime.ts` 会自动降级为 30 秒轮询刷新（活动场景会临时加快） |
| **连不上 Supabase / 一直弹错误 toast** | 检查 `.env`（本地）或 Secrets（线上）两个 Supabase 值；免费项目 **7 天不用会暂停**，去控制台手动恢复 |
| **手机蜂窝网登不进、电脑/热点却正常** | 网络对 `supabase.co`（及 `*.workers.dev`）不可达（DNS 污染 / IPv6 回程问题），按「**十二**」配 Cloudflare Worker 代理解决 |
| **刷新后 404** | 已用 Hash 路由（`#/order`），正常不会出现 |
| **收不到通知** | 后台右上角点「🔔 通知」授权；iOS Safari 需先「添加到主屏幕」再打开，且系统需 iOS 16.4+ |
| **Node 报错 / 构建失败** | Node 版本太低，Vite 5 需要 18+（推荐 20） |


---

## 十二、Cloudflare Worker 代理 Supabase（解决手机 / 国内网络直连不上）

### 1）什么情况需要配

- 手机蜂窝网络（4G/5G）下登录一直转圈 / 失败，**电脑或电脑开手机热点却正常**
- 控制台刷 `Failed to fetch` / `ERR_CONNECTION_TIMED_OUT` / WebSocket 连不上

**根因**：`supabase.co` 在部分国内网络下 DNS 污染或 IPv6 回程不可达；`*.workers.dev` 域名同样被墙。
**方案**：用一个托管在 Cloudflare 的自有域名（如 `supa.example.com`）跑一个 Worker 反向代理 Supabase，前端 `VITE_SUPABASE_URL` 指向它。REST（登录/数据）和 wss（实时）都走这个域名。

### 2）前置

- 一个已接入 Cloudflare 的域名（免费版即可；域名只需做 DNS，不用买服务器）
- Supabase 项目地址，形如 `abcdefghijk.supabase.co`（控制台 Settings → API → Project URL）
- anon key **不变**

### 3）创建 Worker

Cloudflare 控制台 → **Workers & Pages → Create（Hello World 模板）** → 命名（如 `supabase-proxy`）→ 编辑代码，**全选替换**为：

```js
const SUPABASE = 'abcdefghijk.supabase.co'   // ← 改成你的项目域名（不带 https://、不带结尾斜杠）

export default {
  async fetch(request) {
    const url = new URL(request.url)
    url.hostname = SUPABASE

    // 预检（OPTIONS）不转给 Supabase，直接回 CORS；
    // 浏览器申请了哪些头就允许哪些头，解决 supabase-js 重试头 x-retry-count 被拒
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers':
        request.headers.get('Access-Control-Request-Headers') || '*',
      'Access-Control-Max-Age': '86400',
      'x-proxy-worker': 'live',   // 标记头：curl 里看到它 = Worker 确实在跑
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders })
    }

    const newReq = new Request(url.toString(), request)
    newReq.headers.set('Host', SUPABASE)   // Supabase 网关靠 Host 头识别项目，必须改写

    // WebSocket（Realtime 实时通道）直接透传，不走响应包装
    if ((request.headers.get('upgrade') || '').toLowerCase() === 'websocket') {
      return fetch(newReq)
    }

    const res = await fetch(newReq)
    const headers = new Headers(res.headers)
    headers.set('Access-Control-Allow-Origin', '*')
    headers.set('x-proxy-worker', 'live')
    return new Response(res.body, { status: res.status, headers })
  }
}
```

改好 `SUPABASE` 常量后点右上角 **Deploy**（只 Save 不 Deploy 不生效）。

### 4）绑定自定义域名（关键步骤，两种方式选一）

**方式 A（推荐）：Worker Custom Domain**
Worker → **Settings → Domains & Routes → Add → Custom Domain** → 填 `supa.yourdomain.com`，
提示「已有 DNS 记录，是否替换」就**确认替换**，等状态变 Active。它会自动创建橙色云代理记录并强制接管该子域。

**方式 B：DNS CNAME + Route**
1. DNS → 添加 `CNAME  supa → abcd.supabase.co`，**橙色云（Proxied）**，灰色云等于没配；
2. Worker → Settings → Domains & Routes → **Add route** → `supa.yourdomain.com/*` → 选这个 Worker。

> ⚠️ **不能用「裸 CNAME 不挂 Worker」**：Supabase 靠 Host 头识别项目，裸代理不改写 Host，
> 预检会返回 Supabase 原生头（不含 `x-retry-count`）→ 浏览器 CORS 报错。
> ⚠️ **不要用 Worker 自带的 `*.workers.dev` 地址**：该域名在国内被墙，直接 `ERR_CONNECTION_TIMED_OUT`。

### 5）改前端并重新构建

```
VITE_SUPABASE_URL=https://supa.yourdomain.com   # anon key 不变
```

- 本地：改 `.env` 后**必须重启 `npm run dev`**（Vite 环境变量只在启动时读入）；
- 线上：仓库 Secrets 改完后**必须 Run workflow 重新构建**（`VITE_*` 是构建期烧进 JS 的），浏览器强刷。
1. 改仓库 Secret GitHub 仓库页面 → Settings → Secrets and variables → Actions → 找到 VITE_SUPABASE_URL → 右侧 Update → 填新值（如 https://supa.example.com）→ Save。

名字必须严格是 VITE_SUPABASE_URL（带 VITE_ 前缀、大小写一致），填错名字前端会退回默认值；
如果列表里没有这个 Secret，就 New repository secret 新建一个。
2. 手动重新构建（改 Secret 不会自动触发） 仓库 → Actions → 左侧 Deploy to GitHub Pages → 右上角 Run workflow → 分支选 master → Run。

3. 强刷浏览器 等 1 分钟左右 Actions 变绿后，Ctrl+Shift+R（Mac Cmd+Shift+R）强刷线上页面——旧 JS 有缓存，普通刷新可能还是老版本。


### 6）验证（curl，一锤定音）

```bash
# ① 链路是否通（401 + JSON 是正常的：探测请求没带 key）
curl -i "https://supa.yourdomain.com/rest/v1/"
# 期望：HTTP 401 + {"message":"No API key found in request"...} + x-proxy-worker: live

# ② 预检是否被 Worker 接管
curl -i -X OPTIONS "https://supa.yourdomain.com/rest/v1/app_settings" ^
  -H "Origin: http://localhost:5173" ^
  -H "Access-Control-Request-Method: GET" ^
  -H "Access-Control-Request-Headers: x-retry-count, authorization, apikey, content-type"
# 期望：HTTP 204 + access-control-allow-headers 里含 x-retry-count + x-proxy-worker: live
```

### 7）踩坑速查（实测遇到过的）

| 现象 | 原因 / 解决 |
| --- | --- |
| CORS 报 `x-retry-count is not allowed` | Worker 没接管该域名（代码没 Deploy / 没绑 Custom Domain / Route 没挂 / 绑到了旧 Worker）→ 按第 4 步重绑，用上面 ② 的 curl 确认出现 `x-proxy-worker: live` |
| `522 Connection timed out` | Worker 里 `SUPABASE` 常量写错（带了 `https://`、typo），或 Supabase 项目被暂停（免费版闲置约一周，控制台 Restore） |
| `ERR_CONNECTION_TIMED_OUT`（域名是 `*.workers.dev`） | workers.dev 被墙，必须换成自定义域名 |
| `GET /rest/v1/ 401` | **正常现象**，说明链路已通，不用处理 |
| 通了但改了 `.env` 没变化 | Vite 构建期变量：重启 dev server / 重新构建部署 + 浏览器强刷 |
| 实时通道偶断重连 | Cloudflare 免费版约 100 秒空闲断开，supabase-js 自动重连，无感；即便 wss 彻底不通，应用也会自动降级为轮询 |

> 安全性：代理只是转发，anon key + RLS 的安全模型与直连 `supabase.co` 完全一致，不会额外暴露数据。

---

##### 好友功能

好友与情侣功能已启用：`src/App.tsx` 中 `ENABLE_FRIENDS = true`。如需临时屏蔽入口，把它改为 `false` 即可，核心代码与逻辑均保留。