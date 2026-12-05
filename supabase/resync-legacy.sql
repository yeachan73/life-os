-- Life OS · 예전 공유 문서 → '우리 집' 공간 재동기화 (배포 직후 한 번 실행)
--
-- households.sql 을 실행한 뒤에도 예전 버전 앱(운영 사이트)이 계속 life_os_state 에 저장했다면,
-- 그 내용이 새 공간(household_state)에는 없다. 이 스크립트는
--   예전 문서가 새 공간보다 '나중에' 저장됐을 때만 새 공간을 예전 문서로 덮어쓴다.
-- 새 앱에서 이미 더 최근에 저장했다면 아무것도 바꾸지 않는다 → 몇 번 실행해도 안전.
-- 덮어쓰기 전 새 공간의 내용은 household_state_backup 에 남긴다.

create table if not exists public.household_state_backup (
  id           bigserial primary key,
  household_id uuid not null,
  data         jsonb not null,
  backed_up_at timestamptz not null default now()
);
alter table public.household_state_backup enable row level security;
revoke all on public.household_state_backup from anon, authenticated;

do $$
declare
  v_legacy jsonb;
  v_legacy_at timestamptz;
  v_hid uuid;
  v_new_at timestamptz;
begin
  if to_regclass('public.life_os_state') is null then
    raise notice '예전 문서 테이블이 없어요. 할 일이 없습니다.';
    return;
  end if;
  select data, updated_at into v_legacy, v_legacy_at from public.life_os_state where household_key = 'default';
  if v_legacy is null or v_legacy = '{}'::jsonb then
    raise notice '예전 문서가 비어 있어요. 할 일이 없습니다.';
    return;
  end if;

  -- 이전 때 만든 공간 = 가장 먼저 만들어진 '우리 집'
  select h.id into v_hid from public.households h where h.name = '우리 집' order by h.created_at limit 1;
  if v_hid is null then
    raise notice '''우리 집'' 공간이 없어요. households.sql 을 먼저 실행하세요.';
    return;
  end if;

  select updated_at into v_new_at from public.household_state where household_id = v_hid;
  if v_new_at is not null and v_new_at >= v_legacy_at then
    raise notice '새 공간이 더 최근이에요 (새 % / 예전 %). 바꾸지 않았어요.', v_new_at, v_legacy_at;
    return;
  end if;

  insert into public.household_state_backup (household_id, data)
  select household_id, data from public.household_state where household_id = v_hid;

  insert into public.household_state (household_id, data) values (v_hid, v_legacy)
  on conflict (household_id) do update set data = excluded.data;
  raise notice '예전 문서(%)를 공간 % 에 반영했어요.', v_legacy_at, v_hid;
end;
$$;
