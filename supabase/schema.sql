-- ─────────────────────────────────────────────────────────────────────────────
-- Life OS — Supabase 스키마 (jsonb 1행 공유 저장소)
--
-- 사용법: Supabase 대시보드 > SQL Editor 에 전체를 붙여넣고 실행 (여러 번 실행해도 안전).
--         그 다음 맨 아래 "허용 이메일 등록" 블록의 이메일을 본인 · 배우자 주소로 바꿔 실행하세요.
--
-- 구조
--   life_os_state : household_key = 'default' 1행에 앱 전체 문서(AppData)를 jsonb로 저장
--   allowed_emails: DB 레벨 화이트리스트. 앱 서버의 ALLOWED_EMAILS 환경변수와 같은 목록으로 맞춘다.
--                   (anon 키는 브라우저에 공개되므로 앱 서버 검사만으로는 부족 → RLS로 한 번 더 막는다)
-- ─────────────────────────────────────────────────────────────────────────────

-- 1) DB 화이트리스트 ------------------------------------------------------------
create table if not exists public.allowed_emails (
  email      text primary key check (email = lower(email)),
  created_at timestamptz not null default now()
);

alter table public.allowed_emails enable row level security;
-- 정책을 만들지 않는다 → anon/authenticated 로는 읽기·쓰기 모두 불가 (SQL Editor · service role 전용)
revoke all on public.allowed_emails from anon, authenticated;

-- 현재 로그인한 사용자(JWT의 email)가 화이트리스트에 있는지.
-- security definer 로 실행해야 RLS가 걸린 allowed_emails 를 정책 안에서 조회할 수 있다.
create or replace function public.is_household_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.allowed_emails a
    where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

revoke all on function public.is_household_member() from public, anon;
grant execute on function public.is_household_member() to authenticated;

-- 2) 상태 문서 테이블 ------------------------------------------------------------
create table if not exists public.life_os_state (
  id            uuid primary key default gen_random_uuid(),
  household_key text not null unique default 'default' check (household_key = 'default'),
  data          jsonb not null default '{}'::jsonb,
  updated_at    timestamptz not null default now(),
  updated_by    uuid default auth.uid() references auth.users (id) on delete set null
);

comment on table public.life_os_state is 'Life OS 앱 문서 1행 (household_key=default). 화이트리스트 사용자끼리 공유.';

-- 저장할 때마다 updated_at / updated_by 갱신 (클라이언트는 updated_at 으로 동시 수정을 감지한다)
create or replace function public.life_os_state_touch()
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

drop trigger if exists life_os_state_touch on public.life_os_state;
create trigger life_os_state_touch
  before insert or update on public.life_os_state
  for each row execute function public.life_os_state_touch();

-- 3) RLS ------------------------------------------------------------------------
alter table public.life_os_state enable row level security;

revoke all on public.life_os_state from anon;
grant select, insert, update on public.life_os_state to authenticated;

drop policy if exists "household members can read"   on public.life_os_state;
drop policy if exists "household members can insert" on public.life_os_state;
drop policy if exists "household members can update" on public.life_os_state;

create policy "household members can read"
  on public.life_os_state for select
  to authenticated
  using (household_key = 'default' and public.is_household_member());

create policy "household members can insert"
  on public.life_os_state for insert
  to authenticated
  with check (household_key = 'default' and public.is_household_member());

create policy "household members can update"
  on public.life_os_state for update
  to authenticated
  using (household_key = 'default' and public.is_household_member())
  with check (household_key = 'default' and public.is_household_member());

-- 삭제 정책은 두지 않는다 (앱의 '초기화'는 빈 문서로 덮어쓰기 — 실수로 행이 사라지지 않게)

-- 4) 허용 이메일 등록 (본인 · 배우자 주소로 바꿔서 실행) -----------------------------
-- insert into public.allowed_emails (email) values
--   ('me@example.com'),
--   ('spouse@example.com')
-- on conflict do nothing;
