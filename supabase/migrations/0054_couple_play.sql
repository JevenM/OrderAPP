-- 情侣玩法三件套（v2.5.0）：接力画画 / 拼图接力 / 爱的积分小卖部
-- 设计原则：数据量越小越好。
--   · 画画只存矢量笔画（坐标量化成 0-999 整数），不存图片，一局几十 KB 上限；
--   · 拼图只存「已归位的碎片编号」，图片走已有 meal-photos bucket 压缩上传；
--   · 积分每天只结算一次，流水按 (pair, kind, day) 唯一，天然幂等。
-- 所有语句可重复执行。执行位置：Supabase 控制台 SQL Editor。

-- ---------------------------------------------------------------- 接力画画
-- 一对情侣一块画布（一行）。轮次用 turn_owner + rev 乐观锁：
-- 提交时带 rev，撞车（对方刚好交棒）更新 0 行，前端重拉即可。
create table if not exists public.couple_doodles (
  member_a    uuid not null references public.members(id) on delete cascade,
  member_b    uuid not null references public.members(id) on delete cascade,
  strokes     jsonb not null default '[]'::jsonb,
  turn_owner  uuid not null references public.members(id) on delete cascade,
  rev         integer not null default 0,
  started_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (member_a, member_b),
  constraint couple_doodles_ordered       check (member_a < member_b),
  constraint couple_doodles_strokes_array check (jsonb_typeof(strokes) = 'array'),
  -- 上限 48 笔（16 轮 × 3 笔）：防止 jsonb 无限膨胀
  constraint couple_doodles_strokes_len   check (jsonb_array_length(strokes) <= 48)
);

-- ---------------------------------------------------------------- 拼图接力
-- 同样一对情侣一行。「已归位」只存编号数组，碎片顺序由前端按图片地址做确定性洗牌，
-- 两端算出来的顺序天然一致，不用额外存。
create table if not exists public.couple_puzzles (
  member_a     uuid not null references public.members(id) on delete cascade,
  member_b     uuid not null references public.members(id) on delete cascade,
  photo_url    text not null,
  cols         smallint not null default 3,
  rows         smallint not null default 4,
  placed       jsonb not null default '[]'::jsonb,
  turn_owner   uuid not null references public.members(id) on delete cascade,
  rev          integer not null default 0,
  completed_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  primary key (member_a, member_b),
  constraint couple_puzzles_ordered       check (member_a < member_b),
  constraint couple_puzzles_placed_array  check (jsonb_typeof(placed) = 'array'),
  constraint couple_puzzles_grid          check (cols between 2 and 5 and rows between 2 and 6),
  -- 最多 30 块，和 5×6 的上限对齐
  constraint couple_puzzles_placed_len    check (jsonb_array_length(placed) <= 30)
);

-- ---------------------------------------------------------------- 积分钱包
-- 一对情侣共用一个账户（不是各人各算）：一起赚、一起花，才像「小卖部」。
-- settled_on 记住「今天已经结算过」，是每日结算只跑一次的开关。
create table if not exists public.couple_points (
  member_a     uuid not null references public.members(id) on delete cascade,
  member_b     uuid not null references public.members(id) on delete cascade,
  balance      numeric(12, 0) not null default 0 check (balance >= 0),
  total_earned numeric(12, 0) not null default 0,
  settled_on   date,
  updated_at   timestamptz not null default now(),
  primary key (member_a, member_b),
  constraint couple_points_ordered check (member_a < member_b)
);

-- ---------------------------------------------------------------- 积分流水
-- 一天一条汇总（kind='daily'）：不按每顿饭逐条记，避免一天几十行。
-- 兑换是 kind='spend'（负数），拒绝退款是 kind='refund'。
-- (pair, kind, day) 唯一 → 并发打开小卖部也不会重复加钱。
create table if not exists public.couple_point_logs (
  id         uuid primary key default gen_random_uuid(),
  member_a   uuid not null references public.members(id) on delete cascade,
  member_b   uuid not null references public.members(id) on delete cascade,
  kind       text not null check (kind in ('daily', 'spend', 'refund')),
  delta      numeric(12, 0) not null,
  reason     text not null default '',
  day        date not null,
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint couple_point_logs_ordered check (member_a < member_b)
);

create unique index if not exists couple_point_logs_daily_uniq
  on public.couple_point_logs (member_a, member_b, kind, day)
  where kind = 'daily';
create index if not exists couple_point_logs_recent_idx
  on public.couple_point_logs (member_a, member_b, created_at desc);

-- ---------------------------------------------------------------- 兑换单
-- 商品不单独建表：内置模板写在前端常量里，自定义商品直接把标题/价格快照进订单。
-- 状态：pending（等对方接单）→ accepted（对方接了）→ done（做完了）；rejected 退积分。
create table if not exists public.couple_point_orders (
  id         uuid primary key default gen_random_uuid(),
  member_a   uuid not null references public.members(id) on delete cascade,
  member_b   uuid not null references public.members(id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 40),
  emoji      text not null default '🎁',
  cost       numeric(12, 0) not null check (cost > 0),
  status     text not null default 'pending'
             check (status in ('pending', 'accepted', 'done', 'rejected')),
  note       text not null default '',
  created_by uuid references public.members(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint couple_point_orders_ordered check (member_a < member_b)
);

create index if not exists couple_point_orders_pair_idx
  on public.couple_point_orders (member_a, member_b, created_at desc);

-- ---------------------------------------------------------------- RLS
-- 与 0049 保持一致：anon/authenticated 全放开，隔离在应用层按 pair 过滤。
-- （0052 的 Auth RLS 只覆盖 8 张关键表，这里沿用现有约定。）
do $$
declare t text;
begin
  foreach t in array array['couple_doodles', 'couple_puzzles', 'couple_points', 'couple_point_logs', 'couple_point_orders']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to anon, authenticated using (true)', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_write', t);
    execute format('create policy %I on public.%I for all to anon, authenticated using (true) with check (true)', t || '_write', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- realtime
-- 交棒 / 归位 / 接单都要立刻让对方看到；订阅按表广播，成本很低。
alter table public.couple_doodles replica identity full;
alter table public.couple_puzzles replica identity full;
alter table public.couple_point_logs replica identity full;
alter table public.couple_point_orders replica identity full;

do $$ begin
  alter publication supabase_realtime add table public.couple_doodles;
exception when duplicate_object then null; when undefined_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.couple_puzzles;
exception when duplicate_object then null; when undefined_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.couple_point_logs;
exception when duplicate_object then null; when undefined_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.couple_point_orders;
exception when duplicate_object then null; when undefined_object then null;
end $$;
