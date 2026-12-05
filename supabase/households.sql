-- ─────────────────────────────────────────────────────────────────────────────
-- Life OS — 계정별 공간(household) 스키마  (schema.sql 다음에 실행, 여러 번 실행해도 안전)
--
-- 사용법: Supabase 대시보드 > SQL Editor 에 이 파일 전체를 붙여넣고 실행.
--         ⚠ 지인 이메일을 allowed_emails 에 추가하기 "전에" 처음 한 번 실행하세요.
--           (첫 실행 때 기존 공유 문서를 '지금 허용 목록에 있는 가족'의 공간으로 옮깁니다)
--
-- 구조
--   allowed_emails    : 가입 · 로그인을 허용할 이메일 (유일한 허용 목록. 지인 추가 = 여기에 insert)
--   households        : 데이터를 함께 쓰는 공간. 가입하면 각자 하나씩 자동으로 생긴다.
--   household_members : 공간 ↔ 사용자 (사용자는 한 번에 한 공간에만 속한다)
--   household_state   : 공간마다 앱 전체 문서(AppData) 1행 jsonb
--   배우자 · 가족은 설정 > 계정의 초대 코드로 같은 공간에 합류한다.
--
--   life_os_state(예전 1행 공유 문서)는 지우지 않고 백업으로 남겨둔다. 앱은 더 이상 쓰지 않는다.
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) 허용 목록 검사 함수 ------------------------------------------------------------
create table if not exists public.allowed_emails (
  email      text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);
alter table public.allowed_emails enable row level security;
revoke all on public.allowed_emails from anon, authenticated;

-- 로그인한 사용자(JWT email)가 허용 목록에 있는지
create or replace function public.is_allowed_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.allowed_emails a
    where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
revoke all on function public.is_allowed_user() from public, anon;
grant execute on function public.is_allowed_user() to authenticated;

-- 로그인 전 검사용 (가입 · 메일 링크 발송 전에 앱 서버가 호출). 목록 자체는 노출하지 않고 true/false만.
create or replace function public.email_is_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.allowed_emails a
    where a.email = lower(trim(coalesce(p_email, '')))
  );
$$;
revoke all on function public.email_is_allowed(text) from public;
grant execute on function public.email_is_allowed(text) to anon, authenticated;

-- 2) 테이블 --------------------------------------------------------------------
create or replace function public.new_invite_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
$$;

create table if not exists public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null default '우리 집' check (char_length(name) between 1 and 40),
  invite_code text not null unique default public.new_invite_code(),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id      uuid not null unique references auth.users (id) on delete cascade,
  role         text not null default 'member' check (role in ('owner', 'member')),
  joined_at    timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.household_state (
  household_id uuid primary key references public.households (id) on delete cascade,
  data         jsonb not null default '{}'::jsonb,
  updated_at   timestamptz not null default now(),
  updated_by   uuid default auth.uid() references auth.users (id) on delete set null
);

-- 저장할 때마다 updated_at / updated_by 갱신 (클라이언트는 updated_at 으로 동시 수정을 감지한다)
create or replace function public.household_state_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists household_state_touch on public.household_state;
create trigger household_state_touch
  before insert or update on public.household_state
  for each row execute function public.household_state_touch();

-- 3) 내 공간 · RLS -------------------------------------------------------------
create or replace function public.my_household_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.household_id from public.household_members m where m.user_id = auth.uid();
$$;
revoke all on function public.my_household_id() from public, anon;
grant execute on function public.my_household_id() to authenticated;

alter table public.households        enable row level security;
alter table public.household_members enable row level security;
alter table public.household_state   enable row level security;

revoke all on public.households, public.household_members, public.household_state from anon;
revoke all on public.households, public.household_members from authenticated;
grant select on public.households, public.household_members to authenticated;
grant select, insert, update on public.household_state to authenticated;
-- 공간 생성 · 합류 · 나가기 · 코드 재발급은 아래 함수로만 (테이블에 직접 쓰기 불가)

