# 点菜小屋（OrderAPP）

一款面向情侣双人的点菜与生活互动应用：点菜下单、三餐打卡、留言心愿与互动小游戏共用同一个 Supabase 后端，管理员在「总览」中管理内容与可用性。

## Language

**互动模块**:
「互动空间」里一张可开关的功能卡片（`src/lib/modules.ts` 的 `MODULE_DEFS` 是唯一登记处），如情话与爱心树、刮刮乐。
_Avoid_: 功能、组件（指代一整个可开关业务时）

**特性切片 (Feature Slice)**:
`src/features/<domain>/` 下按领域垂直组织的模块：根文件（含 `index.ts` barrel）是对外公共入口，子目录为私有实现。外部只能 import 入口。
_Avoid_: systems 目录（历史叫法）

**访问策略 (Access Policy)**:
判定「某成员此刻能否使用某互动模块」的唯一口径：管理员恒可用；成员单独配置优先于全局默认；默认开放。由 `useModuleFlags().isEnabled`（前端）与迁移 0064 的 `app_module_flag_enabled`（服务端）共同实现，两侧口径必须一致。
_Avoid_: 权限判断（权限指 RLS 与 `app_is_admin`，是另一层）

**每日门禁 (Daily Gate)**:
情侣刮刮乐的前置条件流：当日先完成三餐打卡、再回答一道真心话，才可抽卡 / 刮开；今天已刮开则不再检查。

**铃铛通知 (Bell Notice)**:
写入 `feed_notifications` 的站内提醒，顶栏铃铛与实时 toast 消费它。可见性与**访问策略**同口径，重复由 `(recipient, type, post_id)` 唯一索引兜底。

**同在会话 (Together Session)**:
两人同时在线检测的会话状态机（idle / pending / accepted / rejected / expired），由登录位置与心跳驱动，过期会话由每日定时任务回落到 idle。
