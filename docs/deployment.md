# 部署与运维清单（脱敏版）

本文件用于**换机、迁移仓库或恢复部署**时对照。仓库刻意不追踪 `.github/`（见 `.gitignore`），
因此部署工作流与定时任务只保留在本机，本文提供可复制的模板与完整配置清单；文中所有地址、密钥、口令均为占位符。

## 1. 服务与免费额度

| 服务 | 用途 | 免费额度要点 |
| --- | --- | --- |
| Supabase Free | Postgres + Auth 匿名登录 + Realtime + Storage + Edge Functions | 500 MB 数据库、1 GB Storage、5 GB egress、50 万函数调用/月；**闲置 1 周自动暂停，无自动备份** |
| GitHub Pages + Actions | 静态站点 + 构建 / 每日定时任务 | 公开仓库免费；**60 天无仓库活动会停用定时工作流** |
| Cloudflare Workers（可选） | 反向代理 Supabase，改善国内/手机直连 | 10 万请求/天；若使用自定义域名需自行续费 |
| 高德地图 JS API 2.0 | 位置轨迹地图 | 个人认证免费配额；前端 Key 随 bundle 下发，依赖控制台域名白名单防盗用 |
| jsDelivr CDN | Three.js 0.160.0 模块（含 3D 爱心树降级 SVG 兜底） | 免费，固定版本 |

## 2. 环境变量与 Secrets

本地 `.env` 由 `.env.example` 复制而来，**绝不提交**。GitHub Pages 构建期读取仓库 Secrets（全部 `VITE_` 前缀，改 Secret 后必须手动重跑部署工作流）。

| 名称 | 位置 | 说明 |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | `.env` / Actions Secret | Supabase Project URL 或自有代理域名 |
| `VITE_SUPABASE_ANON_KEY` | `.env` / Actions Secret | 公开 anon key；数据库安全依赖 RLS，不依赖该 key 保密 |
| `VITE_INVITE_CODE` / `VITE_ADMIN_CODE` | Actions Secret | 登录邀请码与管理口令，只放 Secret，不写仓库文件与注释 |
| `VITE_APP_TITLE` | Actions Secret（可选） | 应用显示名称 |
| `SUPABASE_PROJECT_ID` | 本地 `.env`（可选） | 供 `npm run gen:types` 使用 |
| `SUPABASE_SERVICE_ROLE_KEY` | **仅 Actions Secret** | 绕过全部 RLS，禁止写入本地 `.env` 或备份文件 |

提交前扫描：`git config core.hooksPath .githooks`，启用仓库自带的 `.githooks/pre-commit` 拦截 `.env`、私钥、高权限密钥模式与整包备份。

## 3. 恢复部署工作流（.github 不入库）

在仓库 Settings → Actions 中确认以下 Secrets 已配置，然后在本机重建 `.github/workflows/deploy.yml` 与 `.github/workflows/scheduled-tasks.yml`。
文件名与触发条件按下列模板，公开仓库不使用额外付费 runner。

### 3.1 `deploy.yml` 关键点

```yaml
name: Deploy to GitHub Pages
on:
  push:
    branches: [master]
  workflow_dispatch:
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - run: npm ci
      - run: npm run typecheck
      - run: npm run lint
      - run: npm run test
      - run: npm run build -- --base=/<你的仓库名>/
        env:
          VITE_SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL }}
          VITE_SUPABASE_ANON_KEY: ${{ secrets.VITE_SUPABASE_ANON_KEY }}
          VITE_INVITE_CODE: ${{ secrets.VITE_INVITE_CODE }}
          VITE_ADMIN_CODE: ${{ secrets.VITE_ADMIN_CODE }}
          VITE_APP_TITLE: ${{ secrets.VITE_APP_TITLE }}
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist
  deploy:
    needs: build
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
    runs-on: ubuntu-latest
    steps:
      - uses: actions/deploy-pages@v4
```

Pages 的 Build and deployment → Source 必须选 **GitHub Actions**。`public/_headers` 会随构建复制到 `dist/`，为 GitHub Pages 补上 `nosniff`、`Referrer-Policy`、`X-Frame-Options`、`Permissions-Policy` 等基础响应头；未设 CSP 是因为地图与 3D 模块依赖外部 CDN，避免误伤。

### 3.2 `scheduled-tasks.yml` 关键点

每日两个 cron 调用同一个 Edge Function：`30 2 * * *`（UTC 02:30，北京时间 10:30）做三餐报告、同在会话清理与 Free 活跃心跳；`0 16 * * *`（UTC 16:00，北京时间次日 00:00）做时光胶囊零点开封铃铛提醒（写信时不通知，到 `openAt` 零点只提醒非作者方，服务端按胶囊 id 原子去重并受「时光胶囊」模块开关控制）：

