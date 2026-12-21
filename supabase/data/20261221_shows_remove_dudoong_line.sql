-- ═══════════════ 지난 공연 소개에서 「예매는 두둥(dudoong.com)에서 진행했습니다」 문구 지우기 — 2026-12-21 ═══════════════
-- 20261221_show_b_sides_for_u.sql · 20261221_shows_gatheo_past_4.sql 을 이 문구가 든 판으로 이미 실행했을 때 1회.
-- (두 파일은 이제 문구 없이 넣는다 — 아직 실행 전이면 이 파일은 필요 없고, 실행해도 바뀌는 행이 0개라 무해하다.)
--   * 수록곡이 새록새록: 「티켓 15,000원 (음료 1잔 포함) · 예매는 두둥…」 → 「티켓 15,000원 (음료 1잔 포함)」
--   * 나머지 4건: 맨 끝 빈 줄 + 문구 줄을 통째로 삭제
update public.events
   set description = replace(replace(description,
         ' · 예매는 두둥(dudoong.com)에서 진행했습니다.', ''),
         '<p><br></p><p>예매는 두둥(dudoong.com)에서 진행했습니다.</p>', ''),
       updated_at = now()
 where description like '%예매는 두둥(dudoong.com)에서 진행했습니다.%'
returning title;
