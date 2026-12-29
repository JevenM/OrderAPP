-- ============================================================
-- 记住此设备：用已绑定的匿名 Supabase Auth 身份恢复业务登录态（0063，幂等）
-- 背景：勾选「记住此设备」后，60 分钟闲置自动退出只清业务登录态、
-- 保留 Supabase Auth 会话；回到登录页时调用本 RPC 免输入邀请码直接进入。
-- 客户端不长期保存明文邀请码；仅已通过 login_verify + bind_app_identity
-- 绑定过的 auth.uid() 能恢复，且退出登录会 signOut 撤销本机会话。
-- 前置：0052_auth_rls.sql（app_identities / bind_app_identity）
-- ============================================================

create or replace function public.resume_app_session()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  ident public.app_identities%rowtype;
  m public.members%rowtype;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false);
  end if;

  select * into ident from public.app_identities where auth_uid = auth.uid();
  if not found then
    return jsonb_build_object('ok', false);
  end if;

  if ident.role = 'me' then
    return jsonb_build_object('ok', true, 'role', 'me');
  end if;

  select * into m from public.members where id::text = ident.subject;
  if m.id is null then
    return jsonb_build_object('ok', false);
  end if;

  return jsonb_build_object(
    'ok', true,
    'role', 'her',
    'member_id', m.id,
    'member_name', m.name,
    'member_avatar', coalesce(m.avatar_url, ''),
    'member_gender', coalesce(m.gender, ''),
    'member_scratch_luck', coalesce(m.scratch_luck, '')
  );
end;
$$;

revoke all on function public.resume_app_session() from public, anon;
grant execute on function public.resume_app_session() to authenticated;
