-- ═══════════ 게더링 일정표: 외부인 상한 — 2026-12-02 ═══════════
-- 먼저 20261102_schedule_guests.sql · 20261117_schedule_capacity.sql 이 실행돼 있어야 한다. 여러 번 실행해도 안전.
-- 일정 편집기 시간 줄의 「외부인 N명」 = 그 슬롯에 받을 외부인(schedule_guests.guest_count 합)의 상한. 비우면(null) 정원 안에서 제한 없음.
-- 인원 정원(capacity)과 따로 본다: 둘 다 지켜야 한다. 넘으면 'GUEST_FULL'(GA004). 줄이는 수정·삭제는 통과, 검사 실패는 통과(fail-open).

alter table public.schedules add column if not exists guest_capacity integer;

create or replace function public.gaa_slot_guest_capacity(p_date text, p_key text)
returns integer
language sql stable security definer
set search_path = public
as $$
  select max(s.guest_capacity) from public.schedules s
   where s.date::text = p_date
     and s.guest_capacity is not null and s.guest_capacity > 0
     and 'slot|' || coalesce(s.group_name, '') || '|' || coalesce(s.start_time::text, '') = p_key;
$$;
revoke all on function public.gaa_slot_guest_capacity(text, text) from public, anon, authenticated;

create or replace function public.gaa_guest_capacity_guard()
returns trigger
language plpgsql security definer
set search_path = public
as $$
declare cap integer; gcap integer; others integer;
begin
  if TG_OP = 'UPDATE' and NEW.schedule_date = OLD.schedule_date and NEW.slot_key = OLD.slot_key
     and NEW.guest_count <= OLD.guest_count then return NEW; end if;
  begin
    perform pg_advisory_xact_lock(hashtext('gaa-cap:' || NEW.schedule_date::text || ':' || NEW.slot_key));
    gcap := public.gaa_slot_guest_capacity(NEW.schedule_date::text, NEW.slot_key);
    if gcap is not null then
      select coalesce(sum(x.guest_count), 0) into others from public.schedule_guests x
       where x.schedule_date = NEW.schedule_date and x.slot_key = NEW.slot_key and x.id <> NEW.id;
      if others + NEW.guest_count > gcap then
        raise exception 'GUEST_FULL' using errcode = 'GA004';
      end if;
    end if;
    cap := public.gaa_slot_capacity(NEW.schedule_date::text, NEW.slot_key);
    if cap is not null
       and public.gaa_slot_used(NEW.schedule_date::text, NEW.slot_key, NEW.id) + NEW.guest_count > cap then
      raise exception 'SLOT_FULL' using errcode = 'GA002';
    end if;
  exception
    when sqlstate 'GA002' then raise;
    when sqlstate 'GA004' then raise;
    when others then null;
  end;
  return NEW;
end;
$$;

do $$ begin
  if to_regclass('public.schedule_guests') is not null then
    drop trigger if exists gaa_guest_capacity_guard on public.schedule_guests;
    create trigger gaa_guest_capacity_guard before insert or update on public.schedule_guests
      for each row execute function public.gaa_guest_capacity_guard();
  end if;
end $$;
