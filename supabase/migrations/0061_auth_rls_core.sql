-- ============================================================
-- 认证核心收敛与登录加固（0061，幂等可重复执行）
-- 背景：0002/0006 的 anon_all_members / anon_all_app_settings 从未被 0052 收敛，
-- 持公开 anon key 的匿名调用者可读取明文邀请码与管理员口令哈希，甚至改写哈希取得管理员身份。
-- 本迁移：
--   1) 收敛 members / app_settings 的 RLS；
--   2) 撤销 bind_app_identity 的 anon 授权；
--   3) login_verify 兼容加盐 bcrypt 哈希并增加服务端失败次数限流；
--   4) set_app_impersonation 校验目标成员存在。
-- 前置：0052_auth_rls.sql（匿名 Supabase Auth + app_is_admin/app_current_subject）与 0055（app_pair_members）。
-- ============================================================

begin;

create extension if not exists pgcrypto with schema extensions;

-- ---------- 1) members / app_settings 收敛 ----------
alter table public.members enable row level security;
alter table public.app_settings enable row level security;

drop policy if exists "anon_all_members" on public.members;
drop policy if exists "auth_all_members" on public.members;
drop policy if exists app_scoped_members on public.members;
drop policy if exists app_scoped_members_read on public.members;
drop policy if exists app_scoped_members_admin_write on public.members;
drop policy if exists app_scoped_members_self_update on public.members;
-- 读：管理员或本对成员；成员邀请码不再对匿名开放
create policy app_scoped_members_read on public.members for select to authenticated
  using (public.app_is_admin() or public.app_in_pair(id::text));
-- 管理员可增删改任意成员
create policy app_scoped_members_admin_write on public.members for all to authenticated
  using (public.app_is_admin())
  with check (public.app_is_admin());
-- 成员本人可更新自己的昵称 / 头像 / 性别 / 活跃时间（否则在线状态与自改资料会失效）
create policy app_scoped_members_self_update on public.members for update to authenticated
  using (id::text = public.app_current_subject())
  with check (id::text = public.app_current_subject());

-- 成员自更新时禁止改邀请码、专属称呼与刮刮乐档位（这些只有管理员能改）
create or replace function public.app_guard_member_sensitive_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.app_is_admin() then
    return new;
  end if;
  if new.code is distinct from old.code
     or new.my_name is distinct from old.my_name
     or new.scratch_luck is distinct from old.scratch_luck then
    raise exception 'only admin can change member code / admin nickname / scratch luck';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_guard_member_sensitive_fields on public.members;
create trigger trg_guard_member_sensitive_fields before update on public.members
  for each row execute function public.app_guard_member_sensitive_fields();

drop policy if exists "anon_all_app_settings" on public.app_settings;
drop policy if exists "auth_all_app_settings" on public.app_settings;
drop policy if exists app_scoped_app_settings_read on public.app_settings;
drop policy if exists app_scoped_app_settings_write on public.app_settings;
-- 仅管理员可写；auth_* 密钥键不对普通登录成员暴露
create policy app_scoped_app_settings_read on public.app_settings for select to authenticated
  using (public.app_is_admin() or key not like 'auth_%');
create policy app_scoped_app_settings_write on public.app_settings for all to authenticated
  using (public.app_is_admin())
  with check (public.app_is_admin());

-- ---------- 2) 登录失败计数表（仅 SECURITY DEFINER 内部读写） ----------
create table if not exists public.login_attempts (
  bucket_key    text primary key,
  failed_count  integer not null default 0,
  window_start  timestamptz not null default now()
);
alter table public.login_attempts enable row level security;