```yaml
name: Scheduled Tasks
on:
  schedule:
    - cron: '30 2 * * *'   # 北京时间 10:30
    - cron: '0 16 * * *'   # 北京时间次日 00:00（UTC 16:00）
  workflow_dispatch:
jobs:
  run:
    runs-on: ubuntu-latest
    steps:
      - name: Call scheduled-tasks
        run: |
          curl --silent --show-error --fail-with-body -X POST \
            "$SUPABASE_URL/functions/v1/scheduled-tasks" \
            -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY"
        env:
          SUPABASE_URL: ${{ secrets.VITE_SUPABASE_URL }}
          SUPABASE_SERVICE_ROLE_KEY: ${{ secrets.SUPABASE_SERVICE_ROLE_KEY }}
```

Edge Function 部署命令（先登录 Supabase CLI）：

```bash
supabase functions deploy scheduled-tasks
```

### 3.3 保活与定时任务失效排查

- Supabase Free 闲置 1 周暂停：确认每日 cron 正常返回 `200`，或定期手动访问线上页面。
- GitHub 公开仓库 60 天无活动会停用定时工作流：定期 push 或在 Actions 页面手动 `Run workflow`。
- 手动调用定时任务时若报 `clear_together_session` 相关错误，确认已执行 `0059` 及其之前迁移。
- 若返回 `{"ok":false,"error":"SyntaxError: Unexpected end of JSON input"}`：Edge Function 的 `rest()` 旧版直接 `res.json()`，遇到网关/自定义域名的空响应（200/204）会解析失败；重新执行 `supabase functions deploy scheduled-tasks` 部署兼容空响应的版本即可。

## 4. 数据库迁移

在 Supabase 控制台 SQL Editor 按编号顺序执行 `supabase/migrations/*.sql`；全部脚本设计为幂等可重跑。
`README.md` 第五章列有 0001–0018 的详细说明，0019 之后按文件名顺序执行即可。需要特别留意：

- `0048` 有两个文件（`0048_pair_ownership_backfill.sql`、`0048_user_activity.sql`），按字母序先后执行。
- `0052_auth_rls.sql` 引入匿名 Supabase Auth 与角色绑定，执行后所有用户需重新用邀请码登录一次；前置条件是控制台开启 Anonymous Sign-Ins。
- `0057` 修复同在检测双方位置读取；`0058` 通知查重 RPC；`0059` 修复定时任务 `clear_together_session` 类型；`0060` 订单状态单步推进守卫。
- `0061` 起为历史 RLS 收敛迁移（收敛 `members` / `app_settings` 与残留 `anon` 全开策略），按编号顺序执行，不要跳号；`0061` 保留成员本人更新昵称/头像/活跃时间的能力，并通过触发器禁止非管理员改邀请码、专属称呼与刮刮乐档位。
- `0062` 依赖 `0061` 与 `0055`（`app_in_pair`），执行前确认 36 张 `couple_*` 表与两个 Storage bucket 均存在；`0059` 仅向 `service_role` 授权，与定时任务调用方式一致。
- `0063` 新增 `resume_app_session()` RPC 支持「记住此设备」免输邀请码，需先执行 `0052`；只向 `authenticated` 授权，客户端不保存明文邀请码。

## 5. 备份与恢复（零成本）

Supabase Free 无自动备份，建议两者结合：

1. **应用层导出**：管理端「饭圈」「情侣数据」「历史」「心愿」等页面提供 CSV / JSON 导出，定期下载并加密保存在本地。
2. **周期性数据库快照（可选）**：用 Supabase CLI 的 `supabase db dump` 搭配 Actions artifact（公开仓库免费，保留 30 天）；注意产物包含全量数据，不要公开分享，也不要把含 `.env` 的整包源码归档放进仓库或云盘明文保存。

## 6. 密钥治理

- 高德 Key 与安全密钥目前硬编码在 `src/lib/amap.ts` 并随前端 bundle 下发，依赖控制台域名白名单限制盗用；新增部署域名务必同步加白名单。轮换密钥时同步更新该文件并重新构建部署。
- 本地 `.env` 不保存 `SUPABASE_SECRET_KEY`；确需使用高权限操作时从密码管理器临时取用，并优先放在 Actions Secrets 中。
- 若怀疑凭据泄露，先在 Supabase / 高德控制台轮换对应密钥，再清理仓库与本机备份中的旧值。
