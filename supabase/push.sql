-- Life OS · 저녁 알림(웹 푸시) 구독 저장 + 알림 발송용 조회
--
-- - 사용자는 설정에서 알림을 켜면 이 기기의 구독 정보(endpoint · 키)를 push_subscriptions 에 저장한다(본인 행만).
-- - 매일 저녁 Vercel Cron(/api/cron/reminders)이 push_due(비밀값)를 불러 구독 + 그 사람 공간의 문서를 받는다.
--   로그인 세션이 없는 서버 작업이라 비밀값(app_config.cron_secret)이 맞을 때만 돌려준다.
--   비밀값은 저장소에 올리지 않는다 — 배포 안내에 따라 별도로 한 번 넣는다.
-- 여러 번 실행해도 안전.

create table if not exists public.app_config (
  key   text primary key,
  value text not null
);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

create table if not exists public.push_subscriptions (
  endpoint   text primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon;
grant select, insert, update, delete on public.push_subscriptions to authenticated;

drop policy if exists "own push subscriptions" on public.push_subscriptions;
create policy "own push subscriptions"
  on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_allowed_user());

-- 발송 대상: 구독 + 그 사용자가 속한 공간의 문서
create or replace function public.push_due(p_secret text)
returns table (endpoint text, p256dh text, auth text, user_id uuid, data jsonb)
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
    select s.endpoint, s.p256dh, s.auth, s.user_id, st.data
    from public.push_subscriptions s
    join public.household_members m on m.user_id = s.user_id
    join public.household_state st on st.household_id = m.household_id;
end;
$$;
revoke all on function public.push_due(text) from public;
grant execute on function public.push_due(text) to anon, authenticated;

-- 만료된 구독(브라우저가 410/404) 정리
create or replace function public.push_forget(p_secret text, p_endpoint text)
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
  delete from public.push_subscriptions where endpoint = p_endpoint;
end;
$$;
revoke all on function public.push_forget(text, text) from public;
grant execute on function public.push_forget(text, text) to anon, authenticated;
