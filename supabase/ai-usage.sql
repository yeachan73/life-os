-- Life OS · AI 사용량 하루 제한 (계정별)
--
-- 앱 서버가 AI를 부르기 직전에 consume_ai_quota(한도)를 호출해 오늘(한국 시간) 사용 횟수를 1 올린다.
-- 한도에 닿으면 allowed=false → 앱은 "오늘 한도를 다 썼어요"를 보여준다.
-- 이 SQL을 실행하기 전에는 앱이 제한 없이 동작한다(함수가 없으면 통과). 여러 번 실행해도 안전.

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  count   int  not null default 0,
  primary key (user_id, day)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

create or replace function public.consume_ai_quota(p_limit int default 150)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_day date := (now() at time zone 'Asia/Seoul')::date;
  v_count int;
begin
  if v_uid is null or not public.is_allowed_user() then
    raise exception 'not_allowed';
  end if;
  insert into public.ai_usage as u (user_id, day, count) values (v_uid, v_day, 1)
  on conflict (user_id, day) do update set count = u.count + 1
    where u.count < greatest(p_limit, 1)
  returning u.count into v_count;
  if v_count is null then
    return json_build_object('allowed', false, 'used', p_limit, 'limit', p_limit);
  end if;
  return json_build_object('allowed', true, 'used', v_count, 'limit', p_limit);
end;
$$;
revoke all on function public.consume_ai_quota(int) from public, anon;
grant execute on function public.consume_ai_quota(int) to authenticated;

-- 오래된 기록은 가끔 지워도 된다:
-- delete from public.ai_usage where day < (now() at time zone 'Asia/Seoul')::date - 30;
