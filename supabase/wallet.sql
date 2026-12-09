-- Life OS · 호텔/항공 멤버십 패스 연동 (애플 월렛 .pkpass · 카드 이미지)
--
-- households.sql · push.sql 다음에 실행. 여러 번 실행해도 안전.
--
-- 구조
--   멤버십 자체(등급 · 포인트 · 회원번호 · QR)는 지금처럼 household_state 문서의 rewards[]에 들어간다.
--   wallet_passes 는 자동 갱신에 필요한 월렛 연결 정보(webServiceURL · authenticationToken 등)를 보관하는
--   서버 전용 표다. 토큰이 브라우저로 내려가지 않도록 anon · authenticated 모두 직접 읽기 · 쓰기를 막고,
--   아래 security definer 함수로만 다룬다.
--
-- 호출하는 쪽 (p_secret)
--   null                   : 로그인한 사용자 (웹 화면). 내 공간만.
--   app_config.wallet_import_secret : iOS 단축어 (Authorization: Bearer WALLET_IMPORT_SECRET).
--                            app_config.wallet_import_household 공간에만 쓴다.
--   app_config.cron_secret : 매일 자동 갱신 (/api/wallet/sync). 모든 공간.
--
-- 단축어 설정 (한 번만, 값은 Vercel 환경변수 WALLET_IMPORT_SECRET 과 같게 · 24자 이상)
--   insert into public.app_config (key, value) values ('wallet_import_secret', '여기에-비밀값')
--     on conflict (key) do update set value = excluded.value;
--   insert into public.app_config (key, value)
--     select 'wallet_import_household', m.household_id::text
--     from public.household_members m join auth.users u on u.id = m.user_id
--     where u.email = '내-로그인-이메일'
--     on conflict (key) do update set value = excluded.value;

create table if not exists public.app_config (
  key   text primary key,
  value text not null
);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

create table if not exists public.wallet_passes (
  id                     uuid primary key default gen_random_uuid(),
  household_id           uuid not null references public.households (id) on delete cascade,
  wallet_key             text not null,              -- passTypeIdentifier/serialNumber (문서 rewards[].walletKey 와 같다)
  brand                  text,
  tier                   text,
  points                 bigint,
  member_number          text,
  member_name            text,
  qr_payload             text,
  wallet_web_service_url text not null check (wallet_web_service_url like 'https://%'),
  wallet_auth_token      text not null,
  wallet_pass_type_id    text not null,
  wallet_serial_number   text not null,
  last_modified          text,                       -- 월렛 서버가 준 Last-Modified (다음 조회의 If-Modified-Since)
  last_synced_at         timestamptz,
  sync_error             text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (household_id, wallet_key)
);
alter table public.wallet_passes enable row level security;
revoke all on public.wallet_passes from anon, authenticated;
-- 정책 없음 → 직접 접근 불가. 아래 함수로만.