drop policy if exists "members read household" on public.households;
create policy "members read household" on public.households for select to authenticated
  using (id = public.my_household_id());

drop policy if exists "members read members" on public.household_members;
create policy "members read members" on public.household_members for select to authenticated
  using (household_id = public.my_household_id());

drop policy if exists "members read state"   on public.household_state;
drop policy if exists "members insert state" on public.household_state;
drop policy if exists "members update state" on public.household_state;
create policy "members read state" on public.household_state for select to authenticated
  using (household_id = public.my_household_id() and public.is_allowed_user());
create policy "members insert state" on public.household_state for insert to authenticated
  with check (household_id = public.my_household_id() and public.is_allowed_user());
create policy "members update state" on public.household_state for update to authenticated
  using (household_id = public.my_household_id() and public.is_allowed_user())
  with check (household_id = public.my_household_id() and public.is_allowed_user());
-- 삭제 정책 없음 (앱의 '초기화'는 빈 문서로 덮어쓰기)

-- 4) 공간 함수 -----------------------------------------------------------------
-- 내 공간 정보 (멤버 이메일 포함). 공간이 없으면 null
create or replace function public.household_info()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', h.id,
    'name', h.name,
    'invite_code', h.invite_code,
    'role', me.role,
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object('email', u.email, 'role', m.role, 'is_me', m.user_id = auth.uid()) order by m.joined_at), '[]'::jsonb)
      from public.household_members m
      join auth.users u on u.id = m.user_id
      where m.household_id = h.id
    )
  )
  from public.household_members me
  join public.households h on h.id = me.household_id
  where me.user_id = auth.uid();
$$;
revoke all on function public.household_info() from public, anon;
grant execute on function public.household_info() to authenticated;

-- 처음 로그인하면 내 공간을 만든다. 이미 있으면 그대로. 공간 정보를 돌려준다.
create or replace function public.ensure_household()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hid uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if not public.is_allowed_user() then raise exception 'not_allowed'; end if;

  if not exists (select 1 from public.household_members where user_id = v_uid) then
    begin
      insert into public.households (created_by) values (v_uid) returning id into v_hid;
      insert into public.household_members (household_id, user_id, role) values (v_hid, v_uid, 'owner');
    exception when unique_violation then
      null; -- 다른 탭이 동시에 만들었다 (이 블록의 insert는 함께 되돌려진다)
    end;
  end if;
  return public.household_info();
end;
$$;
revoke all on function public.ensure_household() from public, anon;
grant execute on function public.ensure_household() to authenticated;

