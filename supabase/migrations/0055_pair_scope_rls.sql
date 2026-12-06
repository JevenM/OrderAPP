-- ============================================================
-- 修复：情侣之间互相看不到打卡 / 收不到提醒（0055）
-- 用法：Supabase 控制台 → SQL Editor → 粘贴执行（可重复执行）
--
-- 背景（0052 的问题）：
--   meals / posts / orders 的策略只放行「member_id = 我自己」的行，
--   feed_notifications 的写入也只允许「recipient = 我自己」。
--   于是：
--     ① A 看不到 B 的三餐、动态与订单（情侣页「TA 的打卡」永远空、饭圈看不到对方）；
--     ② B 做完饭打卡，客户端给 A 写通知时被 WITH CHECK 拒绝，
--        而客户端是 catch 静默的 → A 永远收不到任何提醒（不只是三餐，所有互动提醒都失效）。
--   A 的爱心树 / 三餐报告 / 温度计 / 积分 / 年度回顾都按「情侣对两人」查询，
--   被 RLS 砍掉一半后统计自然全错。
--
-- 本迁移把范围从「单个成员」改成「当前情侣对（我 + 我的伴侣）」：
--   · 真实成员的行：member_id 落在本对成员集合内即可读写；
--   · member_id 为空的行：管理员（'me'）没有 members 记录，他的三餐 / 订单 / 动态归属为空，
--     这类行按「共同内容」处理，登录成员都可读（与 0052 之前的行为一致）；
--   · 通知：可以写给本对的任一人，以及管理员收件箱 'me'。
-- 管理员（app_is_admin）依旧全量可见，管理端不受影响。
-- ============================================================

begin;

-- 当前登录者所属情侣对的成员 id 集合（含自己；代看时用被代看的成员）
create or replace function public.app_pair_members()
returns text[]
language sql
stable
security definer
set search_path = public
as $$
  with me as (
    select coalesce(
      (select ai.target_member_id
         from public.app_impersonations ai
        where ai.auth_uid = auth.uid()
          and ai.target_member_id is not null
          and (ai.expires_at is null or ai.expires_at > now())),
      (select i.subject from public.app_identities i where i.auth_uid = auth.uid())
    ) as subject
  )
  select coalesce(array_agg(distinct x), array[]::text[])
  from (
    select m.subject as x from me m where m.subject is not null
    union
    select case when f.requester_id::text = m.subject then f.addressee_id::text
                else f.requester_id::text end
      from public.friendships f, me m
     where m.subject is not null
       and f.status = 'accepted'
       and (f.requester_id::text = m.subject or f.addressee_id::text = m.subject)
  ) t;
$$;

-- 给策略用的谓词：这个成员是不是「我的伴侣或我自己」
create or replace function public.app_in_pair(p_member text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_member is not null and p_member = any (public.app_pair_members());
$$;

revoke all on function public.app_pair_members() from public, anon;
revoke all on function public.app_in_pair(text) from public, anon;
grant execute on function public.app_pair_members() to authenticated;
grant execute on function public.app_in_pair(text) to authenticated;

-- ---------- 三餐 ----------
drop policy if exists app_scoped_meals on public.meals;
create policy app_scoped_meals on public.meals for all to authenticated
  using (
    public.app_is_admin()
    or member_id is null
    or public.app_in_pair(member_id::text)
  )
  with check (
    public.app_is_admin()
    or member_id is null
    or public.app_in_pair(member_id::text)
  );

-- ---------- 订单 ----------
drop policy if exists app_scoped_orders on public.orders;
create policy app_scoped_orders on public.orders for all to authenticated
  using (
    public.app_is_admin()
    or member_id is null
    or public.app_in_pair(member_id::text)
  )
  with check (
    public.app_is_admin()
    or member_id is null
    or public.app_in_pair(member_id::text)
  );

-- ---------- 饭圈动态 ----------
-- 除了本对成员，还要放行「管理员发的无归属动态」（author = 'me' 且 member_id 为空），
-- 也就是管理端页面上大家都能看到的那些内容。
drop policy if exists app_scoped_posts on public.posts;
create policy app_scoped_posts on public.posts for all to authenticated
  using (
    public.app_is_admin()
    or (member_id is null and author = 'me')
    or public.app_in_pair(member_id::text)
  )
  with check (
    public.app_is_admin()
    or member_id is null
    or public.app_in_pair(member_id::text)
  );

-- ---------- 消息提醒 ----------
-- 读：只能读自己收件箱（对方收件箱里的东西不该被看到，管理员除外）
-- 写：可以写给本对任一人，或管理员收件箱 'me'
drop policy if exists app_scoped_feed_notifications on public.feed_notifications;
create policy app_scoped_feed_notifications on public.feed_notifications for all to authenticated
  using (
    public.app_is_admin()
    or recipient = public.app_current_subject()
  )
  with check (
    public.app_is_admin()
    or recipient = 'me'
    or public.app_in_pair(recipient)
  );

-- 历史数据修正：管理员在三餐页打卡时写的动态，作者被错误写成 'her'，
-- 会让成员端的饭圈按「谁的动态」判定时把它当成别人的内容而过滤掉。
-- 无归属的三餐动态只可能来自管理员，统一改成 author = 'me'。
update public.posts
   set author = 'me'
 where member_id is null
   and author = 'her'
   and meal_slot is not null;

-- ---------- 实时推送 ----------
-- meals / posts / orders 一直没加入 realtime publication：
-- 订阅了也收不到推送，只能等 30~60 秒轮询，
-- 表现就是「对方打完卡，我这边要愣一会儿才更新，也没有即时提醒」。
-- 加了 RLS 之后 realtime 会按订阅者的权限过滤，别对情侣的行不会推过来。
do $$
declare t text;
begin
  for t in select unnest(array['meals', 'posts', 'orders']) loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then
      null; -- 已经加过就忽略
    end;
  end loop;
end $$;

commit;

-- ---------- 自检 ----------
-- 以成员身份登录后，这两条应能查到对方的数据（管理员身份则始终全量）：
-- select owner_check.* from (
--   select count(*) as pair_members from public.app_pair_members()
-- ) owner_check;
