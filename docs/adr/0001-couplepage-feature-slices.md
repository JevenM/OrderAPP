# 互动页按特性切片重构，而非拆微服务

互动空间主文件 `CouplePage.tsx` 曾达 8,211 行，32 个互动模块的 UI、状态、数据编排与深链守卫全部集中；同时模块开关、通知可见性等访问策略散落在入口网格、深链守卫、铃铛消费端与定时任务多处，改一处漏一处。我们决定按**领域垂直切片**重构：每个互动模块迁入 `src/features/<domain>/`（根文件 = 公共入口，子目录私有），`CouplePage` 逐步退化为「模块注册表 + 深链/开关壳」；后端保持单一 Supabase Postgres + RLS + Realtime，跨进程协作只保留少量 Edge Function。

选择垂直切片而非微服务的原因：用户规模是一对情侣 + 管理员，拆服务会引入分布式事务、跨服务鉴权与部署成本，收益远小于代价；而切片把 Locality 还给维护者（改一个模块不动主文件），用 `dependency-cruiser` 门禁约束「外部只能 import 切片根文件入口」，使公共接口成为唯一可达面。

## Considered Options

- 微服务 / 多后端拆分：否决，规模不匹配且无扩展瓶颈。
- 仅按 UI 组件拆文件（不按领域）：否决，State 与编排仍留在 CouplePage，Locality 不变。

## Consequences

- 强耦合模块（如刮刮乐依赖 realtime 会话桥与每日门禁）迁移成本高，分批进行，未迁移的仍留在 CouplePage。
- 新增互动模块 = 在 `MODULE_DEFS` 登记 + 新建切片 + （如为薄透传）加一条注册表 entry，不再改主文件。
- `lint:boundaries`（dependency-cruiser）只约束 `src/features/**`，旧代码欠债不阻塞 CI，但禁止新债。
