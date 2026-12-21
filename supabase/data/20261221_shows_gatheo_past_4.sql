-- ═══════════════ 지난 공연 옮기기 4건 (두둥 이벤트 1575 · 357 · 342 · 202) — 2026-12-21 ═══════════════
-- 출처: 두둥 공개 공연 페이지 https://dudoong.com/events/<번호> (게더링 GatheO 주최, 두둥에서 예매 진행)
-- 실행: Supabase 대시보드 → SQL Editor 에서 1회. 공연마다 따로 검사하므로 여러 번 실행해도 같은 공연을 두 번 넣지 않는다.
-- 방식은 20261221_show_b_sides_for_u.sql 과 같다 — 주최 팀 id 고정(v_pick), 제목+일시가 같은 공연이 있으면 건너뜀.
--
-- 값 정리
--   * 포스터·소개 속 세트리스트 이미지는 두둥 서버 대신 저장소 /img/shows/<날짜>-<이름>*.webp (1080px) — master 배포 뒤에 보인다.
--   * 소개에서 두둥 전용 예매 안내(입금 승인·취소 규정·예매 기간)와 문의 전화번호는 뺐다. 인스타그램 계정·세트리스트는 그대로.
--   * 정원 50 — 두둥 공개 페이지에 정원이 없어 임의로 넣은 값(지난 공연 화면엔 정원이 보이지 않음).
--   * 입금 계좌는 넣지 않는다(bank_info null).

-- 1575) 뭘다좋 (뭘 좋아할지 몰라서 다 ..) — 2026-08-16 17:00 KST · 클럽 AOR · 10,000원 · 사전예매 10,000원(현장 15,000원) → 가격 10,000. GatheO · 2월22일 · 크립톤 연합공연
do $$
declare
  v_pick uuid := 'd5da8f37-e3c9-4179-9be3-216d6e360df3'::uuid;   -- 주최 팀 id (2026-12-21 지정)
  v_host public.event_hosts%rowtype;
  v_id   uuid;
begin
  select * into v_host from public.event_hosts where id = v_pick;
  if v_host.id is null then raise exception '팀 id % 를 찾지 못했습니다.', v_pick; end if;
  select id into v_id from public.events where title = '뭘다좋 (뭘 좋아할지 몰라서 다 ..)' and starts_at = timestamptz '2026-08-16 17:00:00+09';
  if v_id is not null then
    raise notice '[1575] 이미 들어 있습니다: %', v_id;
    return;
  end if;
  insert into public.events
    (host_id, host_name, title, description, poster_url, venue, venue_address, venue_lat, venue_lng,
     starts_at, capacity, price, bank_info, max_per_booking, status)
  values
    (v_host.id, v_host.name, '뭘다좋 (뭘 좋아할지 몰라서 다 ..)', $desc$<h1><strong>뭘 좋아할지 몰라서 다 넣어봤는데 네가 좋아했으면 좋겠어...</strong></h1><blockquote><h4>GatheO X 二月二十二日 X Krypton 개성있는 3팀의 연합공연!</h4></blockquote><p><br></p><h4>[ 공연팀 ]</h4><p><br></p><p>- 게더링(GatheO) : @gathe__o (instagram)</p><p>- 2월22일(二月二十二日) : @band_feb22 (instagram)</p><p>- 크립톤(Krypton) : @krypton_official (instagram)</p><p><br></p><h4>[ 공연 안내 ]</h4><p><br></p><p>- 일시 : 2026년 8월 16일(일) 17시</p><p>- 장소 : 홍대 클럽AOR (마포구 와우산로 156 지하)</p><p>- 티켓 : 사전예매 - 10,000원 / 현장예매 - 15,000원</p><p><br></p><h1><strong>SET LIST</strong></h1><p><br></p><blockquote><h4>GatheO(게더링) <strong>[17:00 - 17:50]</strong></h4></blockquote><ul><li><p>시이나 링고(椎名林檎) - 마루노우치 새디스틱(丸の内サディスティック)</p></li><li><p>험프백(Hump Back) - 친애하는 소년이여(拝啓、 少年よ)</p></li><li><p>토게나시 토게아리(トゲナシトゲアリ) - 빈 상자(空の箱)</p></li><li><p>방과후 티타임(放課後ティータイム) - Singing!</p></li><li><p>요루시카(ヨルシカ) - 무풍, 누군가, 꽃에 취하다(夕凪、 某、 花惑い)</p></li><li><p>오렌지스타(Orangestar) - 내일의 밤하늘 초계반(アスノヨゾラ哨戒班) (Hebi Cover)</p></li><li><p>나나호시 관현악단(ナナホシ管弦楽団) - 발묘(抜錨) (Akane Lize Cover)</p></li></ul><p><br></p><blockquote><h4><strong>2월22일(</strong>二月二十二日<strong>) [17:50 - 18:40]</strong></h4></blockquote><ul><li><p>DAY6 - 한 페이지가 될 수 있게</p></li><li><p>WOODZ - Drowning</p></li><li><p>하현상 - 불꽃놀이</p></li><li><p>한로로 - 시간을 달리네</p></li><li><p>윤하 - 혜성</p></li><li><p>터치드 - Love is Dangerous</p></li><li><p>터치드 - Hi Bully</p></li><li><p>Metallica - Enter Sandman</p></li></ul><p><br></p><blockquote><h4><strong>크립톤(KRYPTON) [18:40 - 19:30]</strong></h4></blockquote><ul><li><p>크립톤 - Intro &amp; welcome</p></li><li><p>크립톤 - Empty swear</p></li><li><p>사자보이즈 - Soda Pop! (COVER)</p></li><li><p>크립톤 - 미친놈</p></li><li><p>크립톤 - 구름 지난</p></li><li><p>크립톤 - Shadow</p></li><li><p>에스파 - Rich man (COVER)</p><p><br></p></li></ul><p><img src="https://gatherallaround.com/img/shows/2026-08-16-mwoldajoh-setlist.webp" alt="세트리스트"><br></p><p><br></p><p>예매는 두둥(dudoong.com)에서 진행했습니다.</p>$desc$,
     'https://gatherallaround.com/img/shows/2026-08-16-mwoldajoh.webp',
     '클럽 AOR', '서울 마포구 와우산로 156, 지하', 37.5548493989394, 126.930412525507,
     timestamptz '2026-08-16 17:00:00+09', 50, 10000, null, 4, 'published')
  returning id into v_id;
  raise notice '[1575] 등록했습니다: % → https://gatherallaround.com/show/%', v_id, v_id;