-- 호출자(비밀값 · 세션)가 다룰 수 있는 공간. 안 되면 예외
create or replace function public._wallet_household(p_secret text, p_household uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hid uuid;
begin
  if p_secret is null or p_secret = '' then
    if auth.uid() is null or not public.is_allowed_user() then raise exception 'forbidden'; end if;
    v_hid := public.my_household_id();
    if v_hid is null or (p_household is not null and p_household <> v_hid) then raise exception 'forbidden'; end if;
    return v_hid;
  end if;
  if length(p_secret) >= 24 and p_secret = (select c.value from public.app_config c where c.key = 'wallet_import_secret') then
    v_hid := (select c.value from public.app_config c where c.key = 'wallet_import_household')::uuid;
    if v_hid is null or (p_household is not null and p_household <> v_hid) then raise exception 'forbidden'; end if;
    return v_hid;
  end if;
  if length(p_secret) >= 24 and p_secret = (select c.value from public.app_config c where c.key = 'cron_secret') and p_household is not null then
    return p_household;
  end if;
  raise exception 'forbidden';
end;
$$;
revoke all on function public._wallet_household(text, uuid) from public, anon, authenticated;

-- 공간 문서 읽기 (단축어 · 자동 갱신은 로그인 세션이 없어서 이 함수로 읽는다)
create or replace function public.wallet_doc_get(p_secret text, p_household uuid default null)
returns table (household_id uuid, data jsonb, updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hid uuid := public._wallet_household(p_secret, p_household);
begin
  return query select v_hid, s.data, s.updated_at from public.household_state s where s.household_id = v_hid;
end;
$$;
revoke all on function public.wallet_doc_get(text, uuid) from public;
grant execute on function public.wallet_doc_get(text, uuid) to anon, authenticated;

-- 공간 문서 쓰기 — 읽은 뒤 다른 기기가 저장했으면(updated_at 다름) null (호출부가 다시 읽어 재시도)
create or replace function public.wallet_doc_put(p_secret text, p_household uuid, p_data jsonb, p_version timestamptz)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hid uuid := public._wallet_household(p_secret, p_household);
  v_at timestamptz;
begin
  if p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'bad_data'; end if;
  update public.household_state s set data = p_data
  where s.household_id = v_hid and s.updated_at = p_version
  returning s.updated_at into v_at;
  return v_at;
end;
$$;
revoke all on function public.wallet_doc_put(text, uuid, jsonb, timestamptz) from public;
grant execute on function public.wallet_doc_put(text, uuid, jsonb, timestamptz) to anon, authenticated;

-- 패스 연결 정보 저장 (같은 공간 · 같은 패스면 갱신)
create or replace function public.wallet_pass_save(p_secret text, p_household uuid, p_pass jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hid uuid := public._wallet_household(p_secret, p_household);
  v_id uuid;
begin
  insert into public.wallet_passes as w (
    household_id, wallet_key, brand, tier, points, member_number, member_name, qr_payload,
    wallet_web_service_url, wallet_auth_token, wallet_pass_type_id, wallet_serial_number,
    last_modified, last_synced_at, sync_error, updated_at
  ) values (
    v_hid, p_pass ->> 'wallet_key', p_pass ->> 'brand', p_pass ->> 'tier', (p_pass ->> 'points')::bigint,
    p_pass ->> 'member_number', p_pass ->> 'member_name', p_pass ->> 'qr_payload',
    p_pass ->> 'wallet_web_service_url', p_pass ->> 'wallet_auth_token',
    p_pass ->> 'wallet_pass_type_id', p_pass ->> 'wallet_serial_number',
    p_pass ->> 'last_modified', now(), null, now()
  )
  on conflict (household_id, wallet_key) do update set
    brand = excluded.brand, tier = excluded.tier, points = excluded.points,
    member_number = excluded.member_number, member_name = excluded.member_name, qr_payload = excluded.qr_payload,
    wallet_web_service_url = excluded.wallet_web_service_url, wallet_auth_token = excluded.wallet_auth_token,
    wallet_pass_type_id = excluded.wallet_pass_type_id, wallet_serial_number = excluded.wallet_serial_number,
    last_modified = coalesce(excluded.last_modified, w.last_modified),
    last_synced_at = now(), sync_error = null, updated_at = now()
  returning w.id into v_id;
  return v_id;
end;
$$;
revoke all on function public.wallet_pass_save(text, uuid, jsonb) from public;
grant execute on function public.wallet_pass_save(text, uuid, jsonb) to anon, authenticated;

-- 자동 갱신 대상 (cron_secret 전용) — 토큰이 담겨 있으므로 서버에서만 부른다
create or replace function public.wallet_sync_due(p_secret text)
returns table (
  id uuid, household_id uuid, wallet_key text, wallet_web_service_url text, wallet_auth_token text,
  wallet_pass_type_id text, wallet_serial_number text, last_modified text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_secret is null or length(p_secret) < 24
     or p_secret is distinct from (select c.value from public.app_config c where c.key = 'cron_secret') then
    raise exception 'forbidden';
  end if;
  return query
    select w.id, w.household_id, w.wallet_key, w.wallet_web_service_url, w.wallet_auth_token,
           w.wallet_pass_type_id, w.wallet_serial_number, w.last_modified
    from public.wallet_passes w
    order by w.household_id, w.last_synced_at nulls first;
end;
$$;
revoke all on function public.wallet_sync_due(text) from public;
grant execute on function public.wallet_sync_due(text) to anon, authenticated;

-- 자동 갱신 결과 기록: p_error가 null이면 "확인함(바뀐 것 없음)", 아니면 실패 사유
-- (내용이 바뀐 패스는 wallet_pass_save 로 저장)
create or replace function public.wallet_sync_mark(p_secret text, p_id uuid, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_secret is null or length(p_secret) < 24
     or p_secret is distinct from (select c.value from public.app_config c where c.key = 'cron_secret') then
    raise exception 'forbidden';
  end if;
  if p_error is null then
    update public.wallet_passes set last_synced_at = now(), sync_error = null, updated_at = now() where id = p_id;
  else
    update public.wallet_passes set sync_error = left(p_error, 200), updated_at = now() where id = p_id;
  end if;
end;
$$;
revoke all on function public.wallet_sync_mark(text, uuid, text) from public;
grant execute on function public.wallet_sync_mark(text, uuid, text) to anon, authenticated;
