-- ═══════════ 공연 예매: 티켓 종류 · 초대/할인 코드 · 예매 마감 시각 — 2026-12-31 ═══════════
-- 실행: Supabase 대시보드 → SQL Editor 에서 1회(여러 번 실행해도 안전). 사이트 배포 뒤에 실행한다.
-- 실행 전에도 사이트는 종전대로 동작한다(새 기능만 「준비 중」으로 막힘).
--
--   * events.sales_close_at  — 예매 마감 시각(null = 공연 시작 전까지)
--   * events.ticket_types    — 티켓 종류 [{id, name, price, limit(null=정원 안에서 제한 없음), until(null=마감까지)}]
--                              (공개 읽기 — 가격표라 비밀이 아니다. 종류가 있으면 events.price 는 최저가)
--   * event_tickets.type_id/type_name/unit_price/promo_code — 예매 당시의 종류·1매 가격(할인 반영)·쓴 코드
--   * event_promos           — 초대/할인 코드(비공개: 정책 없음 = service role 만)
--   * event_type_seats 뷰    — 종류별 예매 매수(개인정보 없음, 공개)
--   * event_ticket_seats.type_id — 양도로 다른 종류 예매에 합쳐진 좌석의 처음 종류(종류별 수량을 정확히 세려고)
--   * book_event_ticket_v2   — 종류·코드·마감 시각을 공연 행 잠금 안에서 검사하는 예매 함수(종전 함수는 그대로 둔다)

alter table public.events add column if not exists sales_close_at timestamptz;
alter table public.events add column if not exists ticket_types  jsonb;

alter table public.event_tickets add column if not exists type_id    text;
alter table public.event_tickets add column if not exists type_name  text;
alter table public.event_tickets add column if not exists unit_price int;
alter table public.event_tickets add column if not exists promo_code text;
do $$ begin
  alter table public.event_tickets add constraint event_tickets_unit_price_chk check (unit_price is null or unit_price between 0 and 1000000);
exception when duplicate_object then null; end $$;
create index if not exists event_tickets_promo_idx on public.event_tickets (event_id, promo_code) where promo_code is not null;

create table if not exists public.event_promos (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events(id) on delete cascade,
  code       text not null check (code ~ '^[A-Z0-9]{4,16}$'),
  kind       text not null check (kind in ('percent','amount','free')),   -- free = 초대권(0원)
  value      int  not null default 0 check (value between 0 and 1000000),
  max_uses   int  check (max_uses is null or max_uses between 1 and 1000),  -- 쓸 수 있는 매수(null = 제한 없음)
  expires_at timestamptz,
  memo       text,
  created_at timestamptz not null default now(),
  unique (event_id, code)
);
alter table public.event_promos enable row level security;   -- 정책 없음 = anon/authenticated 전면 차단
revoke all on public.event_promos from anon, authenticated;

-- 좌석마다 「처음 팔린 종류」 — 보통은 비어 있고(= 그 예매의 종류), 양도로 다른 종류의 예매에 합쳐진 좌석에만 적는다.
-- 종류별 수량을 셀 때 그 좌석은 옮겨 간 예매의 종류가 아니라 처음 팔린 종류로 센다.
alter table public.event_ticket_seats add column if not exists type_id text;

create or replace view public.event_type_seats as
  select x.event_id, x.type_id, greatest(sum(x.n), 0)::int as taken
  from (
    select t.event_id, t.type_id, t.qty as n
      from public.event_tickets t
     where t.type_id is not null and t.status in ('pending_payment','confirmed')
    union all   -- 다른 종류 예매로 옮겨 간 좌석: 처음 종류에 +1
    select t.event_id, s.type_id, 1
      from public.event_ticket_seats s join public.event_tickets t on t.id = s.ticket_id
     where s.cancelled_at is null and s.type_id is not null and s.type_id is distinct from t.type_id
       and t.status in ('pending_payment','confirmed')
    union all   -- 그 좌석이 들어가 있는 예매의 종류에서는 −1
    select t.event_id, t.type_id, -1
      from public.event_ticket_seats s join public.event_tickets t on t.id = s.ticket_id
     where s.cancelled_at is null and s.type_id is not null and s.type_id is distinct from t.type_id
       and t.type_id is not null and t.status in ('pending_payment','confirmed')
  ) x
  join public.events e on e.id = x.event_id
  where e.status <> 'hidden'
  group by x.event_id, x.type_id;
grant select on public.event_type_seats to anon, authenticated, service_role;