end $$;

-- 357) Welcome to GatheO — 2024-11-16 15:30 KST · 홍대 카페 빈(CAFE BEEN) · 15,000원 · 15:30 사진전시·플리마켓, 17:00 밴드공연
do $$
declare
  v_pick uuid := 'd5da8f37-e3c9-4179-9be3-216d6e360df3'::uuid;   -- 주최 팀 id (2026-12-21 지정)
  v_host public.event_hosts%rowtype;
  v_id   uuid;
begin
  select * into v_host from public.event_hosts where id = v_pick;
  if v_host.id is null then raise exception '팀 id % 를 찾지 못했습니다.', v_pick; end if;
  select id into v_id from public.events where title = 'Welcome to GatheO' and starts_at = timestamptz '2024-11-16 15:30:00+09';
  if v_id is not null then
    raise notice '[357] 이미 들어 있습니다: %', v_id;
    return;
  end if;
  insert into public.events
    (host_id, host_name, title, description, poster_url, venue, venue_address, venue_lat, venue_lng,
     starts_at, capacity, price, bank_info, max_per_booking, status)
  values
    (v_host.id, v_host.name, 'Welcome to GatheO', $desc$<p>[ Welcome to GatheO ]</p><p><br></p><p>전시와 음악, 귀여운 굿즈까지 !</p><p>24년 11월 16일 GatheO을 플레이하세요.</p><p><br></p><p>▶ 일시 : 24.11.16. (토) 15:30 ~ 19:00</p><p>* 15시 30분 사진전시 및 플리마켓 오픈</p><p>* 17시 밴드공연 시작</p><p><br></p><p>▶ 장소 : 홍대 카페 빈(CAFE BEEN)</p><p>(서울 마포구 와우산로15길 24 1층 &amp; 2층)</p><p><br></p><p>▶ 티켓 : 15,000원 (1 FREE DRINK)</p><p><br></p><p>▶ 공연문의 : 인스타그램 @gathe__O</p><p><br></p><p>▶ 특이사항</p><p>* 건물 내 주차불가능</p><p>- 인근 공영주차장을 이용 부탁드립니다.</p><p>* 공연장 내 화장실이 협소할 수 있습니다.</p><p>* 음료 및 굿즈 등 내부 판매품은 조기소진될 수 있습니다.</p><p><br></p><hr><p><br></p><p>[ SET LIST ]</p><p><img src="https://gatherallaround.com/img/shows/2024-11-16-welcome-to-gatheo-setlist.webp" alt="세트리스트"><br></p><p><br></p><p>예매는 두둥(dudoong.com)에서 진행했습니다.</p>$desc$,
     'https://gatherallaround.com/img/shows/2024-11-16-welcome-to-gatheo.webp',
     '홍대 카페 빈(CAFE BEEN)', '서울 마포구 와우산로15길 24, 1층 & 2층', 37.5494632740884, 126.921837416965,
     timestamptz '2024-11-16 15:30:00+09', 50, 15000, null, 4, 'published')
  returning id into v_id;
  raise notice '[357] 등록했습니다: % → https://gatherallaround.com/show/%', v_id, v_id;
end $$;

-- 342) TOGETHER : To gather — 2024-10-19 17:30 KST · 프리버드 리부트(구 컨벤트펍) · 5,000원 · 1인 6매
do $$
declare
  v_pick uuid := 'd5da8f37-e3c9-4179-9be3-216d6e360df3'::uuid;   -- 주최 팀 id (2026-12-21 지정)
  v_host public.event_hosts%rowtype;
  v_id   uuid;
