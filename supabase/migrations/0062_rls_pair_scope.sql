-- ============================================================
-- 历史 RLS 全量收敛：按情侣对/成员隔离 + Storage 限额（0062，幂等）
-- 前置：0052_auth_rls.sql、0055_pair_scope_rls.sql、0061_auth_rls_core.sql
--
-- 分三步在同一事务内完成（避免中间态权限真空）：
--   1) 停掉全部残留的 anon / public 读策略（含 anon 写）；
--   2) 按表结构重建 authenticated 策略：情侣对表用 (member_a, member_b)，
--      单成员表用 member_id / actor_id，全局表只读放开登录用户、写仅管理员；
--   3) 收紧两个 Storage bucket 的大小与 MIME 白名单，策略只给 authenticated。
-- 管理员（app_is_admin）始终保留全量可见；普通成员仅限自己与已绑定伴侣。
-- ============================================================

begin;

-- ---------- 1) 停掉残留 anon / public 策略 ----------
do $do$
declare r record;
begin
  for r in
    select tablename, policyname
      from pg_policies
     where schemaname = 'public'
       and ('anon' = any(roles) or 'public' = any(roles))
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;

  for r in
    select policyname
      from pg_policies
     where schemaname = 'storage'
       and tablename = 'objects'
       and ('anon' = any(roles) or 'public' = any(roles))
       and (
         coalesce(qual::text, '') like '%meal-photos%'
         or coalesce(qual::text, '') like '%avatars%'
         or coalesce(with_check::text, '') like '%meal-photos%'
         or coalesce(with_check::text, '') like '%avatars%'
       )
  loop
    execute format('drop policy if exists %I on storage.objects', r.policyname);
  end loop;
end
$do$;

-- ---------- 2) 按情侣对双列收敛（36 张 couple_* 表） ----------
do $do$
declare t text;
begin
  for t in select unnest(array[
    'couple_wishes', 'couple_events', 'couple_quiz', 'couple_quiz_history',
    'couple_quiz_pair_questions', 'couple_truth_dare', 'couple_board_games',
    'couple_board_game_history', 'couple_mines', 'couple_mines_history',
    'couple_wufu', 'couple_wufu_history', 'couple_gomoku', 'couple_gomoku_history',
    'couple_watermelon_scores', 'couple_watermelon_logs', 'couple_dice_games',
    'couple_dice_history', 'couple_countdown', 'couple_scratch',
    'couple_truth_prompts', 'couple_dare_prompts', 'couple_wedding',
    'couple_game_scores', 'couple_game_passes', 'couple_game_progress',
    'couple_tank', 'couple_tank_history', 'couple_snake_best',
    'couple_dish_ratings', 'couple_goals', 'couple_doodles', 'couple_puzzles',
    'couple_points', 'couple_point_logs', 'couple_point_orders'
  ]) loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists app_scoped_%I on public.%I', 'app_scoped_' || t, t);
    execute format($sql$
      create policy %1$I on public.%2$I for all to authenticated
      using (
        public.app_is_admin()
        or public.app_in_pair(member_a::text)
        or public.app_in_pair(member_b::text)
      )
      with check (
        public.app_is_admin()
        or public.app_in_pair(member_a::text)
        or public.app_in_pair(member_b::text)
      )
    $sql$, 'app_scoped_' || t, t);
  end loop;
end
$do$;

-- ---------- 单成员列的表 ----------
do $do$
declare t text;
begin
  for t in select unnest(array['dish_requests', 'post_likes', 'post_comments']) loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists app_scoped_%I on public.%I', 'app_scoped_' || t, t);
    execute format($sql$
      create policy %1$I on public.%2$I for all to authenticated
      using (
        public.app_is_admin()
        or member_id is null
        or public.app_in_pair(member_id::text)
      )
      with check (
        public.app_is_admin()
        or member_id is null
        or public.app_in_pair(member_id::text)
      )
    $sql$, 'app_scoped_' || t, t);
  end loop;
end
$do$;