-- ---------- 3) login_verify：加盐哈希兼容 + 服务端限流 ----------
create or replace function public.login_verify(p_input text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  input_hash text;
  admin_hash text;
  invite_hash text;
  member_row public.members%rowtype;
  client_key text;
  result jsonb := jsonb_build_object('ok', false);
begin
  -- 取客户端标识做简易限流；SQL Editor 直连时无请求头，退回 'local'
  begin
    client_key := coalesce(
      nullif(current_setting('request.headers', true), '')::jsonb->>'x-forwarded-for',
      'local'
    );
  exception when others then
    client_key := 'local';
  end;
  client_key := left(coalesce(client_key, 'local'), 64);

  if exists (
    select 1 from public.login_attempts
     where bucket_key = client_key
       and window_start > now() - interval '5 minutes'
       and failed_count >= 20
  ) then
    return jsonb_build_object('ok', false);
  end if;

  if nullif(trim(coalesce(p_input, '')), '') is null then
    return result;
  end if;

  input_hash := encode(extensions.digest(trim(p_input), 'sha256'), 'hex');
  select value into admin_hash from public.app_settings where key = 'auth_admin_hash' limit 1;
  -- 兼容旧的无盐 SHA-256；新口令可改用 extensions.crypt() 生成的 bcrypt 加盐哈希
  if admin_hash is not null and (
    (admin_hash like '$2%' and extensions.crypt(trim(p_input), admin_hash) = admin_hash)
    or input_hash = admin_hash
  ) then
    result := jsonb_build_object('ok', true, 'role', 'me');
  end if;

  if not coalesce((result->>'ok')::boolean, false) then
    select * into member_row
      from public.members
     where code = trim(p_input)
     order by created_at asc
     limit 1;
    if member_row.id is not null then
      result := jsonb_build_object(
        'ok', true,
        'role', 'her',
        'member_id', member_row.id,
        'member_name', member_row.name,
        'member_avatar', coalesce(member_row.avatar_url, ''),
        'member_gender', coalesce(member_row.gender, ''),
        'member_scratch_luck', coalesce(member_row.scratch_luck, '')
      );
    end if;
  end if;

  if not coalesce((result->>'ok')::boolean, false) then
    select value into invite_hash from public.app_settings where key = 'auth_invite_hash' limit 1;
    if invite_hash is not null and (
      (invite_hash like '$2%' and extensions.crypt(trim(p_input), invite_hash) = invite_hash)
      or input_hash = invite_hash
    ) then
      select * into member_row from public.members order by created_at asc limit 1;
      if member_row.id is null then
        insert into public.members(name, code) values ('她', trim(p_input)) returning * into member_row;
      end if;
      result := jsonb_build_object(
        'ok', true,
        'role', 'her',
        'member_id', member_row.id,
        'member_name', member_row.name,
        'member_avatar', coalesce(member_row.avatar_url, ''),
        'member_gender', coalesce(member_row.gender, ''),
        'member_scratch_luck', coalesce(member_row.scratch_luck, '')
      );
    end if;
  end if;

  if coalesce((result->>'ok')::boolean, false) then
    delete from public.login_attempts where bucket_key = client_key;
  else
    insert into public.login_attempts (bucket_key, failed_count, window_start)
    values (client_key, 1, now())
    on conflict (bucket_key) do update
      set failed_count = case
            when public.login_attempts.window_start > now() - interval '5 minutes'
              then public.login_attempts.failed_count + 1
            else 1 end,
          window_start = case
            when public.login_attempts.window_start > now() - interval '5 minutes'
              then public.login_attempts.window_start
            else now() end;
  end if;

  return result;
end;
$$;

revoke all on function public.login_verify(text) from public;
grant execute on function public.login_verify(text) to anon, authenticated;

-- ---------- 4) 身份绑定撤销 anon 授权，代看目标校验 ----------
revoke execute on function public.bind_app_identity(text) from anon;

create or replace function public.set_app_impersonation(p_member_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.app_is_admin() then
    raise exception 'only admin can impersonate';
  end if;
  if p_member_id is not null
     and not exists (select 1 from public.members where id::text = p_member_id) then
    raise exception 'target member not found';
  end if;
  insert into public.app_impersonations (auth_uid, target_member_id, expires_at)
  values (auth.uid(), p_member_id, now() + interval '12 hours')
  on conflict (auth_uid) do update
    set target_member_id = EXCLUDED.target_member_id, expires_at = EXCLUDED.expires_at;
end;
$$;

revoke all on function public.set_app_impersonation(text) FROM PUBLIC, anon;
grant execute on function public.set_app_impersonation(text) to authenticated;

-- ---------- 自检 ----------
-- select tablename, policyname, roles from pg_policies
--  where schemaname = 'public' and tablename in ('members','app_settings');
commit;
