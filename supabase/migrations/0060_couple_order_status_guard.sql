-- ============================================================
-- 情侣对接单：服务端状态推进约束（可选加固，0060）
-- 用法：Supabase 控制台 → SQL Editor → 粘贴执行（可重复执行）
--
-- 背景：0055 已放开情侣对读写本对订单，使 A 点的单能被 B 接单/制作/完成、
-- B 点的单能被 A 接单/制作/完成。但仅靠 RLS，情侣也能改「自己下的单」的状态
-- 或一步跳到已完成。前端 OrdersPage 已限制只能按流程单步推进「对方点的单」，
-- 本迁移在数据库层补上同等约束，防止绕过前端直接改状态。
--
-- 影响范围：
--   · 管理员（app_is_admin）完全不受限，管理端任意改状态 / 取消都正常；
--   · 不改状态的更新（编辑菜品 / 备注 / 期望时间）放行；
--   · 情侣成员只能推进「对方下的单」，且必须按
--     pending → accepted → cooking → done 依次单步推进；
--   · 删除订单、同步就餐记录等不受影响。
-- ============================================================

begin;

create or replace function public.app_guard_couple_order_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- 管理员全量放行
  if public.app_is_admin() then
    return new;
  end if;

  -- 状态未变化（编辑菜品 / 备注 / 期望时间）放行
  if new.status is not distinct from old.status then
    return new;
  end if;

  -- 管理员归属订单（member_id 为空）不允许普通成员改状态
  if old.member_id is null then
    raise exception '无权修改该订单状态';
  end if;

  -- 只能推进「对方点的单」，不能改自己点的单
  if old.member_id::text = public.app_current_subject() then
    raise exception '只能推进对方点的单，不能修改自己点的单状态';
  end if;

  -- 必须是本对成员
  if not public.app_in_pair(old.member_id::text) then
    raise exception '无权操作该订单';
  end if;

  -- 必须按流程单步推进
  if not (
    (old.status = 'pending' and new.status = 'accepted') or
    (old.status = 'accepted' and new.status = 'cooking') or
    (old.status = 'cooking' and new.status = 'done')
  ) then
    raise exception '订单状态只能按 待接单→已接单→制作中→已完成 依次推进';
  end if;

  return new;
end;
$$;

revoke all on function public.app_guard_couple_order_status() from public, anon;
grant execute on function public.app_guard_couple_order_status() to authenticated;

drop trigger if exists trg_guard_couple_order_status on public.orders;
create trigger trg_guard_couple_order_status
  before update on public.orders
  for each row execute function public.app_guard_couple_order_status();

commit;
