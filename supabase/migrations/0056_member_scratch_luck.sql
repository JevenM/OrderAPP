-- 刮刮乐概率档位：跟随成员 ID（永久不变），与可随时修改的昵称彻底解耦。
-- 档位只存 high / low / null，具体概率由前端 SCRATCH_ODDS_BY_LUCK 配置，
-- 改概率只需改前端配置，不用再动数据库表或迁移。
alter table public.members
  add column if not exists scratch_luck text check (scratch_luck in ('high', 'low'));

comment on column public.members.scratch_luck is
  '刮刮乐出票概率档位：high=高中奖率，low=低中奖率，null=默认；按成员 ID 永久绑定，改昵称不影响';

-- 同步重写 login_verify：在 0053 的 gender 基础上带出 scratch_luck，
-- 登录后不用额外接口即可确定出票概率档位。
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
begin
  if nullif(trim(coalesce(p_input, '')), '') is null then
    return jsonb_build_object('ok', false);
  end if;

  input_hash := encode(extensions.digest(trim(p_input), 'sha256'), 'hex');
  select value into admin_hash from public.app_settings where key = 'auth_admin_hash' limit 1;
  if admin_hash is not null and input_hash = admin_hash then
    return jsonb_build_object('ok', true, 'role', 'me');
  end if;

  select * into member_row
  from public.members
  where code = trim(p_input)
  order by created_at asc
  limit 1;
  if member_row.id is not null then
    return jsonb_build_object(
      'ok', true,
      'role', 'her',
      'member_id', member_row.id,
      'member_name', member_row.name,
      'member_avatar', coalesce(member_row.avatar_url, ''),
      'member_gender', coalesce(member_row.gender, ''),
      'member_scratch_luck', coalesce(member_row.scratch_luck, '')
    );
  end if;

  select value into invite_hash from public.app_settings where key = 'auth_invite_hash' limit 1;
  if invite_hash is not null and input_hash = invite_hash then
    select * into member_row from public.members order by created_at asc limit 1;
    if member_row.id is null then
      insert into public.members(name, code)
      values ('她', trim(p_input))
      returning * into member_row;
    end if;
    return jsonb_build_object(
      'ok', true,
      'role', 'her',
      'member_id', member_row.id,
      'member_name', member_row.name,
      'member_avatar', coalesce(member_row.avatar_url, ''),
      'member_gender', coalesce(member_row.gender, ''),
      'member_scratch_luck', coalesce(member_row.scratch_luck, '')
    );
  end if;

  return jsonb_build_object('ok', false);
end;
$$;

revoke all on function public.login_verify(text) from public;
grant execute on function public.login_verify(text) to anon, authenticated;
