-- ═══════════════ 지난 공연 옮기기: 「수록곡이 새록새록(B-sides for U)」 — 2026-12-21 ═══════════════
-- 출처: 두둥 공개 공연 페이지 https://dudoong.com/events/956 (2025-11-15 게더링 정기공연, 두둥에서 예매 진행)
-- 실행: Supabase 대시보드 → SQL Editor 에서 1회. 여러 번 실행해도 같은 공연을 두 번 넣지 않는다.
--
-- 왜 SQL 인가: 호스트 센터(/event-api create_event)는 「공연 일시는 미래여야」 해서 지난 공연을 등록할 수 없다.
-- 들어간 뒤에는 호스트 센터에서 다른 칸(소개·정원 등)을 고칠 수 있다(update_event 는 기존 포스터를 그대로 두면 검사하지 않음).
--
-- 값 정리
--   * 시작 2025-11-15 14:00 KST — 두둥 공연 정보는 14:30 이지만 소개글 공지(「2시30분에서 2시로 변경」)·포스터가 14:00. 공지 문구는 소개에서 뺐다.
--   * 가격 15,000원(음료 1잔 포함). 입금 계좌·두둥 전용 입장 안내(QR·마이페이지)·문의 전화번호는 옮기지 않았다.
--   * 정원 50 — 두둥 공개 페이지에 정원이 없어 임의로 넣은 값(지난 공연 화면엔 정원이 보이지 않음). 알면 아래 숫자를 고칠 것.
--   * 포스터는 저장소의 /img/shows/2025-11-15-b-sides-for-u.webp (두둥 원본 1600px JPEG → 1080px WebP). master 배포 뒤에 보인다.
--   * 주최 팀(event_hosts)은 이름에 「게더」 또는 「gathe」가 든 팀 하나를 고른다. 0개·2개 이상이면 아무것도 넣지 않고 알린다 —
--     그때는 0) 결과에서 고른 팀 id 를 1) 블록 맨 위 v_pick 에 넣고 다시 실행한다.

-- 0) 먼저 확인: 주최 팀 후보
select id, name, created_at from public.event_hosts
 where name ilike '%게더%' or name ilike '%gathe%'
 order by created_at;

-- 1) 넣기
do $$
declare
  v_pick uuid := 'd5da8f37-e3c9-4179-9be3-216d6e360df3'::uuid;   -- 주최 팀 id (2026-12-21 지정). 비우려면 null
  v_host public.event_hosts%rowtype;
  v_n    int;
  v_id   uuid;
