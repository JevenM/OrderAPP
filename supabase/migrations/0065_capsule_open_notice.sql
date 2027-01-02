-- 时光胶囊到约定日开封铃铛通知：原子去重 + 模块开关过滤
-- 写信时不通知；到 openAt 当天由北京零点定时任务（或登录补推）写入铃铛。
-- 与 0064 共用 feed_notifications 表，用 post_id = 胶囊 id + type = 'capsule-open' 去重。

create unique index if not exists feed_notifications_capsule_open_unique_idx
  on public.feed_notifications (recipient, type, post_id)
  where type = 'capsule-open' and post_id is not null;

create or replace function public.insert_capsule_open_notice(
  p_recipients text[],
  p_post_id text,
  p_title text,
  p_body text
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inserted integer;
begin
  insert into public.feed_notifications (recipient, sender_name, type, post_id, title, body)
  select r, '时光胶囊', 'capsule-open', p_post_id, p_title, p_body
    from unnest(p_recipients) as r
   -- 服务端 service_role 可直接写；普通客户端只能写自己或本对情侣收件箱，防越权刷消息
   where (
     auth.role() = 'service_role'
     or public.app_is_admin()
     or r = public.app_current_subject()
     or public.app_in_pair(r)
   )
   -- 管理员关闭了「时光胶囊」模块时不产生铃铛通知
   and public.app_module_flag_enabled('capsule', r)
  on conflict (recipient, type, post_id)
     where type = 'capsule-open' and post_id is not null
     do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function public.insert_capsule_open_notice(text[], text, text, text) from public, anon;
grant execute on function public.insert_capsule_open_notice(text[], text, text, text) to authenticated, service_role;
