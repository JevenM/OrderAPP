-- 同在检测邀请状态 / 登录位置轨迹 / 管理员单向可见配置（v2.3.0）
-- 执行位置：Supabase 控制台 SQL Editor。所有语句可重复执行。
--
-- 隐私与隔离说明：
--   1. 只在每次「真实登录」采一个点，不做连续追踪；event_key 保证刷新不重复。
--   2. 两张表都用排序复合主键 (member_a, member_b) 做情侣对隔离；
--      所有查询必须限定到当前对，禁止全表统计。
--   3. 与全站现有表一样，RLS 是 anon using(true)。
--      这是应用层隔离，不是数据库强制隔离；要强制需引入 Supabase Auth。
--   4. member_a / member_b 列让 realtime 的 belongsToPair 能过滤别对情侣的广播。

-- ---------------------------------------------------------------- 登录位置轨迹
-- 一对情侣、成员、日期可以有多条（每次登录一条），所以主键用 uuid 而不是 (owner_id, local_date)。
-- local_date 由客户端本地日期生成并落库：UTC 存储 + 客户端本地日期，避免 UTC+8 跨天归错日。
create table if not exists public.couple_login_locations (
  id          uuid primary key default gen_random_uuid(),
  member_a    uuid not null references public.members(id) on delete cascade,
  member_b    uuid not null references public.members(id) on delete cascade,
  owner_id    uuid not null references public.members(id) on delete cascade,
  local_date  date not null,
  latitude    double precision not null check (latitude between -90 and 90),
  longitude   double precision not null check (longitude between -180 and 180),
  accuracy    double precision not null default 0 check (accuracy >= 0),
  client_at   timestamptz not null,
  captured_at timestamptz not null default now(),
  event_key   text not null check (char_length(event_key) between 1 and 120),
  constraint couple_login_locations_ordered check (member_a < member_b),
  constraint couple_login_locations_owner_in_pair check (owner_id in (member_a, member_b))
);

-- 同一次登录重试/刷新只落一个点
create unique index if not exists couple_login_locations_event_uq
  on public.couple_login_locations (member_a, member_b, event_key);
-- 轨迹主查询：按情侣对 + 本地日期 + 时间排序
create index if not exists couple_login_locations_pair_date_idx
  on public.couple_login_locations (member_a, member_b, local_date, captured_at);
-- 单点查询与未来按 owner 清理
create index if not exists couple_login_locations_owner_date_idx
  on public.couple_login_locations (owner_id, local_date, captured_at);

alter table public.couple_login_locations enable row level security;
drop policy if exists couple_login_locations_read on public.couple_login_locations;
create policy couple_login_locations_read on public.couple_login_locations
  for select to anon, authenticated using (true);
drop policy if exists couple_login_locations_write on public.couple_login_locations;
create policy couple_login_locations_write on public.couple_login_locations
  for all to anon, authenticated using (true) with check (true);

-- ---------------------------------------------------------------- 单向可见 + 同在会话
-- 每对情侣一行。可见开关由管理员配置；together_* 由情侣双方点顶栏红心驱动。
-- 两类写入必须按列更新：管理员只碰 a_sees_b / b_sees_a，会话只碰 together_*，
-- 否则并发时会互相覆盖。
create table if not exists public.couple_location_visibility (
  member_a   uuid not null references public.members(id) on delete cascade,
  member_b   uuid not null references public.members(id) on delete cascade,
  a_sees_b   boolean not null default false,
  b_sees_a   boolean not null default false,
  together_state      text not null default 'idle'
                      check (together_state in ('idle', 'pending', 'accepted')),
  together_requester  uuid references public.members(id) on delete set null,
  together_expires_at timestamptz,
  together_updated_at timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (member_a, member_b),
  constraint couple_location_visibility_ordered check (member_a < member_b),
  constraint couple_location_visibility_requester_in_pair
    check (together_requester is null or together_requester in (member_a, member_b)),
  constraint couple_location_visibility_idle_requester
    check (together_state <> 'idle' or together_requester is null)
);

alter table public.couple_location_visibility enable row level security;
drop policy if exists couple_location_visibility_read on public.couple_location_visibility;
create policy couple_location_visibility_read on public.couple_location_visibility
  for select to anon, authenticated using (true);
drop policy if exists couple_location_visibility_write on public.couple_location_visibility;
create policy couple_location_visibility_write on public.couple_location_visibility
  for all to anon, authenticated using (true) with check (true);

-- ---------------------------------------------------------------- realtime 推送
-- 新登录点要实时出现在轨迹页；邀请状态要实时让对方的红心变红跳动。
-- replica identity full 是 UPDATE/DELETE 事件带完整旧行的前提（参见 0025）。
alter table public.couple_login_locations replica identity full;
alter table public.couple_location_visibility replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.couple_login_locations;
exception when duplicate_object then null; when undefined_object then null;
end $$;
do $$ begin
  alter publication supabase_realtime add table public.couple_location_visibility;
exception when duplicate_object then null; when undefined_object then null;
end $$;