begin
  if v_pick is not null then
    select * into v_host from public.event_hosts where id = v_pick;
    if v_host.id is null then raise exception '팀 id % 를 찾지 못했습니다.', v_pick; end if;
  else
    select count(*) into v_n from public.event_hosts where name ilike '%게더%' or name ilike '%gathe%';
    if v_n <> 1 then
      raise notice '주최 팀 후보가 %개라 넣지 않았습니다. 0) 결과에서 팀 id 를 골라 v_pick 에 넣고 다시 실행하세요.', v_n;
      return;
    end if;
    select * into v_host from public.event_hosts where name ilike '%게더%' or name ilike '%gathe%';
  end if;

  select id into v_id from public.events
   where title = '수록곡이 새록새록(B-sides for U)' and starts_at = timestamptz '2025-11-15 14:00:00+09';
  if v_id is not null then
    raise notice '이미 들어 있습니다: %', v_id;
    return;
  end if;

  insert into public.events
    (host_id, host_name, title, description, poster_url, venue, venue_address, venue_lat, venue_lng,
     starts_at, capacity, price, bank_info, max_per_booking, status)
  values
    (v_host.id, v_host.name, '수록곡이 새록새록(B-sides for U)', $desc$<h3><strong>타이틀만 기억하는 dirty한 세상?</strong></h3><hr><p><br></p><ul><li><p>정말 소중하고 나만 알고 싶은 멋진 수록곡들을 우리가 소개해줄게.</p></li></ul><ul><li><p>수록곡 위주의 셋리스트로 구성하여 음악의 폭을 한층 더 넓혀줄 공연 !</p></li></ul><h3><br></h3><h4><strong>11.15. (토) 오후 2시</strong></h4><p><strong>@ 언플러그드 라운지 (와우산로29길 15 2층)</strong></p><p><br></p><blockquote><h1><strong>팀 소개</strong></h1></blockquote><p><br></p><h3><strong><em>명하</em></strong></h3><p><br></p><p>장범준 - 내 마음이 그대가 되어</p><p>あいみょん - マリーゴールド</p><p><br></p><ul><li><p>보컬, 기타 조명하</p></li><li><p>한 대의 기타, 한 사람의 목소리, 그리고 여러분 — 이 조합이면 충분합니다.</p></li></ul><p><br></p><hr><p><br></p><h3><strong><em>최용석의 이랏샤이</em></strong></h3><p><br></p><p>SPYAIR - 雨上がりに咲く花</p><p>Vaundy - CHAINSAW BLOOD ('체인소 맨' OST)</p><p>Official髭男dism - 115万キロのフィルム</p><p><br></p><ul><li><p>보컬 최용석, 기타 유동현, 베이스 조명하, 키보드 김가희, 드럼 이아현</p></li><li><p>이랏샤이마세! 이영지의 레인보우, 박보검의 칸타빌레의 뒤를 이을"수도 있는" 고(?)품격 제이락 팀 [최용석의 이럇샤이]입니다.</p><p>모두가 알 법한 유명한 곡부터 감성 두 스푼 넣은 숨은 명곡까지 오마카세로 내어드립니다!</p></li></ul><p><br></p><hr><p><br></p><h3><em>청춘파도</em></h3><p><br></p><p>라쿠나 - Far Away</p><p>설 - 옥상에서 춤을</p><p>딕펑스 - VIVA 청춘</p><p><br></p><ul><li><p>보컬 이호준, 기타 변종현, 김영찬, 베이스 노희지, 키보드 주윤겸, 드럼 황진훈</p></li><li><p>여유와 열정이 담긴 음악으로 여러분의 하루를 특별하게 만들어 드릴 팀, 청춘파도 입니다.</p><p><br></p></li></ul><hr><p><br></p><h3><strong><em>잡식성</em></strong></h3><p><br></p><p>불독맨션 - Destiny</p><p>김현철 - 왜그래</p><p>넬 - Promise Me</p><p><br></p><ul><li><p>보컬 최경수, 기타 장한영, 베이스 박재규, 키보드 황은진, 드럼 송석현</p></li><li><p>편식 없는 다양한 선곡으로 맛있고 재미있는 무대를 보여 드리겠습니다!</p></li></ul><p><br></p><hr><p><br></p><h3><strong><em>애매한 열정</em></strong></h3><p><br></p><p>wave to earth - annie.</p><p>지소쿠리클럽 - Falling Down</p><p><br></p><ul><li><p>보컬 김영찬, 기타 장한영, 베이스 나승우, 키보드 김예인, 드럼 전재원</p></li><li><p>어영부영 모여서 얼렁뚱땅 하게 된 팀이지만 누구보다 재밌게 연주하고 있습니다.</p></li></ul><p><br></p><hr><p><br></p><h3><strong><em>노상숭배</em></strong></h3><p><br></p><p>이승윤 - 캐논</p><p>이승윤 - 역성</p><p>이승윤 - 폭포</p><p><br></p><ul><li><p>보컬 최용석, 기타 이성호, 양우철, 베이스 노희지, 키보드 김가희, 황은진, 드럼 이정우</p></li><li><p>팀 베이시스트가 이승윤을 너무 좋아해서 만든 팀. '노희지의 상습숭배' 라는 뜻입니다.</p><p><del>노희지가 맨날 페스티벌가서 바닥에 무릎꿇고 숭배하다가 무릎에 물도 차버렸다는 이야기..</del></p></li></ul><p><br></p><hr><p><br></p><h3><strong><em>단밤</em></strong></h3><p><br></p><p>데이브레이크 - 단발머리</p><p>버스커버스커 - 밤</p><p>애쉬그레이 - Hello Mr. My Yesterday</p><p><br></p><ul><li><p>보컬 최경수, 기타 장한영, 조명하, 베이스 우현주, 키보드 주윤겸, 드럼 황진훈</p></li><li><p>추억은 늘 가을밤에 떠오르듯 달빛 아래 스며든 설렘을 노래합니다. 저희는 추억을 그리는 청춘의 밤 입니다.</p></li></ul><p><br></p><hr><p><br></p><h3><strong><em>델리만쥬</em></strong></h3><p><br></p><p>전기뱀장어 - 미로</p><p>델리스파이스 - 항상 엔진을 켜둘께</p><p>델리스파이스 - 챠우챠우</p><p><br></p><ul><li><p>보컬 이호준, 기타 김영찬, 베이스 노희지, 키보드 황은진, 드럼 조명하</p></li><li><p>뜨거울때도, 차가울때도 맛있는 델리만쥬처럼. 지친 일상에 달콤한 위로를 주는 델리만쥬입니다.</p></li></ul><p><br></p><blockquote><h1><strong>티켓 안내</strong></h1></blockquote><p>티켓 15,000원 (음료 1잔 포함) · 예매는 두둥(dudoong.com)에서 진행했습니다.</p>$desc$,
     'https://gatherallaround.com/img/shows/2025-11-15-b-sides-for-u.webp',
     '언플러그드 라운지', '서울 마포구 와우산로29길 15, 2층', 37.554833179163424, 126.9288971620456,
     timestamptz '2025-11-15 14:00:00+09', 50, 15000, null, 4, 'published')
  returning id into v_id;
  raise notice '등록했습니다: % (주최 %) → https://gatherallaround.com/show/%', v_id, v_host.name, v_id;
end $$;
