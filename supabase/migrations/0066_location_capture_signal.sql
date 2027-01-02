-- 位置轨迹「按需定位」信号：查看方（如 A）打开轨迹页或点刷新时，通知被查看方（B）的设备立即采一次点。
-- 被查看方设备仍按「对方被授权看我」门控自行调用定位；查看方 A 端本身从不因此触发定位。
-- 唯一信号字段 capture_requested_at 随 realtime / 轮询同步到情侣对双方。

alter table public.couple_location_visibility
  add column if not exists capture_requested_at timestamptz;

create or replace function public.request_pair_location_capture(p_viewer text, p_owner text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_updated integer;
begin
  -- 只有本人（或其管理员）能代为请求位置采集；且必须是已开启「viewer 可看 owner」的方向
  if not (
    auth.role() = 'service_role'
    or public.app_is_admin()
    or p_viewer = public.app_current_subject()
  ) then
    return false;
  end if;

  update public.couple_location_visibility
     set capture_requested_at = now()
   where member_a::text = least(p_viewer, p_owner)
     and member_b::text = greatest(p_viewer, p_owner)
     and (
       (p_viewer = member_a::text and a_sees_b)
       or (p_viewer = member_b::text and b_sees_a)
     )
     -- 30 秒内重复请求合并，避免频繁切换页面导致对方反复弹定位调用
     and (capture_requested_at is null or capture_requested_at < now() - interval '30 seconds');

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

revoke all on function public.request_pair_location_capture(text, text) from public, anon;
grant execute on function public.request_pair_location_capture(text, text) to authenticated, service_role;