-- 내가 지금 공간에서 빠진다. 남은 멤버가 없으면 공간과 데이터를 지우고, 내가 소유자였으면 다음 멤버에게 넘긴다.
create or replace function public._detach_me(v_uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hid uuid;
  v_role text;
begin
  select household_id, role into v_hid, v_role from public.household_members where user_id = v_uid;
  if v_hid is null then return; end if;
  delete from public.household_members where user_id = v_uid;
  if not exists (select 1 from public.household_members where household_id = v_hid) then
    delete from public.households where id = v_hid;
  elsif v_role = 'owner' then
    update public.household_members set role = 'owner'
    where (household_id, user_id) = (
      select household_id, user_id from public.household_members
      where household_id = v_hid order by joined_at limit 1
    );
  end if;
end;
$$;
revoke all on function public._detach_me(uuid) from public, anon, authenticated;

-- 초대 코드로 다른 공간에 합류.
-- 지금 공간에 나 혼자이고 데이터가 있으면 p_force=true 일 때만 진행 (그 데이터는 삭제된다).
create or replace function public.join_household(p_code text, p_force boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_target uuid;
  v_current uuid;
  v_alone boolean;
  v_has_data boolean;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if not public.is_allowed_user() then raise exception 'not_allowed'; end if;

  select id into v_target from public.households where invite_code = upper(trim(coalesce(p_code, '')));
  if v_target is null then raise exception 'invalid_code'; end if;

  select household_id into v_current from public.household_members where user_id = v_uid;
  if v_current = v_target then return public.household_info(); end if;

  if v_current is not null then
    select count(*) = 1 into v_alone from public.household_members where household_id = v_current;
    select exists (
      select 1 from public.household_state s
      where s.household_id = v_current and s.data is not null and s.data <> '{}'::jsonb
    ) into v_has_data;
    if v_alone and v_has_data and not p_force then raise exception 'has_data'; end if;
    perform public._detach_me(v_uid);
  end if;

  insert into public.household_members (household_id, user_id, role) values (v_target, v_uid, 'member');
  return public.household_info();
end;
$$;
revoke all on function public.join_household(text, boolean) from public, anon;
grant execute on function public.join_household(text, boolean) to authenticated;

-- 공간에서 나가 새 빈 공간으로 (다른 멤버가 있을 때만. 혼자면 나갈 곳이 없다)
create or replace function public.leave_household()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hid uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if not public.is_allowed_user() then raise exception 'not_allowed'; end if;
  select household_id into v_hid from public.household_members where user_id = v_uid;
  if v_hid is null or (select count(*) from public.household_members where household_id = v_hid) < 2 then
    raise exception 'sole_member';
  end if;
  perform public._detach_me(v_uid);
  return public.ensure_household();
end;
$$;
revoke all on function public.leave_household() from public, anon;
grant execute on function public.leave_household() to authenticated;

-- 초대 코드 재발급 (소유자만) — 코드가 새어 나갔을 때
create or replace function public.regenerate_invite_code()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_hid uuid;
begin
  if not public.is_allowed_user() then raise exception 'not_allowed'; end if;
  select household_id into v_hid from public.household_members where user_id = v_uid and role = 'owner';
  if v_hid is null then raise exception 'not_owner'; end if;
  update public.households set invite_code = public.new_invite_code() where id = v_hid;
  return public.household_info();
end;
$$;
revoke all on function public.regenerate_invite_code() from public, anon;
grant execute on function public.regenerate_invite_code() to authenticated;

-- 5) 기존 공유 문서 이전 (처음 한 번만: households 가 비어 있을 때) ----------------------
-- 예전 life_os_state 의 문서를 '지금 허용 목록에 있고 이미 가입한 사용자들'이 함께 쓰는 공간으로 옮긴다.
-- 마지막으로 저장한 사람(updated_by)이 소유자, 없으면 가장 먼저 가입한 사람.
do $$
declare
  v_data jsonb;
  v_by uuid;
  v_owner uuid;
  v_hid uuid;
begin
  if exists (select 1 from public.households) then return; end if;
  if to_regclass('public.life_os_state') is null then return; end if;
  select data, updated_by into v_data, v_by from public.life_os_state where household_key = 'default';
  if v_data is null or v_data = '{}'::jsonb then return; end if;

  select u.id into v_owner
  from auth.users u
  join public.allowed_emails a on a.email = lower(u.email)
  order by (u.id = v_by) desc, u.created_at
  limit 1;
  if v_owner is null then return; end if;

  insert into public.households (name, created_by) values ('우리 집', v_owner) returning id into v_hid;
  insert into public.household_members (household_id, user_id, role)
  select v_hid, u.id, case when u.id = v_owner then 'owner' else 'member' end
  from auth.users u
  join public.allowed_emails a on a.email = lower(u.email);
  insert into public.household_state (household_id, data) values (v_hid, v_data);
  raise notice '기존 공유 문서를 공간 % 로 옮겼어요.', v_hid;
end;
$$;

-- 6) 지인 추가 (가입 허용) — 이메일을 바꿔서 실행 ------------------------------------
-- insert into public.allowed_emails (email) values ('friend@example.com') on conflict do nothing;