-- 模块开关：全局配置行（member_id 为空）本对可读，写入仅管理员
alter table public.app_module_flags enable row level security;
drop policy if exists app_scoped_app_module_flags on public.app_module_flags;
drop policy if exists app_scoped_app_module_flags_read on public.app_module_flags;
drop policy if exists app_scoped_app_module_flags_write on public.app_module_flags;
create policy app_scoped_app_module_flags_read on public.app_module_flags for select to authenticated
  using (
    public.app_is_admin()
    or member_id is null
    or public.app_in_pair(member_id::text)
  );
create policy app_scoped_app_module_flags_write on public.app_module_flags for all to authenticated
  using (public.app_is_admin())
  with check (public.app_is_admin());

-- 活动日志：actor_id 为 text（管理员为 'admin'，成员为 members.id 文本）
alter table public.user_activity_logs enable row level security;
drop policy if exists app_scoped_user_activity_logs on public.user_activity_logs;
create policy app_scoped_user_activity_logs on public.user_activity_logs for all to authenticated
  using (
    public.app_is_admin()
    or actor_id = 'admin'
    or public.app_in_pair(actor_id)
  )
  with check (
    public.app_is_admin()
    or actor_id = 'admin'
    or public.app_in_pair(actor_id)
  );

-- 情侣消息：sender_id / receiver_id
alter table public.couple_messages enable row level security;
drop policy if exists app_scoped_couple_messages on public.couple_messages;
create policy app_scoped_couple_messages on public.couple_messages for all to authenticated
  using (
    public.app_is_admin()
    or public.app_in_pair(sender_id::text)
    or public.app_in_pair(receiver_id::text)
  )
  with check (
    public.app_is_admin()
    or public.app_in_pair(sender_id::text)
  );

-- 订单条目：经 orders.member_id 归属
alter table public.order_items enable row level security;
drop policy if exists app_scoped_order_items on public.order_items;
create policy app_scoped_order_items on public.order_items for all to authenticated
  using (
    public.app_is_admin()
    or exists (
      select 1 from public.orders o
       where o.id = order_items.order_id
         and (o.member_id is null or public.app_in_pair(o.member_id::text))
    )
  )
  with check (
    public.app_is_admin()
    or exists (
      select 1 from public.orders o
       where o.id = order_items.order_id
         and (o.member_id is null or public.app_in_pair(o.member_id::text))
    )
  );

-- 全局共享表：登录用户可读，写仅管理员
do $do$
declare t text;
begin
  for t in select unnest(array['dishes', 'couple_quiz_questions', 'couple_quiz_bank_state']) loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists app_scoped_%I_read on public.%I', 'app_scoped_' || t, t);
    execute format('drop policy if exists app_scoped_%I_write on public.%I', 'app_scoped_' || t, t);
    execute format($sql$
      create policy %1$I on public.%2$I for select to authenticated using (true)
    $sql$, 'app_scoped_' || t || '_read', t);
    execute format($sql$
      create policy %1$I on public.%2$I for all to authenticated
      using (public.app_is_admin()) with check (public.app_is_admin())
    $sql$, 'app_scoped_' || t || '_write', t);
  end loop;
end
$do$;

-- ---------- 3) Storage 限额与策略 ----------
update storage.buckets
   set file_size_limit = 2097152,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
 where id = 'meal-photos';

drop policy if exists app_scoped_meal_photos_read on storage.objects;
drop policy if exists app_scoped_meal_photos_write on storage.objects;
create policy app_scoped_meal_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'meal-photos');
create policy app_scoped_meal_photos_write on storage.objects for all to authenticated
  using (bucket_id = 'meal-photos')
  with check (bucket_id = 'meal-photos');

drop policy if exists app_scoped_avatars_read on storage.objects;
drop policy if exists app_scoped_avatars_write on storage.objects;
create policy app_scoped_avatars_read on storage.objects for select to authenticated
  using (bucket_id = 'avatars');
create policy app_scoped_avatars_write on storage.objects for all to authenticated
  using (bucket_id = 'avatars')
  with check (bucket_id = 'avatars');

-- ---------- 自检 ----------
-- 残留 anon/public 策略应为 0（系统表除外）：
-- select schemaname, tablename, policyname from pg_policies
--  where schemaname in ('public','storage')
--    and ('anon' = any(roles) or 'public' = any(roles));
commit;
