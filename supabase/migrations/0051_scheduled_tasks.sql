-- 服务端定时任务依赖的 RPC（供 scheduled-tasks Edge Function 使用）
-- 用 security definer 仅限 service_role 调用，普通 anon 不能直接改会话/插通知。

create or replace function public.clear_together_session(p_a text, p_b text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.couple_location_visibility
     set together_state = 'idle',
         together_requester = null,
         together_expires_at = null
   where member_a = least(p_a, p_b)
     and member_b = greatest(p_a, p_b)
     and together_expires_at is not null
     and together_expires_at < now();
end;
$$;

create or replace function public.insert_meal_report_notice(
  p_recipients text[],
  p_post_id text,
  p_title text,
  p_body text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.feed_notifications (recipient, sender_name, type, post_id, title, body)
  select r, '点菜小屋', 'meal-report', p_post_id, p_title, p_body
    from unnest(p_recipients) as r
   where not exists (
     select 1 from public.feed_notifications n
      where n.recipient = r and n.type = 'meal-report' and n.post_id = p_post_id
   );
end;
$$;

create index if not exists feed_notifications_post_id_idx
  on public.feed_notifications (post_id);

revoke all on function public.clear_together_session(text, text) from anon, authenticated;
revoke all on function public.insert_meal_report_notice(text[], text, text, text) from anon, authenticated;
grant execute on function public.clear_together_session(text, text) to service_role;
grant execute on function public.insert_meal_report_notice(text[], text, text, text) to service_role;
