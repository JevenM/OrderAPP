-- 修复通知去重被 RLS 过滤的问题。
-- 0055 把 feed_notifications 的 SELECT 收敛为「只能读自己收件箱」，这是正确的隐私保护；
-- 但接力画画 / 拼图轮次提醒、按 post_id 批量通知在写库前要去重查询对方收件箱，
-- 直接 SELECT 会被 RLS 隐藏，导致每次都重复插入通知。
-- 这里用 SECURITY DEFINER RPC 做受控查重：只查调用者有写给权限的收件人，
-- 不把对方收件箱内容暴露给普通 SELECT。

create or replace function public.app_feed_notice_find(
  p_recipient text,
  p_type text,
  p_post_id text default null,
  p_unread_only boolean default false
) returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id
  from public.feed_notifications
  where recipient = p_recipient
    and type = p_type
    and (p_post_id is null or post_id is not distinct from p_post_id)
    and (not p_unread_only or read_at is null)
    and (
      public.app_is_admin()
      or p_recipient = public.app_current_subject()
      or p_recipient = 'me'
      or public.app_in_pair(p_recipient)
    )
  order by created_at desc
  limit 1
$$;

create or replace function public.app_feed_notice_recipients(
  p_recipients text[],
  p_type text,
  p_post_id text
) returns text[]
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(array_agg(distinct recipient), '{}'::text[])
  from public.feed_notifications
  where recipient = any (p_recipients)
    and type = p_type
    and post_id is not distinct from p_post_id
    and (
      public.app_is_admin()
      or recipient = public.app_current_subject()
      or recipient = 'me'
      or public.app_in_pair(recipient)
    )
$$;

revoke all on function public.app_feed_notice_find(text, text, text, boolean) from public, anon;
revoke all on function public.app_feed_notice_recipients(text[], text, text) from public, anon;
grant execute on function public.app_feed_notice_find(text, text, text, boolean) to authenticated;
grant execute on function public.app_feed_notice_recipients(text[], text, text) to authenticated;

-- 表权限保持不变：读仍只能读自己收件箱，写仍只能写给管理员或本对成员。
