-- 修复同在检测：双方都点红心后一直卡在等待定位、看不到距离。
-- 0052 把 together_locations 收敛成「只能读自己的行」，但距离计算必须同时读到对方那一格短时位置。
-- 这里拆开读写权限：情侣对双方都能读彼此的同在位置，写入 / 删除仍只能操作自己的行。

begin;

drop policy if exists app_scoped_together_locations on public.together_locations;
drop policy if exists together_locations_pair_read on public.together_locations;
drop policy if exists together_locations_owner_insert on public.together_locations;
drop policy if exists together_locations_owner_update on public.together_locations;
drop policy if exists together_locations_owner_delete on public.together_locations;

-- 读：当前成员、已接受的好友（情侣对）以及管理员可见；第三方看不到。
create policy together_locations_pair_read on public.together_locations
  for select to authenticated
  using (
    public.app_is_admin()
    or member_id::text = any (public.app_pair_members())
  );

-- 写：只能写自己的那一行，避免替对方上传 / 删除位置。
create policy together_locations_owner_insert on public.together_locations
  for insert to authenticated
  with check (
    public.app_is_admin()
    or member_id::text = public.app_current_subject()
  );

create policy together_locations_owner_update on public.together_locations
  for update to authenticated
  using (
    public.app_is_admin()
    or member_id::text = public.app_current_subject()
  )
  with check (
    public.app_is_admin()
    or member_id::text = public.app_current_subject()
  );

create policy together_locations_owner_delete on public.together_locations
  for delete to authenticated
  using (
    public.app_is_admin()
    or member_id::text = public.app_current_subject()
  );

commit;

-- 自检：以成员身份登录后，双方都应能查到彼此的 together_locations 行；
-- 尝试插入 / 删除对方 member_id 的行应被拒绝。
