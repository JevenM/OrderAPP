-- 三餐周期报告通知：按模块开关过滤 + 数据库级幂等去重
-- 1) module_flags 关闭后不再写入铃铛；年报同时受 review 开关控制
-- 2) (recipient, type, post_id) 部分唯一索引，保证定时任务失败重跑 / 并发不会重复插入

-- 清理历史重复（按收件人 + 周期业务键保留最新一条）
with duplicates as (
  select id,
         row_number() over (
           partition by recipient, type, post_id
           order by created_at desc, id desc
         ) as row_no
  from public.feed_notifications
  where type = 'meal-report' and post_id is not null
)
delete from public.feed_notifications
where id in (select id from duplicates where row_no > 1);

create unique index if not exists feed_notifications_meal_report_unique_idx
  on public.feed_notifications (recipient, type, post_id)
  where type = 'meal-report' and post_id is not null;

-- 与前端 store/moduleFlags.tsx 同口径：成员单独配置 > 全局默认 > 开放
create or replace function public.app_module_flag_enabled(p_key text, p_member_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select f.enabled from public.app_module_flags f
      where f.key = p_key and f.member_id::text = p_member_id),
    (select f.enabled from public.app_module_flags f
      where f.key = p_key and f.member_id is null),
    true
  );
$$;

drop function if exists public.insert_meal_report_notice(text[], text, text, text);

create or replace function public.insert_meal_report_notice(
  p_recipients text[],
  p_post_id text,
  p_title text,
  p_body text,
  p_kind text default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_kind text := coalesce(p_kind, split_part(p_post_id, ':', 2));
  v_inserted integer;
begin
  insert into public.feed_notifications (recipient, sender_name, type, post_id, title, body)
  select r, '点菜小屋', 'meal-report', p_post_id, p_title, p_body
    from unnest(p_recipients) as r
   where public.app_module_flag_enabled('mealReport', r)
     and (v_kind <> 'year' or public.app_module_flag_enabled('review', r))
  on conflict (recipient, type, post_id)
     where type = 'meal-report' and post_id is not null
     do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.app_module_flag_enabled(text, text) from anon, authenticated;
revoke all on function public.insert_meal_report_notice(text[], text, text, text, text) from anon, authenticated;
grant execute on function public.app_module_flag_enabled(text, text) to service_role;
grant execute on function public.insert_meal_report_notice(text[], text, text, text, text) to service_role;