begin
  select * into v_host from public.event_hosts where id = v_pick;
  if v_host.id is null then raise exception '팀 id % 를 찾지 못했습니다.', v_pick; end if;
  select id into v_id from public.events where title = 'TOGETHER : To gather' and starts_at = timestamptz '2024-10-19 17:30:00+09';
  if v_id is not null then
    raise notice '[342] 이미 들어 있습니다: %', v_id;
    return;
  end if;
  insert into public.events
    (host_id, host_name, title, description, poster_url, venue, venue_address, venue_lat, venue_lng,
     starts_at, capacity, price, bank_info, max_per_booking, status)
  values
    (v_host.id, v_host.name, 'TOGETHER : To gather', $desc$<h1><strong>오로지 음악을 즐기기 위해, [TOGETHER : To gather]</strong></h1><blockquote><p><strong><em>"밴드 공연 할 사람, 여기 여기 붙어라!"</em></strong></p></blockquote><p><br></p><p>연합공연 [TOGETHER : To gather]은 합주 커뮤니티 GatheO(게더링)을 주축으로</p><p>다양한 음악을 즐기기 위해 모인 네 밴드가 함께 준비한 공연입니다.</p><p>시원한 가을바람과 함께 불어온 음악 소리, 여러분도 함께 모여 즐겨 보시는건 어떨까요?</p><hr><h4>[공연 안내]</h4><p>일시 : 2024년 10월 19일(토) 17시 30분</p><p>장소 : 홍대 프리버드 리부트(구 컨벤트펍)</p><p>*상수역이 가장 가깝고, 지도 어플에 [컨벤트펍](네이버) 또는 [클럽프리버드](카카오맵)를 검색해주세요!</p><p>티켓 가격 : 5,000원</p><p><br></p><hr><h4><strong>[SET LIST]</strong></h4><p><img src="https://gatherallaround.com/img/shows/2024-10-19-together-setlist.webp" alt="세트리스트"><br></p><p><br></p><p>예매는 두둥(dudoong.com)에서 진행했습니다.</p>$desc$,
     'https://gatherallaround.com/img/shows/2024-10-19-together.webp',
     '프리버드 리부트(구 컨벤트펍)', '서울 마포구 서교동 408-17, 지하 1층', 37.5493800350603, 126.921314685479,
     timestamptz '2024-10-19 17:30:00+09', 50, 5000, null, 6, 'published')
  returning id into v_id;
  raise notice '[342] 등록했습니다: % → https://gatherallaround.com/show/%', v_id, v_id;
end $$;

-- 202) 2024 GatheO 첫 단독공연 — 2024-05-18 14:30 KST · 카페 아이다호(idaho) · 10,000원 · 소개가 이미지뿐이라 이미지의 공연 안내를 글로 옮김
do $$
declare
  v_pick uuid := 'd5da8f37-e3c9-4179-9be3-216d6e360df3'::uuid;   -- 주최 팀 id (2026-12-21 지정)
  v_host public.event_hosts%rowtype;
  v_id   uuid;
begin
  select * into v_host from public.event_hosts where id = v_pick;
  if v_host.id is null then raise exception '팀 id % 를 찾지 못했습니다.', v_pick; end if;
  select id into v_id from public.events where title = '2024 GatheO 첫 단독공연' and starts_at = timestamptz '2024-05-18 14:30:00+09';
  if v_id is not null then
    raise notice '[202] 이미 들어 있습니다: %', v_id;
    return;
  end if;
  insert into public.events
    (host_id, host_name, title, description, poster_url, venue, venue_address, venue_lat, venue_lng,
     starts_at, capacity, price, bank_info, max_per_booking, status)
  values
    (v_host.id, v_host.name, '2024 GatheO 첫 단독공연', $desc$<h4>[ We are GatheO ! ]</h4><p>- 일시 : 2024년 5월 18일(토) 오후 2시 30분</p><p>- 장소 : 카페 아이다호(Cafe.idaho) · 서울 마포구 동교로 39 2층</p><p>- 티켓 : 10,000원 (음료 및 스낵 포함)</p><p>- 가까운 공영주차장(망원1·2공영주차장, 망원노상공영주차장)을 이용해 주세요.</p><p><br></p><p><img src="https://gatherallaround.com/img/shows/2024-05-18-we-are-gatheo-cover.webp" alt="We are GatheO"><img src="https://gatherallaround.com/img/shows/2024-05-18-we-are-gatheo-setlist.webp" alt="세트리스트"></p><p><br></p><p>예매는 두둥(dudoong.com)에서 진행했습니다.</p>$desc$,
     'https://gatherallaround.com/img/shows/2024-05-18-we-are-gatheo.webp',
     '카페 아이다호(idaho)', '서울 마포구 동교로 39, 2층', 37.55276067024895, 126.9066013906165,
     timestamptz '2024-05-18 14:30:00+09', 50, 10000, null, 4, 'published')
  returning id into v_id;
  raise notice '[202] 등록했습니다: % → https://gatherallaround.com/show/%', v_id, v_id;
end $$;
