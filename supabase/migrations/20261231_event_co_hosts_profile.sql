-- ═══════════ 공연 상세 「참여 팀」: 공동 팀의 소개·SNS 도 공개 조회에 — 2026-12-31 ═══════════
-- 실행: Supabase SQL Editor 에서 한 번(여러 번 실행해도 괜찮음). 사이트 배포 뒤 실행.
-- 실행 전에도 화면은 동작한다(공동 팀은 이름·로고만 나옴).
-- 팀 소개·SNS 는 주최 팀 것(event_host_profiles)을 이미 공개하는 정보와 같은 종류 — 개인정보 없음.
create or replace view public.event_co_hosts_public as
  select ect.event_id, eh.id as host_id, eh.name, eh.logo_url, eh.bio, eh.sns
  from public.event_co_teams ect
  join public.event_hosts eh on eh.id = ect.host_id;
grant select on public.event_co_hosts_public to anon, authenticated, service_role;
notify pgrst, 'reload schema';
