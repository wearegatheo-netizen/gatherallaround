-- ═══════════ 고정 합주팀 예약권 — 2026-12-28 ═══════════
-- 실행: Supabase 대시보드 → SQL Editor 에서 1회. (idempotent)
-- 운영자가 팀에 「예약권」(N시간, 선택 유효기한)을 주면, 팀이 로그인해 비어 있는 시간을 골라 1회 사용한다.
-- 사용하면 time_blocks 에 1회 차단 「[고정팀 예약] 팀명」 이 생겨 멤버 예약·대관 달력에서 그 시간이 막힌다.
create table if not exists public.band_tickets (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  hours       integer not null check (hours between 1 and 8),
  expires_on  date,                 -- 이 날짜까지 사용(그날 포함). null = 기한 없음
  reason      text,
  used_date   date,                 -- 사용한 날짜(null = 미사용)
  used_start  text,
  used_end    text,                 -- 끝 시각(exclusive)
  block_id    uuid,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists band_tickets_profile on public.band_tickets (profile_id);

alter table public.band_tickets enable row level security;
drop policy if exists band_tickets_read   on public.band_tickets;
drop policy if exists band_tickets_insert on public.band_tickets;
drop policy if exists band_tickets_update on public.band_tickets;
drop policy if exists band_tickets_delete on public.band_tickets;
create policy band_tickets_read   on public.band_tickets for select to authenticated
  using (profile_id = auth.uid() or public.band_is_admin());
create policy band_tickets_insert on public.band_tickets for insert to authenticated
  with check (public.band_is_admin());
create policy band_tickets_update on public.band_tickets for update to authenticated      -- 팀은 본인 권 사용 기록, 운영 계정은 전체
  using (profile_id = auth.uid() or public.band_is_admin())
  with check (profile_id = auth.uid() or public.band_is_admin());
create policy band_tickets_delete on public.band_tickets for delete to authenticated
  using (public.band_is_admin());
grant select, insert, update, delete on public.band_tickets to authenticated;

-- 팀이 시간·권 내용을 바꾸지 못하게: 운영 계정이 아니면 hours·expires_on·profile_id·reason 변경 거부, 이미 쓴 권은 다시 못 씀
create or replace function public.band_ticket_guard() returns trigger language plpgsql as $$
begin
  if public.band_is_admin() or auth.uid() is null then return new; end if;
  if new.hours is distinct from old.hours or new.expires_on is distinct from old.expires_on
     or new.profile_id is distinct from old.profile_id or new.reason is distinct from old.reason then
    raise exception 'TICKET_LOCKED';
  end if;
  if old.used_date is not null and (new.used_date is distinct from old.used_date or new.used_start is distinct from old.used_start
     or new.used_end is distinct from old.used_end or old.block_id is not null and new.block_id is distinct from old.block_id) then
    raise exception 'TICKET_USED';  -- 쓴 권은 다시 못 쓴다(차단 id 를 처음 적는 것만 허용)
  end if;
  return new;
end $$;
drop trigger if exists band_ticket_guard on public.band_tickets;
create trigger band_ticket_guard before update on public.band_tickets for each row execute function public.band_ticket_guard();
