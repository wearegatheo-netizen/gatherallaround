-- 공간 대관 안내 문자 2종(2026-11-30)
--   guide_sms_sent_at     : 「공간 사용 안내」(이용 2일 전, 출입 번호 포함) 발송 시각 — 건당 1회 선점
--   checkout_sms_group_id : 「퇴실 안내」(종료 10분 전) 솔라피 예약 발송 그룹 ID — 취소·시간 변경 때 이 ID 로 예약을 취소
--   checkout_sms_at       : 그 예약 발송 시각
-- 컬럼이 없으면 두 문자 모두 나가지 않는다. 여러 번 실행해도 안전.
alter table public.performance_bookings add column if not exists guide_sms_sent_at timestamptz;
alter table public.performance_bookings add column if not exists checkout_sms_group_id text;
alter table public.performance_bookings add column if not exists checkout_sms_at timestamptz;

-- 이 기능을 켜기 전에 이미 지나간 예약에는 보내지 않도록 표시(오늘 이전 이용일)
update public.performance_bookings
   set guide_sms_sent_at = now()
 where guide_sms_sent_at is null and date::text < to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');

-- 달력용 공개 컬럼 grant(20261110_gatheo_lockdown) 에는 넣지 않는다 — 새 컬럼은 서버(service role)만 읽고 쓴다.