create or replace function public.book_event_ticket_v2(
  p_event_id uuid, p_name text, p_phone text, p_qty int, p_code text, p_type_id text, p_promo text
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_ev      events%rowtype;
  v_taken   int;
  v_status  text;
  v_ticket  event_tickets%rowtype;
  v_type    jsonb;
  v_price   int;
  v_unit    int;
  v_tname   text;
  v_tid     text;
  v_limit   int;
  v_ttaken  int;
  v_promo   event_promos%rowtype;
  v_pcode   text := nullif(upper(btrim(coalesce(p_promo, ''))), '');
  v_pused   int;
begin
  select * into v_ev from events where id = p_event_id for update;
  if not found or v_ev.status = 'hidden' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if v_ev.status <> 'published' then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if v_ev.starts_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'started');
  end if;
  if v_ev.sales_close_at is not null and v_ev.sales_close_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'sales_closed');
  end if;
  if p_qty < 1 or p_qty > v_ev.max_per_booking then
    return jsonb_build_object('ok', false, 'error', 'bad_qty', 'max', v_ev.max_per_booking);
  end if;
  if exists (select 1 from event_tickets
             where event_id = p_event_id and buyer_phone = p_phone
               and status in ('pending_payment','confirmed')) then
    return jsonb_build_object('ok', false, 'error', 'duplicate');
  end if;

  -- 티켓 종류
  v_price := v_ev.price;
  if v_ev.ticket_types is not null and jsonb_typeof(v_ev.ticket_types) = 'array' and jsonb_array_length(v_ev.ticket_types) > 0 then
    if coalesce(p_type_id, '') = '' then
      return jsonb_build_object('ok', false, 'error', 'need_type');
    end if;
    select x into v_type from jsonb_array_elements(v_ev.ticket_types) x where x->>'id' = p_type_id limit 1;
    if v_type is null then
      return jsonb_build_object('ok', false, 'error', 'bad_type');
    end if;
    if nullif(v_type->>'until', '') is not null and (v_type->>'until')::timestamptz <= now() then
      return jsonb_build_object('ok', false, 'error', 'type_closed');
    end if;
    v_tid   := p_type_id;
    v_tname := left(coalesce(v_type->>'name', ''), 30);
    v_price := greatest(coalesce((v_type->>'price')::int, 0), 0);
    v_limit := nullif(v_type->>'limit', '')::int;
    if v_limit is not null then
      select coalesce(sum(qty), 0) into v_ttaken from event_tickets
       where event_id = p_event_id and type_id = v_tid and status in ('pending_payment','confirmed');
      -- 양도로 다른 종류의 예매에 합쳐진 좌석은 처음 팔린 종류로 센다
      select v_ttaken + coalesce(sum(case when s.type_id = v_tid then 1 else -1 end), 0) into v_ttaken
        from event_ticket_seats s join event_tickets t on t.id = s.ticket_id
       where t.event_id = p_event_id and t.status in ('pending_payment','confirmed') and s.cancelled_at is null
         and s.type_id is not null and s.type_id is distinct from t.type_id and (s.type_id = v_tid or t.type_id = v_tid);
      v_ttaken := greatest(v_ttaken, 0);
      if v_ttaken + p_qty > v_limit then
        return jsonb_build_object('ok', false, 'error', 'type_sold_out', 'remaining', greatest(v_limit - v_ttaken, 0));
      end if;
    end if;
  end if;

  -- 초대/할인 코드
  v_unit := v_price;
  if v_pcode is not null then
    select * into v_promo from event_promos where event_id = p_event_id and code = v_pcode;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'bad_promo');
    end if;
    if v_promo.expires_at is not null and v_promo.expires_at <= now() then
      return jsonb_build_object('ok', false, 'error', 'promo_expired');
    end if;
    if v_promo.max_uses is not null then
      select coalesce(sum(qty), 0) into v_pused from event_tickets
       where event_id = p_event_id and promo_code = v_pcode and status in ('pending_payment','confirmed');
      if v_pused + p_qty > v_promo.max_uses then
        return jsonb_build_object('ok', false, 'error', 'promo_used_up', 'remaining', greatest(v_promo.max_uses - v_pused, 0));
      end if;
    end if;
    v_unit := case v_promo.kind
      when 'free'    then 0
      when 'percent' then greatest(v_price - floor(v_price::numeric * least(v_promo.value, 100) / 100)::int, 0)
      else                greatest(v_price - v_promo.value, 0) end;
  end if;

  select coalesce(sum(qty), 0) into v_taken from event_tickets
   where event_id = p_event_id and status in ('pending_payment','confirmed');
  if v_taken + p_qty > v_ev.capacity then
    return jsonb_build_object('ok', false, 'error', 'sold_out',
                              'remaining', greatest(v_ev.capacity - v_taken, 0));
  end if;
  v_status := case when v_unit = 0 then 'confirmed' else 'pending_payment' end;
  insert into event_tickets (event_id, code, buyer_name, buyer_phone, qty, status, confirmed_at,
                             type_id, type_name, unit_price, promo_code)
  values (p_event_id, upper(p_code), p_name, p_phone, p_qty, v_status,
          case when v_unit = 0 then now() end, v_tid, v_tname, v_unit, v_pcode)
  returning * into v_ticket;
  return jsonb_build_object('ok', true,
    'ticket', to_jsonb(v_ticket),
    'event', jsonb_build_object('id', v_ev.id, 'title', v_ev.title, 'host_name', v_ev.host_name,
      'venue', v_ev.venue, 'starts_at', v_ev.starts_at, 'price', v_ev.price,
      'bank_info', v_ev.bank_info, 'status', v_ev.status));
exception when unique_violation then
  return jsonb_build_object('ok', false, 'error', 'code_collision');
end $$;
revoke execute on function public.book_event_ticket_v2(uuid,text,text,int,text,text,text) from public, anon, authenticated;
grant  execute on function public.book_event_ticket_v2(uuid,text,text,int,text,text,text) to service_role;

notify pgrst, 'reload schema';
