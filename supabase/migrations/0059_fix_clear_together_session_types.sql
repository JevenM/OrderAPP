-- 修复定时任务清理同在会话时的 42883。
-- 0051 里 clear_together_session 的入参是 text，但 member_a / member_b 是 uuid 列；
-- 函数体直接拿 text 和 uuid 比较，调用时才会报 operator does not exist / 42883。
-- 这里把入参显式转成 uuid 后再比较，保持对外签名不变，定时任务无需改参数。
create or replace function public.clear_together_session(p_a text, p_b text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a uuid;
  b uuid;
begin
  a := least(p_a::uuid, p_b::uuid);
  b := greatest(p_a::uuid, p_b::uuid);

  update public.couple_location_visibility
     set together_state = 'idle',
         together_requester = null,
         together_expires_at = null
   where member_a = a
     and member_b = b;
end;
$$;

revoke all on function public.clear_together_session(text, text)
  from public, anon;

grant execute on function public.clear_together_session(text, text)
  to service_role;