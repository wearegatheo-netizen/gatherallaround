# CLAUDE.md

이 저장소에서 작업할 때 지켜야 할 규칙과 과거 실수에서 얻은 교훈을 기록합니다.

## 프로젝트 개요
- **파일 구조(2026-11-10 분리)**: `index.html`(마크업 + 머리 인라인 스크립트, 약 1,250줄) + **`css/app.css`**(본 스타일) + **`js/app-1-core.js … app-8-shows.js`**(본 스크립트 8개: core 로그인·gw·홈 / gatheo 예약·멤버·일정 / admin 관리자·시간차단 / perf 공간 대관 / community 커뮤니티·테스트 / band 고정 합주팀 / members 가입·투표·푸시·문서·게시판 / shows 부팅·공연 예매·호스트) + **`shared/rules.js`**(서버 함수와 공용 규칙).
  js 파일은 index.html 이 **번호 순서대로 읽는 클래식 스크립트**라 전역(함수·let/const)을 그대로 공유한다 — 이 문서의 함수 이름은 `grep -rn "function 이름" js/` 로 찾는다(예전 설명의 「index.html 의 …」 는 대부분 js/ 안).
  규칙: ① **고친 뒤 `node tools/stamp-assets.mjs`** — index.html 의 `?v=<내용 해시>` 갱신(카톡 인앱 등이 같은 주소의 파일을 붙잡는 문제; `tests/assets-unit.mjs` 가 안 맞으면 실패) ② 최상위에서 바로 실행되는 코드가 **뒤 번호 파일의 함수**를 부르면 안 된다(함수 끌어올림은 파일 안에서만 — 지금 즉시 호출은 마지막 파일의 `initTheme()` 하나, 테스트가 검사) ③ 자산 주소는 절대 경로(`/js/…`) ④ 새 파일은 `app-9-이름.js` 처럼 번호를 잇고 index.html 에 태그 추가.
  문법 확인은 `node --check js/app-N-*.js`. 분리에 쓴 1회용 도구는 scratchpad `split/split.js`(acorn 으로 최상위 문장 경계·전이 호출 위험 분석).
- 백엔드: Supabase (`profiles`, `reservations`, `schedules`, `schedule_attendees`, `performance_bookings`,
  공연 예매: `event_hosts`/`events`/`event_tickets`/`event_ticket_seats`(매수별 QR·좌석 체크인) + `event_seats` 뷰)
- 공연 예매(두둥식, `#shows`/`#host` 라우트): 읽기만 anon, **쓰기는 전부 `functions/event-api.js`**
  (service role, 호스트 인증은 카카오 access token을 kapi.kakao.com에서 서버 검증).
  PII 테이블(event_hosts/event_tickets)은 anon RLS 정책 없음. 좌석 정합성은 `book_event_ticket` RPC(FOR UPDATE)만.
  **지난 공연 옮기기(2026-12-21, 두둥 이벤트 956·1575·357·342·202 — 게더링 주최 팀 id `d5da8f37-…` 고정 `v_pick`)**: `create_event` 는 미래 일시만 받으므로 지난 공연은 SQL(`supabase/data/20261221_show_*.sql`·`…_shows_gatheo_past_4.sql` — 제목+일시가 같으면 건너뜀)로 넣는다. 소개에서 두둥 전용 예매 규정·문의 전화번호는 뺀다(「예매는 두둥에서 진행」 같은 출처 문구도 넣지 않음 — 2026-12-21 요청, 이미 넣은 행은 `…_shows_remove_dudoong_line.sql`), 소개 속 두둥 이미지(세트리스트)도 저장소로 옮긴다.
  포스터는 저장소 `img/shows/<날짜>-<이름>.webp`(1080px)에 두고 `https://gatherallaround.com/img/shows/…` 절대 주소(OG 용) — **master 배포 뒤 SQL 실행**. `update_event` 는 기존 포스터를 그대로 보내면 접두 검사를 하지 않아(바꿀 때만 `posterOk`) 이런 공연도 호스트 센터에서 고칠 수 있다.
  QR 티켓 = `/host/checkin/{code}` 딥링크(경로형, 2026-11-05 — 예전 `#host/checkin/` QR 도 동작) (vendor/qrcode-generator 자체 호스팅).
  **포스터 꾸미기 작품을 공연 포스터로**(2026-10-13): 공연 등록 폼 [🎨 포스터 꾸미기에서 가져오기](`openWappenPosterPicker`) — 같은 출처라 `localStorage.wappen_session` 을 그대로
  `/wappen-api {action:'my_content', session}` 에 보내 내 작품(`preview_url` 있는 것)을 격자로, 고르면 `_hostState.posterUrl` = 미리보기(1080px JPEG) URL(`pickWappenPoster`, `#evPosterPreview` 썸네일).
  세션 없음/401 → 로그인 안내 + [포스터 꾸미기 열기](새 탭). 서버 `posterOk`(event-api)는 `community-images/events/` 와 `wappen/previews/` 두 접두만 허용(`POSTER_PREFIXES`).
  **공연 공유**는 경로형 `/show/<id>`(`functions/show/[id].js`) — 크롤러(kakaotalk-scrap 등)에는 포스터·제목·일시 OG 페이지, 사람에게는
  루트 셸에 `<base href="/">`+`history.replaceState('/#shows/<id>')` 를 넣어 200 으로(302+해시 금지, 인앱이 해시를 버림). 상세 [🔗 공유] = `shareShow(id)`
  (navigator.share → 클립보드 폴백). 숨김 공연은 기본 OG. index.html 머리 스크립트가 `/show/<id>` 정적 폴백도 해시로 치환. 셸 자산은 절대 경로만 쓸 것(`/vendor/…`).
- **티켓 양도(링크 방식, 2026-10-20)** — 마이그레이션 `20261020_ticket_transfer.sql`(`event_ticket_transfers` + `event_tickets.transferred_from/transferred_from_name/transferred_at` + `event_ticket_seats.transferred_from_name`).
  규칙: **입금 확정(confirmed)·공연 전·미입장·미취소 좌석만**, 링크는 **48시간·1회용**(토큰 24자, DB 엔 sha256 해시만 — 평문은 이 세션 `_showsState.transferLinks` 에만, 잃으면 취소 후 새로), 직접 지정 방식 없음.
  서버(`event-api`, 전부 공개 액션): `create_transfer {code, phone, seat_code}` → `{token, expires_at}` / `cancel_transfer` / `transfer_info {token}`(상태 pending|claimed|cancelled|expired|started|unavailable, 가려진 이름 `maskName`, 계좌 없음) /
  `claim_transfer {token, name, phone}`: 토큰을 `status=eq.pending` 조건부 PATCH 로 **선점** → ① 받는 사람의 같은 공연 활성 예매가 있으면 그 예매에 좌석 합침(qty+1, 원 예매는 qty−1 또는 활성 좌석이 없으면 `cancelled`+`transferred_at`로 닫음)
  ② 원 예매 활성 좌석이 1장이면 **통째 명의 변경**(buyer_name/phone·예매번호 재발급) ③ 아니면 **새 예매(1매·confirmed, transferred_from)** 로 분리 + 좌석 이동 + 원 qty−1. 좌석 코드는 항상 **재발급**(원 QR 무효, 체크인은 좌석 코드라 추가 차단 불필요).
  본인 번호 → 409 `self`, 실패 시 토큰 되돌림(`revert`). `lookup` 응답에 `transfers`(대기·완료, 만료는 lazy 로 `expired`), 좌석·예매 취소 시 대기 링크는 `voidPendingTransfers` 로 정리.
  **양도받은 좌석·예매는 받는 사람이 직접 취소 불가**(`cancel_seat`/`cancel` 409 `transferred`, 호스트 취소는 가능) — 환불은 호스트와. 재양도는 같은 규칙으로 허용.
  화면: 티켓 좌석 블록 [양도] → `openTransferSheet`(gtSheetOpen) → `createTransferLink` → 링크 `/shows/claim/<토큰>`(경로형, = `#shows/claim/<토큰>`) 공유(`shareTransferLink` navigator.share → 복사)·[링크 취소](`cancelTransferLink`), 대기 중 좌석은 `.tk-pend`,
  완료된 좌석은 「양도 완료 → 이*희」 블록(좌석 목록엔 없음, `transfers` 로 그림). 받는 사람 `renderTransferClaim(token)`(라우트 `shows/claim/<24자>`, `_TRANSFER_TOKEN_RE`) → `claimTransfer` → 바로 티켓 화면.
  양도받은 티켓은 머리에 🎁 표식·취소 버튼 없음(`_ticketTransferred`), 호스트 명단은 「양도받음 · 원예매 OOO」 칩·좌석 번호에 `·양도`. 테스트 `tests/event-api-unit.mjs` 13절·`tests/ui-shows.js` 4b절, 캡처 scratchpad `shows/shoot-transfer.js`.
- **공연 예매·공간 대관·호스트 센터 머리·레이아웃(2026-10-16, 커뮤니티·게더링 개편 반영 — 탭 성격별로 다르게)**: 세 화면 모두 큰 제목 헤더(`.perf-header`, 삭제됨) 대신
  **앱 바 `.sec-bar > .cm-bar`**(뒤로 `.cm-ib`·KkuBulLim 제목·`.cm-pill`·SVG 모드 버튼 `theme-toggle-svg` — `applyTheme` 가 textContent 를 건드리면 안 됨; 폭은 `.w1100`(대관)/기본 920(공연)/`.w720`(호스트)).
  **공연 예매**(두둥식 발견·전환): 포스터 격자 `.show-grid` 유지(2열/≥600px 3열/≥900px 4열) — 카드 칩은 포스터 왼쪽 위(`_sxChip`, `.cm-chip d/ok/warn/sold/closed`, `_seatInfo().cls`), 지난·마감은 `.closed` 흐림.
  목록은 알약 탭 `#showsListTabs .cm-seg`(다가오는/지난 + 수) → 한 줄 `.sx-sub`(「다가오는 N개 · 예매 가능 N개」 + [호스트 센터] 링크, ≤480px 은 안내문 숨김) → 검색 `.sx-search` → 격자; [내 티켓 조회]는 앱 바 알약 `#showsTicketBtn`.
  상세 = 커뮤니티 상세 골격: `.cm-top`([‹ 공연 목록]·[공유]) → `.cm-hero.sx-hero`(포스터 `.sx-poster` 3:4, ≥768px 왼쪽 320px) → `.cm-eyebrow`(D-day·잔여석 칩 + `_showDateLong`) → `.cm-title` → `.cm-place` →
  `.cm-stats`(가격·잔여석/정원·예매 마감|오픈) → `.cm-rows`(주최·장소(+지도 링크)·결제) → `.cm-sec` 주최 팀(`.sx-host`)·오시는 길(`#showMap`)·공연 소개(`.cm-desc.docs-card-content`) → **고정 바 `.cm-sticky`**(가격 + [예매하기] `#showBookOpenBtn`, 불가면 비활성 라벨).
  예매 폼은 `#bookSheetWrap.cm-sheet-wrap.hidden`(DOM 에 미리 있음, 입력 id 종전 `showName/showPhone/showQty/showAnswer-i/showPrivacyAgree`) — `openBookingSheet()` 가 hidden 제거+`.on`+`body.cm-sheet-open`+Esc, `closeBookingSheet()` 는 popstate·`_hideAllScreens` 도 부른다.
  `_sxSheetReset()` 을 목록·상세·티켓 화면 머리에서 불러 스크롤 잠금이 남지 않게. 티켓 조회는 `.cm-form`(`findCode/findPhone`).
  **공간 대관**(예약 퍼널): 단계 표시 `_perfStepsHTML(1|2|3)`(`.sx-steps`, 조회 화면엔 없음) → 달력 카드 `.gt-card`(머리 `.perf-cal-head`: 알약 `.gt-seg` [월간|주간] — id `perfCalMonthBtn/WeekBtn`·`.active` 토글은 `setPerfCalView` 그대로 + ‹ › 원형 `.perf-cal-nav`)
  → 인원 카드 `#perfHeadcountSection` → 공간 소개 카드 → 요금 띠 `.cm-stats.sx-rate`(평일/주말/최소 3시간 + `.sx-note`) → `<details class="sx-acc">` 유의사항·환불 규정(접힘, summary 에 요약).
  범위가 완성되면 **고정 바 `#perfStep1Next.cm-sticky`**(`#perfStickyFee` = 날짜·시간 / 금액·시간·인원, `renderPerfFee` 가 채움; `_perfCalOnChange` 가 flex 로 켜고 `#perfStep1Pad` 도 함께, 처음 완성 때 인원 카드로 `scrollIntoView`).
  2단계는 `[‹ 날짜·시간 다시 선택]` + 요약 띠(`#perfSummaryHeadcount` 는 「N명」만, 관람객 미정은 `#perfSummaryTbd`) + 폼(제출 버튼 하나), 조회는 `.cm-form`. 앱 바 알약 `#perfLookupTopBtn`.
  **호스트 센터**(관리 콘솔): 알약 탭 `_hostTabBar()` → `.cm-seg`(공연 관리/팀 관리), 요약은 `.gt-tiles`(예정 공연·예매 매수(대기)·확정 매출), 로그인 카드 `.host-card.sx-login`, 폼 머리 [‹ 대시보드]는 `.cm-top`.
  `.host-card` 는 gray-200·16px 로 통일. 캡처 scratchpad `shows/shoot-after.js`(`W/H/OUT/TAG/DARK`), 테스트 `tests/ui-shows.js`(알약 탭·앱 바 알약 확인)·`tests/ui-host.js`.
- 가수·곡 검색(마이페이지 음악 취향·팀 연습곡): 두 축을 **브라우저 `musicSearch(q,type,limit)`** 가 합친다 —
  ① 애플 iTunes 브라우저 직접 호출(`_appleMusicSearch`; Workers 에서 부르면 애플이 429 로 막음, 실측) — **곡 = US 스토어 검색 + KR 스토어 lookup**(2026-12-03, `_appleSongSearch`):
     KR 스토어는 곡 **검색**(entity=song)만 0건이고 **id 조회(`/lookup?id=…&country=KR&lang=ko_kr`)는 정상**이라, US 스토어에서 곡을 검색해(전체 곡, 한글 검색어도 됨·표기는 영문) 받은 trackId 들을 KR lookup 으로 한글 제목·가수로 바꾼다(KR 에 없는 id·lookup 실패는 US 표기 그대로). 여기에 종전 **KR 뮤직비디오** 결과를 뒤에 붙인다. 가수 검색은 이 곡·뮤직비디오의 가수 이름에서 뽑는다. 검색 한 번에 애플 호출 3회(분당 약 20회 제한 — 버튼 검색이라 여유).
  ② **Deezer**(무료·키 없음, CORS 없음)는 `functions/music-search.js` 프록시(`/search/track|artist`, 오류가 HTTP 200 본문 `error`로도 옴 — 쿼터 code 4, no data 800은 빈 결과).
  2026-09-28 iTunes KR 스토어 `entity=song` 결과가 전부 0건으로 바뀌어(코드 변경 없이 깨짐) 교체. 스포티파이는 앱 소유 계정 **프리미엄 필수**(403)라 같은 날 Deezer 로 교체(SPOTIFY_* 환경변수 미사용).
  합치기 `_mergeMusicResults`(애플 먼저 75%까지·정규화 키 중복 제거), 결과 없음·실패 시 입력값 그대로 등록하는 칩/줄.
  서버 함수는 우리 출처만(Sec-Fetch-Site/Origin/Referer), q≤60자, 1일 캐시(Deezer IP 쿼터 5초 50회 보호), 실패는 **500** JSON(502 는 Cloudflare 가 본문을 가림).
  상태는 `functions-diagnostics` 워크플로로 확인(「iTunes Search API」 단계에 US 검색→KR lookup 건수). 테스트 `tests/ui-music-search.js`(6). 멜론·바이브 등 국내 서비스의 비공개 검색 주소는 쓰지 않는다(공식 공개 API 만).
- **경로형 섹션 주소(2026-11-05, 「모든 링크 # 빼도 연결」)**: 인스타 프로필 링크·카톡 인앱 브라우저가 URL 의 `#해시`를 버려 `/#perf` 같은 링크가 포털에서 멈췄다.
  SPA 섹션(`_NAV_PAGES`: gatheo·band·band-news·community·perf·shows·host)의 **모든 해시 주소를 경로로도 받는다** — `/perf` = `/#perf`, `/band/times`, `/shows/ticket/<코드>`, `/gatheo/board/<id>`, `/community/test` …
  서버 `functions/_middleware.js`(`appRouteFromPath` → `appRouteResponse`): GET/HEAD 이고 첫 세그먼트가 섹션이면 루트 셸(`env.ASSETS` `/`)을 그 URL 에서 200 으로 내고 `<head>` 머리에
  `history.replaceState(null,'','/'+location.search+'#<경로>')` 를 넣는다(`appShellWithRoute`, 섹션별 og:title·description·url `SECTION_OG`). **`<base>` 는 넣지 않는다**(넣으면 이후 `'#…'` 상대 replaceState 가 쿼리를 떨굼; 셸 자산은 전부 절대 경로 — `music.json` 도 `/music.json` 로 고침).
  세그먼트는 `[A-Za-z0-9_-]{1,64}`·최대 4단만 옮기고(스크립트 문자열 안전) 아니면 섹션까지 절단, 딥링크 형식 검증은 라우터 `_pageFromHash` 그대로. `/shows/<uuid>`·`/community/meeting/<uuid>` 는 `show/[id].js`·`meet/[id].js` 의 onRequest 에 맡겨 포스터 OG 까지 같게.
  ASSETS 가 없으면 `next()`(Cloudflare 정적 SPA 폴백 — 루트에 404.html 이 없어 모르는 경로에 index.html 200) + **index.html 머리 인라인 스크립트가 같은 치환**(대소문자 무시, 끝 슬래시 허용). 섹션이 아닌 경로(`/nope`)는 포털 그대로.
  주소창은 종전처럼 `/#perf` 로 바뀐다(라우터·`_pushNav` 는 해시 그대로 — 손대지 않음). 사이트가 만드는 링크는 경로형: 게시글 링크 복사·티켓 양도 링크·체크인 QR·모임장 수락 메일(`/meet/<id>`). 공유 버튼(`/show/<id>`·`/meet/<id>`)·쿼리형 초대(`?hostjoin=`·`?eventjoin=`)는 종전 그대로.
  새 섹션을 `_NAV_PAGES` 에 추가하면 `APP_SECTIONS`(미들웨어)·머리 스크립트 정규식도 같이. 테스트 `tests/middleware-unit.mjs`(경로형 절)·`tests/ui-path-routes.js`(정적 폴백/미들웨어 셸 두 방식, 가짜 출처 route).
- 부팅·세션 복원(`initSession`): 루트(포털)로 들어오면 저장된 세션(Supabase 이메일 = 게더링 회원/합주팀 공용, 카카오 캐시 `gaa_kakao_uid`)을
  **상태만 복구하고 화면은 포털**에 둔다(2026-10-06, 직전 계정 화면이 바로 뜨던 문제). 포털의 [게더링]/[고정 합주팀] 버튼(`showGatheoSection`/`showBandSection`)이
  복구된 세션이 있으면 로그인 폼 대신 `loginUI`/`loginBandUI` 로 바로 진입. 섹션 딥링크·새로고침(`#gatheo/…`, `#band`)은 종전처럼 바로 그 화면
  (`checkEmailUserApproval(user, {target})`, 다른 구역·공개 섹션이면 `_finishBoot()`). `_gatheoEntered` 로 "세션만 복구" 와 "loginUI 실행(데이터 로딩)" 을 구분 —
  라우터가 미진입 세션이면 `loginUI` 를 부른다. 명시적 로그아웃은 `gaa_portal_required` 로 다음 부팅에서 세션 해제.
  **⚠ 직통 주소가 포털로 튕기던 버그(2026-11-25)**: 딥링크 부팅은 `_pendingRoute` 에 경로를 두고, 인증이 끝나지 않을 때를 대비한 **1.5초 폴백 타이머**가 `applyPendingRoute()`(경로를 적용하며 `_pendingRoute=null`)를 부른다.
  로그인해 둔 사람(카카오 캐시 `gaa_kakao_uid`·이메일 세션)은 프로필 확인이 `/gatheo-api` 왕복이라 1.5초를 넘기곤 했고, 뒤늦게 도착한 `_finishBoot()` 가 「`_pendingRoute` 없음 → `showPortal()`」 로 섹션을 덮고 주소의 `#perf` 까지 지웠다(비로그인 방문자는 인증이 즉시 끝나 안 걸림 → 테스트에 안 잡혔다).
  지금 `_finishBoot()` 는 **주소가 포털일 때만**(`_pageFromHash()==='portal'`) 포털을 띄운다 — 폴백이 이미 적용했거나 기다리는 사이 사용자가 타일을 눌러 섹션에 들어갔으면 화면을 건드리지 않는다. **부팅 끝에서 `showPortal()` 을 조건 없이 부르는 코드를 새로 넣지 말 것.**
  같이: 승인 대기 멤버가 공개 섹션 주소(`_bootPublicTarget(target)`: portal·gatheo·band 가 아닌 곳)로 들어오면 「승인 대기」 화면 대신 그 섹션(`_finishBoot`). 테스트 `tests/ui-path-routes.js`(35 — `open(mode, path, {delay, status})` 로 저장된 로그인 + 느린 프로필 확인을 흉내), 운영 서버 응답·`/gatheo-api` 속도는 `functions-diagnostics` 워크플로 「직통 주소」 단계.
- **포털(2026-10-08 개편, 10-09 포토 마스트헤드)**: 카드 맨 위를 공간 사진이 꽉 채우고(4:3, `#portal-page` 패딩만큼 음수 마진 — 모바일 16/14px 과 짝) 그 위에
  흰 워드마크(`.portal-brand` 1.3rem)·유리 모드 버튼(`.portal-hero-toggle`, SVG 달/해를 `body.dark` 로 전환 — `applyTheme` 가 이 버튼 textContent 를 건드리면 안 됨),
  아래쪽에 헤드라인 "밴드를 위한 아늑한 공간"(`.portal-hero-cap b` 1.45rem/모바일 1.35rem)+한 줄 설명, 점은 사진 바닥 가운데. 별도 상단 줄·태그라인 줄·분리선 없음
  (레퍼런스: 당근·토스식 얇은 바 vs 호텔·스튜디오식 포토 마스트헤드 중 후자 채택, 시안 A~G 거쳐 F). 그 아래 「누구나 이용」 타일 2×2(커뮤니티=파란 강조·공간 대관·공연 예매·와펜)·
  「멤버 전용」 점선 패널(게더링·고정 합주팀, 글 좌측 정렬)·바닥 연락처(인스타그램 `PORTAL_INSTAGRAM_URL` 비면 숨김, [전화 문의]=`copyPortalPhone()` 번호 복사+토스트, 실선 구분·회색 알약).
  타일/패널 버튼(`.portal-tile`/`.portal-mbtn`/`.portal-pill`)은 포털 전용 컴포넌트로 gaa-btn 의 의도적 예외. 히어로는 `initPortalHero()` 가 `PERF_SPACE_PHOTOS` 와
  같은 이름의 **경량 WebP `img/portal/<이름>.webp`**(가로 960px, `tools/make-portal-hero.js` 로 생성 — 원본 0.7~3.6MB 금지)를 4초마다 크로스페이드,
  다음 장만 그때 내려받고 포털이 안 보이면 멈춤. 사진이 없거나 실패하면 숨기지 않고 `.noimg` 어두운 배경(워드마크·버튼·헤드라인은 남아야 함). 대관 사진을 추가하면 webp 도 같이 넣을 것.
  히어로 클릭 = 공간 대관(`role=button`, Enter/Space — `event.target===this` 로 버튼에서 올라온 키는 무시, 버튼은 click/keydown 전파 차단).
- **로그인 뒤 원래 페이지로 복귀(2026-10-29, 리더즈 회의 건의)**: 게시글 딥링크 `#gatheo/board/<uuid>`(라우터 `_pageFromHash`, 글마다 [🔗 링크 복사]=`copyBoardPostLink` — 카톡 공지에 붙이는 링크, 2026-11-05부터 경로형 `/gatheo/board/<uuid>` 로 복사).
  비로그인으로 `#gatheo/…` 에 들어오면 `_routeToPage` 가 `_pendingGatheoSub`(메모리) + `sessionStorage.gaa_return_to`(`_saveReturnTo`)에 경로를 남기고, `handleLogin` 도 카카오 로그인 직전에 저장한다
  (인앱 브라우저는 팝업 대신 리다이렉트로 로그인해 해시·메모리가 날아감 — 호스트 센터 `gaa_return_host` 와 같은 이유). `initSession` 머리에서 `gaa_return_to` 가 있으면 해시를 복원하고, 카카오 토큰이 살아 있고
  `gaa_kakao_uid` 가 아직 없으면 `_completeKakaoLogin()`(handleLogin 성공 처리를 분리한 것)으로 로그인을 마저 한다. `loginUI` 가 `_takeReturnTo()` 로 소비해 탭·글(`gtOpenPost`)로 이동, `location.search` 를 지울 때 해시는 남긴다.
- **게시판 상단 고정(2026-10-29)**: `comments.pinned/pinned_at`(마이그레이션 `20261029_comments_pinned.sql`) — 관리자(`isAdminUser`)만 글 액션 줄 [📌 상단 고정|고정 해제](`togglePinComment`, 기존 UPDATE 정책 경로).
  `renderComments` 가 고정 글을 `pinned_at` 순으로 맨 위(`.board-row-wrap.pinned` 호박색 띠 + 📌). 컬럼이 없으면 토스트로 마이그레이션 안내.
- 부팅 로딩 스크린(`#portalLoadingScreen[data-boot]`)은 `<body>` 머리에 **정적**으로 있고 바로 앞 인라인 스크립트가 저장된 다크 모드(`gaa_theme`)를
  body 에 즉시 적용(2026-10-08, 포털이 먼저 보였다 가려지는·라이트→다크 깜빡임 제거). 걷기는 `hideBootOverlay()` 한 곳 — 첫 페인트(`__bootT0`) 후
  최소 `BOOT_MIN_MS`(0.9s) 노출 + 글꼴 준비(≤0.5s) 뒤 페이드, 인증 판단이 끝나는 곳(loginUI/logoutUI/_finishBoot/showPendingScreen/공유·초대 진입)이 부르고
  어디서도 안 부르면 `BOOT_MAX_MS`(1.8s) 폴백. 섹션 진입용 `showPortalLoading()` 오버레이(같은 id, data-boot 없음)는 별개 —
  **포털 → 섹션 전환은 모두 로딩 화면**(2026-10-09): 공연 예매·공간 대관·멤버(세션 복구 직접 진입)는 `showSectionLoadingFromPortal()`
  (포털이 보일 때만, 부팅 오버레이가 덮고 있으면 생략 → 뒤로가기·목록↔상세 이동·부팅 딥링크엔 안 뜸; `_hideAllScreens()` 보다 먼저 호출),
  커뮤니티·로그인 폼 경로는 종전대로 `showPortalLoading()` 무조건, 와펜 타일은 `goWappen()` = `showPortalLoading({hold:true})`(자동으로 안 걷힘) 뒤 이동,
  bfcache 복귀는 `pageshow(persisted)` 가 섹션 오버레이를 치운다.
- 문자: `functions/send-sms.js` (솔라피, 공간 대관 접수 확인 자동 발송 — 예약번호·4시간 자동취소 안내 포함)
- 고정 합주팀(밴드 계정, `profiles.member_type='band'`): 회차 모델은 내부운영 시트 "진행중인 고정팀"과 동일 —
  `band_start_date` + 28n = 시작일_n, 종료일_n = 시작일_n + 21, **입금일_n = 시작일_n − 14**(n≥1, 3주차 사용일 = 다음 시작일 2주 전; 등록은 시작일 당일).
  계약 정보(`band_start_date/band_expected_months/band_deposit/band_deposit_paid_at/band_fee/band_ended_at/band_memo`),
  납부 장부 `band_payments`(+`cycle_no`, `amount`; 구형 행은 납부 창 [시작일_n−21, 시작일_n+7) 로 귀속). 수식은 세 곳을 항상 동일하게:
  `index.html bandCycle*` / `functions/send-reminders.js` / `supabase/functions/check-band-payments`.
  입금 안내 문자: **목표 발송 12:00 KST**. 크론 4회 예약(06:37 본 실행·08:07·11:07·13:37 KST, `band-rent-sms.yml`, `{scope:'band'}`) —
  러너가 정오 전에 도착하면 정오까지 `sleep` 후 호출(공개 저장소라 대기 무료, `timeout-minutes: 350`, 정오까지 5h40m 넘게 남으면 건너뜀),
  정오 이후 도착이면 즉시 호출. 서버는 **KST 11:00 이전 호출을 건너뜀**(`BAND_SMS_EARLIEST_HOUR`, 2차 안전망, 선점 없음 → 다음 실행이 발송).
  수동 실행은 workflow_dispatch `force`(대기·창 모두 무시, 서버 `{force:true}`). GitHub 예약이 분과 무관하게 4h49~6h33 늦게 도는 실측(2026-09-16~28)
  기준 06:37 본 실행이 11:26~13:10 도착 → 발송 12:00~13:10. 미납 시 회차당 최대 3회:
  입금일 당일(`due`, 3주차) → 시작 1주 전(`week4`, 4주차) → 시작 전날(`last`). `band_rent_reminders(team_id, cycle_no, kind)` PK 선점으로
  회차·종류별 1회, 솔라피 키 없으면 블록 꺼짐. 대관 D-2 푸시·파기는 07:47 크론(`perf-reminder.yml`, `{scope:'booking'}`, 10:17 예비)이 담당.
  ※ GitHub 스케줄은 정각 여부와 무관하게 약 5시간 반 늦게 돈다(2026-09 실측, 정각 회피 효과 없음) — 시각이 중요한 크론은 그만큼 당겨 걸고
  러너에서 목표 시각까지 대기시킬 것(작업 한도 6h 주의). 지연 폭이 바뀌면 `band-rent-sms` 실행 이력(Actions)으로 재측정해 예약 시각을 조정.
  **⚠ 2026-12-14 지연 재측정**: GitHub 예약 지연이 11~16시간으로 늘어 입금 안내 문자가 저녁 6~9시에 나갔다(대관 이틀 전 알림도 같은 이유로 저녁 도착 → 12/9 하루 5회로). `band-rent-sms.yml` 은 4회 고정 시각 대신 **2시간마다(`37 */2 * * *`)** — 지연이 얼마든 06:20~12:00 KST 에 도착하는 실행이 정오까지 대기했다가 보낸다. 위 「크론 4회·06:37 본 실행」 설명은 옛 설정.
  관리자 문자 테스트: 관리자 「🧪 알림 테스트」 서브탭(`bandTestTabHTML`, 팀 관리 탭엔 없음) → `/send-reminders` `{action:'test_band_sms', sb_token, kind}`(게더링 밴드 계정 세션만, 본인 번호로만).
  [푸시 테스트]는 같은 액션에 `push:'only'` — 문자 없이 실제 발송 때와 같은 `/notify-admins` 푸시(운영 총괄, `[테스트]` 제목)만; `push:true`면 문자+푸시.
  게더링 관리자(로그인 ID `wearegatheo`) 화면: 팀 관리(계약·회차·입금 인라인 폼) + 「현황표」(시트 이식, 카드/표/CSV).
  화면의 "입금일" 표시(현황표 표·카드 칩·팀 카드/본인 화면 요약)는 `bandCycleInfo().nextDueN`(다음 **미납** 회차) 기준 — 다음 회차를 선납했으면 그 다음 회차 입금일을 보여준다.
  토스뱅크 계좌 문구는 `index.html`(대관 조회 카드·밴드 본인 화면) / `send-sms.js` / `send-reminders.js` 세 곳 동기화.
  **실시간 시간 띠·타임 신청·건너뛰기권(2026-11-05, 마이그레이션 `20261105_band_slots.sql`)**: 「고정 가능 시간」 표를 손으로 고쳐 알리던 것을 사이트가 계산한다.
  표 `band_slot_defs`(요일별 띠: start/end(**끝 시각 exclusive**)·label 오전/주간/야간·band_ok·rental_ok·open_from·note·`off_reason` rental|team(마이그레이션 `20261105_band_slot_off_reason.sql` — band_ok=false 일 때 「대관만」/「고정팀 사용 중」 중 무엇으로 보일지, 화·수 야간은 team), 초기값 = 26.11.4 표) · `band_slot_claims`(팀 타임 신청, pending→approved, `block_id`) · `band_skips`(건너뛰기권) ·
  `time_blocks.band_claim_id/skip_dates date[]`(그 날짜엔 반복 차단 미적용 — `_blockSkipped(b, dateStr)` 를 getBlock·perfBlocksForDate·월간 dayBlocks·커뮤니티 충돌 검사·`timeBlocksConflict` 가 모두 본다). time_blocks.end_time 은 종전처럼 마지막 슬롯 시작 — `_bandBlockEnd/_bandBlockEndExcl` 로 변환.
  **예약 그리드 `TIMES` 는 08:00~22:00(끝 23:00) 15칸**(종전 10:00~) — 게더링·대관·커뮤니티 달력 공통, 안내문 「오전 8시 ~ 오후 11시」.
  가용성 엔진: `bandAvailLoad(start, days)`(띠·신청·time_blocks 전체 + 범위 안 reservations/performance_bookings(approved+살아 있는 pending); 범위 = **예상 사용 기간** `bandWishMonths()`(가입 화면 셀렉트 1~12개월, 기본 6) 또는 팀의 `band_expected_months`(`bandMonthsFromText` '6개월 이상'→6, 승인·고정 시간 등록이 씀), 기본 26주) → `bandDefStatus(def, ctx, {excludeProfile})` kind = off(대관만/불가) · wait(다른 팀 pending) · taken(end 없는/56일 넘게 남은 반복 차단, `[고정팀]` 이면 「고정팀 사용 중」, 끝나면 「M/D부터」) · later(open_from) · skip(겹치는 주 목록 `skips[{date,reasons}]`) · ok.
  겹침 사유는 예약 「게더링 예약」·대관 「공간 대관(입금 대기)」·1회 차단(커뮤니티 모임/다른 팀 대체 합주/게더링 차단). 표 `bandAvailTableHTML(rows, {selectable…})` = 요일 줄 + `.band-slot-chip.{kind}` 칩.
  **합주팀 랜딩(2026-11-05 「가입 전에 일정부터」 → 2026-11-08 히어로 시안 적용)**: 첫 화면 `#band-menu` = 히어로(`.band-hero`: 눈썹 「고정 합주팀」·헤드라인 「매주 같은 시간, 우리 팀 합주실」·한 줄 소개·CTA 2개 [고정 가능 시간 보기 · 가입 신청]=`showBandScheduleView()` / [로그인]=`showBandLoginForm()`, `gaa-btn`)
  → 사실 타일 3 `.band-hero-facts`(운영 시간 `TIMES` / 회차 「4주 단위 · 입금은 3주차」 / 캐비넷 `BAND_CABINET_FREE_MONTHS`개월 이상 무료 — `bandLandingFacts()`) → **「지금 신청할 수 있는 타임」** `#bandLandingPreview`(`bandLandingPreview()`: 시간표 화면과 같은 `bandAvailLoad`+`bandDefStatus`, 가능→건너뛰기 조건→날짜 지정 순 최대 3줄 `.band-hero-row`(같은 상태 안에서는 **야간 타임 먼저**, 2026-12-01), 줄·[전체 표 보기]는 시간표 화면으로; 표 없음·실패면 숨김, `_bandLandingPreviewSeq` 로 늦게 온 응답 무시)
  → 바닥 `#bandHeroFoot`(문의 `PORTAL_PHONE` tel 링크 · 인스타). `showBandMenu()` 가 세 가지를 모두 그린다(`showBandSection` → `showBandMenu()`, 각 화면 [← 처음으로]). 가입 신청 단독 버튼·운영 안내 링크는 없다(가입 팀 대상). 랜딩 `<p>고정 합주팀 전용 공간</p>` 은 삭제.
  **랜딩 정돈(2026-11-11 「조잡하다」)**: 상자 수를 줄였다 — CTA 는 세로 2줄(전체 폭), 사실은 이모지 없는 **구분선 띠 한 줄**(값 굵게 위·라벨 아래, 3칸 세로선), 타임 미리보기는 **카드 하나에 구분선 줄**(요일은 색 글자만, 「가능」 줄엔 보조 문구 없음, 조건부는 「N주 건너뛰기 조건 · M/D 외」), 요약 줄은 「M/D(요일) 시작 · N개월 기준 · 바로 가능 N개」. 클래스·id 는 그대로. 같은 날 헤드라인: 첫 화면(`:has(#band-menu:not(.hidden))`)에선 워드마크 `h1` 을 윗줄 가운데 작은 표식(1.05rem, absolute)으로 내리고 `.band-hero-title` 은 본문 글꼴 굵게·**한 줄**(`<br>` 없음, nowrap, `clamp(1.1rem, 5.6vw, 1.55rem)`) — 손글씨 제목 두 줄이 겹쳐 보이던 것. 로그인·시간표·가입 화면의 워드마크는 종전 크기.
  **고정 합주팀 운영 시간 표기는 09:00~23:00**(2026-11-11, `BAND_OPEN_TIME='09:00'` — 랜딩 사실 띠·운영 안내 `bandGuideHTML` 문구만; 예약 그리드 `TIMES`(08:00~)·시간 띠 정의는 그대로).
  시간표 화면 `#band-schedule-view`(2026-11-05 디자인 정리) = 머리 `.band-sv-head`(눈썹·제목·한 줄 소개) → 조건 패널 `.band-sv-ctl`(희망 시작일 `#bandScheduleStart` · 예상 사용 기간 `#bandScheduleMonths`, 2열) → `#bandScheduleBody`(렌더: 기간 줄 `.band-sv-period` + 요약 타일 `.band-sv-stats`(바로 가능/건너뛰기 조건/날짜 지정) + 카드형 표 `.band-avail`(요일 알약 `.band-avail-day` 토 `.sat`·일 `.sun`, 빈 요일 `.band-avail-none` —, 칩 = 시간 굵게+`<em>`띠 이름 / 상태 줄 앞 점) + 선택 카드 `.band-sv-detail`(겹치는 주 날짜 알약 `.d`) 또는 힌트 `.band-sv-hint`)
  → 읽는 법 `.band-sv-key`(점 범례 `.band-dot` 5줄 + `<details class="band-sv-more">` 건너뛰기권·신청 절차) → CTA `#bandScheduleNextBtn`(「이 타임으로 가입 신청하기 (N개)」/「가입 신청으로」). 가입 폼 쪽 `#bandSignupAvailBody` 는 타일 대신 한 줄 요약 `.band-avail-summary` + 범례 `_bandAvailLegend()`.
  딥링크 `#band/times`(라우터 `band` + segs[1]) 와 경로형 `/band/times`(아래 「경로형 섹션 주소」 공통 처리 — 전용 함수 `functions/band/times.js` 는 2026-11-05 삭제) 로 인스타·카톡에 붙일 수 있다.
  **표는 두 화면이 공유**: 가입 폼 안 `#bandSignupSlots`(`#bandSignupStart`·`#bandSignupMonths` + `#bandSignupAvailBody`, [표 읽는 법 · 자세히] 링크)과 시간표 화면이 같은 자료 `_bandSignupAvail`·선택 `_bandSignupSel`·희망일 `state.bandWishStart`·기간 `state.bandWishMonths`(`bandWishStartChange/bandWishMonthsChange` 가 두 화면 입력칸 동기화) 를 쓰고 `bandSignupAvailRender` 가 두 컨테이너에 요약 줄(`.band-avail-summary` 바로 가능/건너뛰기 조건/날짜 지정 수)+범례+표+선택 상세를 그린다.
  선택 불가 칩도 누를 수 있다(`.na`, `bandScheduleChipInfo`): 개방일·종료 예정이면 희망 시작일을 그날로 옮기고, 아니면 토스트로 이유. band_slot_defs 표가 없거나 띠 0개면 `state.bandSignupFallback` — 가입 폼은 종전 체크박스 `#bandSignupLegacySlots`, 시간표 화면은 안내문.
  제출은 `profiles.timeslots` 에 종전 표기(`bandSlotLegacyKey` 월_야간, `bandSlotSheetText` 는 오전 포함) + `band_start_date`=희망일 + `band_expected_months`=「N개월」 + `band_slot_claims` insert(pending). 타임 1개 이상·시작일 오늘 이후 필수(`_bandSignupUsesTable()` 일 때).
  **비밀번호 규칙(2026-11-05)**: 합주팀 비밀번호는 항상 **`pw` + 숫자 4자리**(`BAND_PW_RE`) — 가입 폼은 접두 `pw` 고정 칸(`.band-pw-prefix`) + 숫자 4자리 입력 `#bandSignupPwDigits/#bandSignupPwDigitsConfirm`(numeric·maxlength 4·숫자만 남김)으로 받고 `'pw'+digits` 로 signUp,
  안내문 `.band-pw-note`(숫자 4자리는 6개월 이상 사용·캐비넷 이용 시 비밀번호로 등록). 로그인은 첫 시도가 실패하면 `_bandNormalizePw`(숫자 4자리만 → pw 접두, PW 대문자 → 소문자)로 한 번 더 시도(기존 팀 비밀번호는 그대로).
  숫자 4자리는 auth 해시라 볼 수 없으므로 **운영자 전용 표 `band_pins`**(마이그레이션 `20261105_band_pins.sql`: profile_id PK·pin 4자리, select 는 `band_is_admin()` 만, insert/update 본인+운영자)에 가입 직후 upsert(표 없으면 console 만, 가입은 진행).
  운영자 화면: 가입 신청 카드 줄·승인 팀 계약 정보 kv 「등록 비밀번호(4자리)」(`.band-pin`), 계약 폼 `bc-pin-<id>`(4자리 upsert / 비우면 삭제, `saveBandPin`, `fetchBandPins` → `bandAdminCache.pinsMap`). 기존 팀은 운영자가 계약 폼에 직접 적는다.
  랜딩 메뉴는 [고정 가능 시간 보기 · 가입 신청] / [로그인] 2개(가입 신청 단독 버튼 없음 — 시간표 화면 CTA 가 가입 폼으로 보낸다, 로그인 폼의 가입 링크도 시간표로).
  **아이디 = 밴드 영문명 자동 지정(2026-11-05)**: 가입 폼에 아이디 칸 없음 — `bandIdFromName(name)`(영문·숫자만 소문자, 20자까지) 로 `bandSignupNameEn` 에서 만들고 영문명 아래 `.band-id-note#bandSignupIdNote` 에 미리보기(`bandSignupIdPreview`, `#bandSignupIdPreview`). 4자 미만이면 인라인 오류(타임 검사보다 먼저 = 폼 순서), signUp 중복(already/exist/registered)은 「이미 같은 아이디로 가입한 팀」 안내.
  로그인 입력도 같은 정리를 거친다(「New Team」 → newteam, 기존 팀 아이디는 영문·숫자라 그대로). `instruments`=아이디·이메일 `<id>@band.gatheo.kr` 는 종전과 같다.
  **가입 안내 문자(2026-11-07, 마이그레이션 `20261107_band_sms_log.sql`)**: `/send-sms`(functions/send-sms.js) 가 대관 접수 문자 외에 고정팀 문자 3종을 보낸다 — 본문 `bandSignupText/bandApproveText/bandRejectText`(export, 이모지 없음·LMS 2,000byte 안, 타임 표기 `bandSlotText`: band_slot_claims → 「금요일 18~23시」, 없으면 timeslots 「금요일 야간」).
  ① 접수 `{band_signup_id}`: 가입 직후 브라우저가 fire-and-forget(타임 신청 insert 뒤) — 공개 액션이라 서비스 롤로 profiles 대조(member_type band·status pending·created_at 15분 안). ② 승인/거절 `{band_profile_id, kind:'approve'|'reject', sb_token[, resend]}`: Supabase 세션 → 운영 계정(`isAdminBand`: instruments/이메일 접두 wearegatheo)만, 팀 status 가 approved/rejected 여야(아니면 409 `status`).
  1회 보장은 **`band_sms_log(profile_id, kind)` PK 선점**(insert `return=minimal`, 409 → `already-sent`; 표 없으면 `no-table` + 마이그레이션 안내; 발송 실패는 내 행(sent_at 일치) DELETE), `resend:true` 는 `resolution=merge-duplicates` upsert 로 다시 보낸다. to_phone 은 가려진 번호만. RLS: select 운영 계정(`band_is_admin()`), 쓰기 정책 없음.
  ③ 운영자 테스트 `{band_test:kind, sb_token}`: 본인 번호로 예시 팀(`BAND_SAMPLE` 게더링·금 18~23시·25만원·시작일 +9일) 문구에 「[테스트] 」, 기록 없음 — 「🧪 알림 테스트」 탭 「📨 가입 안내 문자 테스트」 3버튼(`sendBandSmsTest(btn, 'signup'|'approve'|'reject')` 가 `/send-sms` 로 분기).
  브라우저: `_bandSendSms(id, kind, {delay, resend, manual})` — `approveBandProfile`·`bandApproveWithSlots`·`rejectBandProfile` 성공 뒤 자동(delay 1.5s 토스트), 팀 카드 계약 정보 머리 [승인 문자]=`bandResendApproveSms`(confirm → resend·manual; 계약 정보 입력 뒤 금액 넣어 다시 보낼 때).
  문구 규칙(화면 `bandCycleSummaryHTML` n===0 과 동일): 보증금(1개월분) 입금으로 등록 확정 · 고정 사용 이용료는 시작일 전날까지 · 다음 회차부터 입금 안내는 **사용 3주차** · 캐비넷 회차당 2만원(이용료와 함께)·가입 때 정한 숫자 4자리가 캐비넷 비밀번호·신청은 요청사항/문자 · 보증금은 사용 종료 시 반환. 계약 정보가 비어 있으면 금액 괄호 없이 나간다. 문의 번호 `BAND_CONTACT`=PORTAL_PHONE, 계좌 `BAND_BANK_LINE` 동기화 대상.
  가입 폼 동의 문구 수집 목적에 「신청 접수·승인 결과·이용료 안내 문자 발송」 추가. 테스트 `tests/send-sms-unit.mjs`(42, `SHOW_TEXT=1` 로 본문 출력)·`tests/ui-band.js`·`tests/ui-band-slots.js`(승인 직후 `/send-sms` 호출).
  **캐비넷 사용 여부 + 복귀 팀 체크(2026-11-07, 마이그레이션 `20261107_band_cabinet.sql` — `profiles.band_cabinet boolean`, null=미응답)**: 규칙은 **예상 사용 기간(band_expected_months) 6개월 이상 팀 무료 · 미만 회차당 2만원(이용료와 함께)**, 6개월 이상 팀도 쓸지 말지는 받는다.
  가입 폼 필수 라디오 `input[name=bandSignupCabinet]`(사용함/사용 안 함) + 안내 `#bandSignupCabinetNote`(`bandSignupCabinetNote()` — 표 모드면 「예상 N개월 → 무료/회차당 2만원」, `bandWishMonthsChange` 가 갱신). 제출은 `meta.band_cabinet`(컬럼 없으면 빼고 upsert 재시도), 푸시 본문 「캐비넷 사용/미사용」.
  판정 한 곳 `bandCabinetLabel(t)`(`bandMonthsStrict` — 없으면 null, 기본값 대입 안 함): 「사용함 · 무료(6개월 이상)」/「사용함 · 회차당 2만원」/「사용함 · 기간 미정」/「사용 안 함」/「미응답」 — 가입 신청 카드·계약 정보 kv·팀 본인 화면 kv. 계약 폼 셀렉트 `bc-cabinet-<id>`(`saveBandContract` payload, 새 컬럼 폴백은 `[band_end_date, band_cabinet]` 루프).
  문자: `send-sms.js` 접수 문구 「- 캐비넷: …」(`bandCabinetLine`), 승인 문구 `cabinetBlock(p)`(사용함+무료/사용함+2만원/미응답·미사용은 안내+신청 방법), `send-reminders.js bandRentText` 의 캐비넷 줄 = `bandCabinetNote(team)`(무료 이용 중/2만원 더해/종전 안내). 두 함수의 profiles select 는 `band_cabinet` 컬럼이 없으면(400) 빼고 재조회.
  **복귀 팀(운영자만 알고 처리 — 신청 팀에게 기존 가입 여부를 알리거나 판단시키지 않는다, 2026-11-07)**: 가입 때 아이디(영문명)가 이미 있으면 signUp 실패(already/exist/registered)를 잡아 `vandor2`…`vandor9` 로 **자동 접미**해 그대로 접수(완료 토스트에 최종 아이디, 접수 문자에도). `bandReturningMatches(t, teams)` — 리더 연락처(숫자만, 10자리 이상) 일치 또는 리더 이름 + 밴드명(국문/영문) 일치인 다른 밴드 프로필(관리 팀 제외) → 가입 신청 카드에 `bandReturningHTML` 「🔁 복귀 팀 가능성 — 「팀명」(시작일 · 종료/이용 중/거절 · 연락처 일치)」 + [이전 팀 정보 가져오기]=`bandAdoptPrevious(newId, prevId)`(confirm → 이용료·보증금 금액·예상 기간(비면)·캐비넷(비면)·메모 「복귀 · 이전 팀 X(기간)」 복사, **보증금 입금일은 복사 안 함**(종료 시 반환), 회차·납부 내역은 이전 팀 기록에 그대로). 저장 컬럼 없음(렌더 때 계산).
  **보증금 안내는 접수 단계(2026-11-07, 마이그레이션 `20261107_band_slot_def_fee.sql` — `band_slot_defs.fee integer` 4주 이용료)**: 절차 = 가입 신청 → 접수 문자에 **보증금(1개월분 = 4주 이용료) 금액·계좌** → 입금 확인 → 운영자 [승인] → 승인 문자(이용료는 시작일 전날까지).
  띠별 이용료는 「시간 띠」 탭 `def-fee-<id>`/`def-new-fee`(`bandDefSave/Add`, 컬럼 없으면 빼고 재시도) · 가입 폼은 `bandSignupFeeOf(defs)`(고른 띠 모두 fee 있을 때 합) 로 `#bandSignupDepositNote`(`bandSignupDepositNote()`, 토글·렌더 때 갱신)에 금액을 보이고 제출 때 `meta.band_fee=meta.band_deposit=합`(계약 정보 기본값, 운영자 수정 가능). fee 없으면 문자는 「금액은 운영팀이 확인해 안내」.
  운영자 가입 신청 카드: 「보증금(1개월분) 금액 · 입금 확인 전|M/D 입금 확인」 + [입금 확인]=`bandMarkDepositPaid`(오늘 날짜, 금액 비면 prompt), `approveBandProfile` 은 입금일 없으면 confirm 으로 한 번 묻는다. 승인 문구는 `band_deposit_paid_at` 있으면 「입금이 확인되어 등록이 확정」, 없으면 「입금 확인 후 등록이 확정됩니다 + 계좌」. 화면 등록 회차 문구 「보증금(1개월분) 입금 확인 후 승인 · 이용료는 시작일 전날까지」. 테스트 `tests/send-sms-unit.mjs`(50)·`tests/ui-band-slots.js`(92).
  **운영 안내(2026-11-07, 가입한 팀 대상)**: `bandGuideHTML()` 한 곳(아코디언 `<details class="band-guide-sec">` 7절: 이용 시간·고정 타임 / 등록 절차와 첫 회차 / 회차·이용료 / 캐비넷 / 건너뛰기권·대체 합주 / 안내 문자·연락 / 종료·복귀 — 숫자는 상수 `TIMES`·`BAND_CABINET_*`·`BAND_SKIP_DEADLINE_DAYS`·`PORTAL_PHONE`·`BAND_BANK_LINE_UI` 에서).
  팀 화면 머리 알약 탭 `#bandPageTabs.cm-seg` [내 팀|운영 안내] → `bandPageTab(view)` 가 `.band-page` 직계 `.band-section-card` 의 `data-view`(없으면 home)로 `hidden` 속성만 토글(기존 `.hidden` 클래스 가시성은 그대로, `loginBandUI` 진입 때 home 으로) + `#bandGuideSection[data-view=guide]`. 딥링크 `#band/guide`·경로형 `/band/guide`(라우터 `band/guide`, 미들웨어 `SECTION_OG`) — 로그인 상태면 안내 탭, 아니면 `showBandGuideView()` 가 로그인 폼 + 「가입한 팀만」 안내 + `state._bandAfterLogin='guide'`(loginBandUI 가 소비해 안내 탭). **랜딩 메뉴엔 없다**(가입 전 사람은 시간표 화면의 읽는 법으로 충분, 2026-11-07 결정). 규칙이 바뀌면 문자(send-sms/send-reminders)·화면 문구와 함께 이 함수도 고칠 것.
  `/send-sms` GET 진단에 `고정팀_문자기록_표`(band_sms_log 유무·최근 5건)·`캐비넷_컬럼` 추가 — 가입 문자가 안 오면 브라우저로 `/send-sms` 를 열어 먼저 확인.
  **팀 화면 개편(2026-11-08, 시안 B 「원페이지 정돈」 + C 「4주차 진행 띠」 적용 — 시안 아티팩트 https://claude.ai/artifact/6dAshJ4W18uYErxATtFA2N)**: 홈(`bandPageTab('home')`) 순서 = 알약 탭 → **요약 타일** `#bandHomeTiles.band-home-tiles`(`renderBandHomeTiles()`: 고정 시간(승인 claim 요일·시간, 없으면 timeslots 표기) · 이번 회차 「6차 · 2주차」(28일 창의 7일 묶음) · 다음 입금(M/D, 임박 `warn`·지남 `late`·선납 「납부 완료」`ok`; 등록 전은 「시작 전날까지」) — 관리자 팀·시작일 없음이면 숨김)
  → **밴드 정보** `#bandInfoCard`(`renderBandInfo`: 2열 kv 밴드명(국문+작은 영문)·팀 리더·연락처·합주 타임·보증금(`_bandDepositText`)·캐비넷 — 보증금·캐비넷은 종전 회차 카드에서 옮김, 관리자 팀은 둘 없음) → **회차 · 입금** `#bandCycleNotice`(이제 `.band-page` 직계 카드, `renderBandCycleNotice`: 머리 상태 칩 + **4주차 띠** `bandWeekStripHTML(info, skips, claims)` + `bandCycleSummaryHTML` + 연장 안내 + kv 이용료(4주)·입금 계좌(`BAND_BANK_LINE_UI`) + `#bandMyPayHist` 납부 내역 + 안내문)
  → **합주 시간·건너뛰기권** `#bandSlotSection`(머리 칩 「권 N장」) → (관리자 팀) `#bandAdminSection` → **목록 카드** `#bandNavCard.band-nav-card`(공지사항·고정팀 목록·팀원·요청사항 줄 `.band-nav-row` + 건수 `#bandNavNotice/Teams/Members/Comments` ← `_bandNavCount`, 각 렌더러가 채움).
  **하위 화면**: 공지·고정팀 목록·팀원·요청사항 카드는 `data-view="notice|teams|members|comments"` + `hidden` — `bandPageTab(view)` 가 그 카드만 보이고 알약 탭 대신 `#bandSubTop`([‹ 내 팀]=`bandPageTab('home')` + `#bandSubTitle`), 카드 안 `.band-section-title` 은 CSS 로 숨김(제목은 머리줄에; `#bandCommentsSection .band-section-title` 텍스트는 DOM 에 남아 테스트가 그대로 읽는다). `state.bandPageView`, `BAND_PAGE_VIEWS`.
  **4주차 띠**: 이번 회차 28일 창(`curStart`~, `nWeeks = floor((curEnd−curStart)/7)+1`, 연장이면 5칸)을 7일 묶음으로 나누고 묶음마다 **합주일**(승인 claim 중 가장 먼저 시작한 타임의 요일 — 시작일이 합주 요일이 아닌 옛 팀도 맞음; 타임 없으면 시작일+7k)을 적는다. 상태 `past` 사용 / `now` 다음 합주(오늘) / `next` 예정 / `skip` 건너뜀(`skip_date` = 합주일, 대체 확정이면 「대체 M/D」) · 다음 회차 입금일이 드는 묶음(`dueIdx`, 보통 3주차)은 `due` 「· 입금일」(선납이면 `paid` 「· 납부 완료」, title 에 입금일 날짜).
  `renderBandCycleNotice` 가 claims 를 따로 받는다(`renderBandSlotSection` 과 경쟁하지 않게). 앱 바 팀 이름은 `_bandHeaderNameHTML`(국문 + `<small>` 영문). 테스트 `tests/ui-band.js`(66: 홈 구성·하위 화면·보증금 위치)·`tests/ui-band-slots.js`(98: 히어로·실시간 미리보기·띠의 11/20 건너뜀), 캡처 scratchpad `bandui/shoot.js`.
  **팀 화면 머리(2026-11-05)**: `.band-header` 의 모드 버튼은 다른 섹션 앱 바와 같은 `.cm-ib.theme-toggle-svg`(SVG, `themeToggleBtnBandMain` — applyTheme 가 textContent 를 건드리면 안 됨) + 로그아웃 `.cm-pill`(이모지 원형 32px·xs 버튼 조합이 크기가 달라 보이던 문제). 밴드 정보 kv 값은 전부 0.95rem(국문명 `.lg` 제거).
  **승인(운영자)**: 가입 신청 카드 [승인] → pending claim 이 있으면 confirm 대신 인라인 폼 `openBandApproval`(시작일·「차단 생성+건너뛰기권 발급 | 승인만」·타임별 체크 + `bandApprovalRecalc` 겹침 계산) → `bandApproveWithSlots`:
  claim 마다 반복 time_block(`[고정팀] 팀명`, start_date, `band_claim_id`, `skip_dates`) → claim approved+block_id → `band_skips`(granted_by signup, 사유) → profiles approved(+band_start_date 비면 시작일, timeslots). `_bandInsertBlock` 은 새 컬럼이 없으면(PGRST204) 빼고 재시도+토스트.
  승인 팀 카드 섹션 `bandSlotSectionHTML`: 고정 시간 줄([해제]=`bandEndClaim` → claim ended·block end_date 오늘), 건너뛰기권 줄(`bandSkipStatusChip`, [삭제]=`bandSkipDelete` → 대체 차단 삭제·skip_dates 제거), [+ 고정 시간]=`bandRegisterSlot`(기존 팀 달력 반영: 띠+시작일 → approved claim+block+skips),
  [+ 건너뛰기권]=`bandGrantSkip`(앞으로 올 합주일 10개 중 택1 + 사유 → band_skips admin + `_bandBlockSkipDates`). 탈퇴 처리 `removeBandProfile` 는 `_bandEndClaims` 로 차단도 닫는다. 관리자 서브탭 「⏱️ 시간 띠」 `renderBandSlotsTab`(기준 시작일로 본 표 + 띠 정의 편집 `bandDefSave/Delete/Add`).
  **건너뛰기권 규칙**: 보상은 **대체 합주(substitute: 건너뛰는 날 −7~전날, 같은 고정 사용 시간(슬롯 수), 빈 시간만 — `bandSubstituteSheet` 가 gtSheetOpen 으로 날짜별 후보 칩, `bandSubstitutePick` 이 저장 직전 재확인 후 1회 time_block `[고정팀 대체] 팀명` + skip 갱신) 또는 1주 무료 연장(extend, `bandSkipExtend`)** 중 하나, 한 번 정하면 끝.
  선택 마감 = 건너뛰는 날 −7(`BAND_SKIP_DEADLINE_DAYS`), 미선택이면 **lazy 로 extend 간주**(`bandSkipResolution(s, today)`; DB 는 안 바꿈) — 팀 화면 섹션 `#bandSlotSection`(`renderBandSlotSection`: 내 타임·권 목록·버튼).
  **연장 → 회차 수식**: `bandExtDates(skips)` 날짜 목록을 팀에 `_ext` 로 붙이면 `bandCycleStart/End/Due/NextCycle/InferCycle(start, n, ext)` 가 그 날짜 뒤 경계를 7일씩 민다(`bandExtOffset` — 밀린 뒤 새로 포함되는 날짜는 다시 센다; 종료일_n = 시작일_{n+1} − 7).
  세 곳 동일: `index.html`(`bandCycleInfo` 가 `team._ext` 사용 — 관리자 탭·현황표·본인 안내가 band_skips 를 받아 붙임) / `functions/send-reminders.js`(`loadBandRentTargets` 가 band_skips 조회 → `bandRentTargets(..., skips)`, 표 없으면 404 → 연장 없음) / `supabase/functions/check-band-payments`(`extDates`).
  **팀이 직접 요청하는 대체 합주(2026-11-07, 마이그레이션 `20261107_band_team_skip.sql`)**: 팀 사정으로 일정이 어려운 날 → **이용 기간 중 1회**, 건너뛸 날 `BAND_TEAM_SUB_MIN_DAYS`(3)일 전까지. 팀 화면 「합주 시간·건너뛰기권」 줄 `#bandTeamSubRow` [대체 합주 요청]=`bandTeamSubSheet()`(건너뛸 날 후보 `_bandTeamSubDates`: 승인 claim 의 앞으로 8개 합주일, 이미 건너뛰는 날 제외) → `bandTeamSubPickDate` → `bandTeamSubPick`: confirm → 재확인 → `band_skips` insert(`granted_by:'team'`, reason '팀 요청', **resolution 'substitute' 로 바로 확정 — 연장 없음**) → 1회 차단 `[고정팀 대체]` → skip 행에 block id → `_bandBlockSkipDates` → `/notify-admins` 푸시 「🔁 고정팀 대체 합주 요청」. 차단 실패 시 skip 행 되돌림.
  1회 보장은 DB **부분 유니크 `band_skips_team_once (profile_id) where granted_by='team'`**(23505 → 토스트) + RLS `band_skips_team_insert`(본인·team 만; granted_by check 에 'team' 추가). 운영자가 그 행을 [삭제]하면 요청권이 되살아난다(추가 허용은 [+ 건너뛰기권]). 후보 계산은 `_bandSubDays(skipDate, dur)`/`_bandSubDaysHTML` 로 건너뛰기권 시트와 공용.
  안내: 가입 화면 읽는 법(`.band-sv-more`)·가입 폼 `.band-sv-note`·운영 안내 건너뛰기권 절·승인 문자 ※ 줄에 「이용 기간 중 1회 · 3일 전까지」. 테스트 `tests/ui-band-slots.js` 끝 절.
  **대체 합주 범위는 건너뛰는 날 앞뒤 1주일**(2026-11-05, `BAND_SUB_RANGE_DAYS=7` → `[−7, +7]`, 종전 −7~전날; `bandAvailLoad(from, 14)`) — 선택 마감(`BAND_SKIP_DEADLINE_DAYS`, 건너뛰는 날 −7)은 그대로. 문구는 전부 「앞뒤 1주일 안」.
  **고정 사용 종료 예정일(2026-11-05, 마이그레이션 `20261105_band_end_date.sql` — `profiles.band_end_date date`)**: 마지막 사용일(inclusive). 계약 폼 「고정 사용 종료 예정일」(`bc-end-<id>`, 시작일 뒤여야 함) → `saveBandContract` 가 저장하고 값이 바뀌면 `_bandApplyEndDate(teamId, endDate)` 가 승인된 `band_slot_claims.end_date`·그 `time_blocks.end_date` 를 같이 맞춘다(비우면 null = 기한 없음; `prevEnd` 는 update **전에** 읽는다 — 캐시 행과 같은 객체일 수 있음).
  컬럼 없으면(`band_end_date` 오류) 그 값만 빼고 저장 + 토스트. 판정은 `bandEndedDate(t)` = `band_ended_at`(탈퇴 처리일) || 지나간 `band_end_date` 한 곳 — 현황표 active/history·CSV·`bandUsageText`·팀 목록(`live` 필터)·문자 대상(`send-reminders` `bandRentTargets`: 지났으면 제외, 다음 회차 시작이 종료일 뒤면 제외)·`check-band-payments`(`judge`: '사용 종료'/'M/D 종료 예정') 가 같은 규칙.
  `bandCycleInfo`: 종료일 지남 → status `ended`(「M/D 사용 종료」, 칩 neutral), 다음 회차 시작 > 종료일 → `ending`(「M/D 종료 예정 · 다음 회차 없음」, 칩 info), 아니면 요약 끝에 「· 종료 예정 M/D」. 카드 kv 「종료 예정일」(지났으면 「· 종료됨」).
  **등록 회차 문구**: `bandCycleSummaryHTML` n===0 → 「등록 회차 이용료는 등록일부터 시작일 전날(M/D)까지 입금」(종전 「시작일에 입금」).
  **팀 본인 화면 보증금·납부 내역(읽기 전용)**: `renderBandCycleNotice` 가 `.band-kv-grid`(보증금 `bandWon` + 「· M/D 입금」/「· 입금 전」/미등록, 이용료(4주)) + `<details id="bandMyPayHist">납부 내역 N건 보기</details>`(`bandPaymentHistoryHTML(t, rows, {readOnly:true})` — 버튼 없는 줄) + 「내역이 다르면 요청사항으로 알려주세요」. 테스트 `tests/ui-band-slots.js`(81)·`tests/ui-band.js`(60, 캡처 `band-member-payhist-420-light.png`)·`tests/send-reminders-unit.mjs`(95).
  RLS: defs·claims 읽기 anon(가입 화면), 쓰기 운영 계정(`band_is_admin()` — 이 마이그레이션이 다시 만든다); claims insert 는 본인; skips 읽기·update 본인+운영, insert/delete 운영. 합주팀 계정(authenticated)이 달력을 계산·차단하도록 time_blocks(all)·reservations/performance_bookings(select) 에 authenticated 정책 추가(anon 과 같은 범위).
  테스트 `tests/ui-band-slots.js`(포트 8766)·`tests/send-reminders-unit.mjs` B0 연장 절. 운영 절차: 마이그레이션 → 기존 팀(화·수 야간 등)은 팀 관리 [+ 고정 시간]으로 달력 반영 → 시간 띠 탭에서 그 띠를 「고정팀 ✓」 로 되돌리면 「사용 중」이 자동 표시.
  **RLS(2026-10-28, `20261028_rls_band_polls.sql`)**: `band_members/band_comments/band_notices` 는 authenticated 전용 — 본인 팀(`band_profile_id = auth.uid()`, profiles.id = auth 사용자 id) + 운영 계정(`band_is_admin()` security definer: instruments 또는 이메일 접두 `wearegatheo`), 공지 쓰기는 운영 계정만.
  `polls/poll_votes` 는 카카오 멤버(anon)라 서버가 사람을 못 가려 종전 범위(anon 전부 허용) 그대로 RLS 만 켬 — 실질 보호는 없음, 잠그려면 쓰기를 서버 함수로. 마이그레이션은 기존 정책을 전부 지우고 다시 만든다. 로컬 검증: `/usr/lib/postgresql/16/bin` 으로 임시 DB 를 띄워(`runuser -u nobody`, /tmp, TCP 5499) auth.uid() 스텁 + 역할별 시나리오.
- 공간 대관 공간 소개 사진(`.perf-photo-gallery img`, 2026-10-14): 누르면 라이트박스 `#perfPhotoBox.perf-lb`(`perfPhotoOpen(i)/perfPhotoStep/perfPhotoClose`, z 10050) — 원본을 화면에 맞춰(contain) ‹ › 버튼·좌우 스와이프·←→ 키·Esc·배경 클릭·아래로 스와이프로 조작, `body.perf-lb-open` 스크롤 잠금, 다음 장 프리로드. 검증 scratchpad `perf-lb.js`.
- 공간 대관: 예약번호 6자리 `booking_code`(예매번호와 동일 charset, 클라 생성+unique 충돌 재시도),
  [예약 조회]는 anon select 후 연락처 대조. 4시간 자동취소는 크론 없이 lazy —
  `_pbExpired()`로 화면·가용성 계산에서 즉시 만료 취급 + 관리자 탭 진입 시 `status:'expired'` sweep.
  D-2 관리자 알림: GitHub Actions 크론(매일 07:47 KST + 10:17 예비, `{scope:'booking'}`) → `/send-reminders`
  (`reminder_sent_at` 선점으로 건당 1회, 놓친 날은 D-1/D-DAY 캐치업, 푸시는 `/notify-admins` 재사용).
- **커뮤니티(2026-10-13 개편, 시안 A·절제형 발전안)**: 머리는 앱 바 `#communityBar`(`.cm-bar`: 뒤로·제목·[신청 조회] 알약·SVG 모드 버튼 `themeToggleBtnCommunity` — `applyTheme` 가
  textContent 를 건드리면 안 됨) + 알약 탭 `communitySegHTML(tab)`(테스트 탭도 공용) + 한 줄 요약(`#communityVisitorCount` "오늘 N명 방문"). 앱 바는 목록·테스트 탭에서만,
  상세·신청 조회에선 `communityBarVisible(false)`. 목록은 **날짜별 타임라인**(`.cm-tl > .cm-grp > .cm-day + .cm-ev`, 루마 lu.ma 식) — 모집 중은 가까운 날짜순·D-day 칩,
  지난 모임은 최근순·회색 점. 카드 `_cmEventCardHTML(m)`: 시간·모집중/마감/무료 칩·제목·모임장 이니셜·장소·정원·참여비, 썸네일은 고정 크기 정방형.
  **모임 공유는 경로형 `/meet/<id>`**(2026-10-27, `functions/meet/[id].js` = `/show/<id>` 와 같은 구조: 크롤러엔 대표 이미지·제목·일시·장소·참여비 OG, 사람에겐 루트 셸 + `<base href="/">` + `replaceState('/#community/meeting/<id>')`, pending/rejected 는 기본 OG) —
  인스타 프로필 링크·카톡 인앱이 `#community/meeting/<id>` 의 해시를 버려 포털에서 멈추던 문제. `shareCommunityMeeting` 이 이 경로를 공유하고 index.html 머리 스크립트가 `/meet/<id>` 정적 폴백도 해시로 치환. 테스트 `tests/meet-share-unit.mjs`.
  **신청 인원(N/정원)은 비공개**(`COMMUNITY_SHOW_APPLICANT_COUNT=false`, 모임장은 [신청자 관리]에서). [모임 만들기]는 떠 있는 `.cm-fab`(BGM 바 56px 위).
  상세(`renderCommunityDetail`): `.cm-top`([‹ 목록으로]·[공유]·[수정]) → `.cm-hero`(사진 `.cm-cover` 16:9 / 데스크톱 ≥768px 은 사진 왼쪽·정보 오른쪽 2단) →
  `.cm-eyebrow`(모집중/모집 마감 칩 + "M월 D일 (요일) 시간") → `.cm-title` → `.cm-place` → 요약 띠 `.cm-stats`(참여비·정원·신청 마감, 마감일 없으면 "모임 당일") →
  `.cm-rows`(모임장: 이니셜·이름·[문의하기]=`tel:` 링크로 번호 비노출 / 준비물) → 설명(`.cm-desc`, **항상 전부 표시** — 접기 없음, 2026-10-13) →
  아래 고정 바 `.cm-sticky`(참여비 + [참여 신청하기], 마감이면 비활성; iOS 때문에 fixed 요소에 backdrop-filter 금지). 본문 폭 920px 제한(3열 그리드 폐기).
  **신청서는 본문에 없고** [참여 신청하기] → `cmApplySheetOpen()` 이 `state.communityApplyFormHTML`(`cmApplyFormHTML`) 을 바닥 시트 `#cmApplySheet`(`.cm-sheet-wrap`, z 10001,
  데스크톱 ≥768px 은 가운데 모달 560px)에 넣는다. 닫기 = ×·배경·Esc·popstate·`_hideAllScreens`·상세 재렌더(`cmApplySheetClose`). 시트는 body 직속이라
  신청 폼 CSS 는 `#communityContent` 가 아니라 **`.cm-form .cm-f …`** 로 범위(입력 id 는 종전 `ca_name/ca_phone/ca_custom_i`, 44px 상자형 — 전역 `input[type=text]{height:52px}` 보다 특이도 높임).
  옛 `.community-card/.community-grid/.community-tab*/.community-detail-hero*` CSS 는 제거됨(`community-grid-2`·`gforms-*` 는 생성/수정 폼이 계속 씀).
  대표 이미지는 **정방형**: 만들기/수정에서 파일을 고르면 크롭 상자(`cmCropLoad/Zoom/Reset/Export`, 끌어 이동·1~3배 확대)로 보일 영역을 정하고 제출 때 1080² JPEG 로 잘라 올린다.
  테스트 탭(`communitySetTab('test')`)은 성향 테스트 2종만 — 리듬·멜로디 게임은 2026-10-13 삭제(`game_scores` 테이블만 남음).
  **신청폼 질문**(`form_fields` JSON, 2026-10-13 확장): `{label, type:text|textarea|select|multi|consent|note, required, placeholder, options[], limits{선택지:정원}, showIf{field:질문 label, value}, text}`.
  `note` = 입력칸 없는 안내문(답·필수·조건 없음, CSV·집계 제외). 신청 폼은 질문 번호 칩(안내문 제외)·머리글에 질문 수, 검증 오류는 알림창 대신 `cmFieldError()`(칸 빨간 테두리+문구+스크롤),
  연락처는 `cmPhoneFmt` 자동 하이픈, 장문은 `cmGrow` 자동 늘어남, 선택한 체크 칸은 `:has(:checked)` 강조. 목록 카드 썸네일은 **모든 카드 같은 크기의 정방형**(CSS `.cm-ev .th` 96px, ≥768px 112px, 세로 가운데 — 2026-11-11; 글 상자 높이에 맞추던 `_cmFitThumbs` 는 카드마다 크기가 달라져 삭제).
  답변 `form_data[label]` = 문자열 / multi 배열 / consent `'동의'|''`; 조건으로 숨겨진 질문은 저장 안 함. 편집기는 만들기('cc')·수정('ce') 공용 `cmQEditorHTML(k)`
  (선택지는 행 단위 + 정원 칸, Enter 로 다음 선택지, ↑↓·복제·삭제, 표시 조건 = 다른 선택/동의 질문의 답). 저장 전 `cmCleanFields` + `cmFieldsProblem`(중복 질문명·선택지 없음 차단).
  신청 폼 `cmApplyFieldsHTML`: 정원 찬 선택지는 "(마감)" 비활성(`cmOptionCounts` 거절 제외), `cmApplyCond()` 로 조건 표시, 제출 직전 정원 재확인.
  신청자 관리 탭 「답변 집계」 `cmAggregationHTML`(2026-10-14 간소화): 접힌 `<details class="cm-agg-wrap">`(요약에 N명 기준·질문 수), 질문마다 선택지 「이름 N(/정원)」 칩 한 줄(`.cm-agg-row`, 0명 `.zero` 흐림·정원 참 `.full` 주황, 막대 없음), 텍스트 질문은 답변 수만.
  **모임 설명은 서식 HTML**(2026-10-14): 만들기/수정이 `docEditorHTML('cc_desc'|'ce_desc', …, {image:true})` — 공연 소개와 같은 편집기에 🖼 사진 버튼(`rteImage`: `_rteShrink` 긴 변 1600px JPEG → `uploadCommunityImage` → `<img>`),
  링크는 🔗(`rteLink`). 저장은 `rteValue()`(DOMPurify, 없으면 `_htmlSanitizeFallback`), 표시는 `.cm-desc` 에 `renderMarkdown()` — 옛 평문 설명도 같은 경로(줄바꿈·자동 링크). CDN 미로드 폴백도 HTML 이면 최소 살균으로 그대로 보인다.
  CSV·메일은 `cmAnswerText`(배열은 ", " 연결). 질문명이 form_data 키라 **질문명 변경 시 과거 답변과 끊김** — 편집기는 showIf 참조만 따라간다.
  검증은 scratchpad `cm/test.js`(Playwright, 가짜 supabase 시드 — `community_meetings`·`community_applications`·`time_blocks` 데이터, `.eq('status')` 만 흉내, 나머지 빈 결과).
  **게더링 차단 시간 사용 요청(2026-10-13)**: 모임 만들기 달력은 `_calCtx.allowBlocked=true` — 예약·대관(`getHardConflicts`)만 '예약불가', `time_blocks` 는 `.slot-request` '요청' 칸으로 고를 수 있다
  (월간은 차단만으로 꽉 찬 날도 클릭, `dateHardStatus`). `checkCommunityTimeConflict` 는 `{kind:'reservation'|'block'|'invalid', message, range, reason}` 를 돌려주며 예약·대관이 차단보다 우선
  (`fetchCommunityReservationsAndBlocks` 가 `performance_bookings` 도 가상 예약으로 합침). `submitCommunityCreate`: 차단과 겹치면 확인창 → **`status:'pending'`** 으로 저장(time_blocks 안 넣음), 아니면 `active`+time_blocks.
  둘 다 `sendAdminPush(title, body, {roles:['운영 총괄']})`(배너 푸시 — `/notify-admins` roles). 공개 목록(`fetchCommunityMeetings`)은 `(status||'active')==='active'` 만.
  운영 총괄의 **공간대관 탭 머리** `_cmReqSectionHTML()`(🙋 요청 N건, 차단 사유 `_cmReqBlocks`, [수락][거절] → `reviewCommunityMeeting`) → `functions/community-admin.js`
  `{action:'review_meeting', meeting_id, decision, kakao_token|sb_token}`(service role; anon UPDATE 가 회수된 테이블이라 서버만 가능). 인증 `_adminApiAuth()`: 카카오 토큰 → Supabase 세션 → 캐시 세션이면 카카오 팝업 재발급.
  서버는 kapi/GoTrue 검증 후 `profiles.role='운영 총괄'`(카카오 `ADMIN_KAKAO_ID` 백스톱), `status=eq.pending` 조건 PATCH(경합 409), 수락 시 `time_blocks` 1행(`meetingSlots` 로 "10:00 ~ 13:00" 역변환)
  + 모임장 Resend 메일(키 있을 때만). 마이그레이션 `20261013_community_meeting_status.sql`(status/reviewed_at) 미실행이면 요청 생성·탭이 안내 문구로 알려준다. 단위 테스트 `tests/community-admin-unit.mjs`.
- **게더링 멤버 페이지(2026-10-15 개편, 시안 B 「홈 중심」)** — `#main-content`. 앱 바 `.gatheo-topbar`(홈=워드마크 `#gtBarWm`, 다른 탭=제목 `#gtBarTitle`(`_GT_TITLES`),
  관리자 톱니 `#gatheoTab-admin`(id 는 종전 그대로 — loginUI/logoutUI 가 hidden 토글), SVG 모드 버튼 `#themeToggleBtn.theme-toggle-svg`(`applyTheme` 가 textContent 를 건드리면 안 됨),
  아바타 버튼 `#gtAvatarBtn` → 마이; `gtUpdateBar()`). 하단 탭 **홈·예약·멤버·게시판·마이** 5개(`_GATHEO_TABS` 에 `home`, 기본 탭 `home`, 관리자는 탭이 아니라 톱니+마이 목록 줄).
  **홈** `renderGatheoHome()`(`#gatheOTabHome`): 인사(이번 주 합주·내 예약·새 글 수) → 다음 합주 큰 카드 `#gtNextSched`(날짜 단위, 참석자 아바타 `_gtDateAttendees` = 날짜/그룹/슬롯 신청 합집합,
  내가 신청했으면 「참석 확정」 칩, 버튼은 `openScheduleForDate`) + 내가 신청한 다른 날짜가 있으면 「내 다음 참여 일정」 줄 → 내 다음 예약 `#gtNextRes`(멤버 아바타·[멤버 수정]) → 공지 한 줄 `#gtNotice`(접힘, 누르면 전부)
  → 바로가기 4(`.gt-qa`) → 게시판 새 글 3(`gtOpenPost`). 데이터 갱신은 `gtHomeRefresh()`(render()/공지/일정/댓글 fetch 끝에서 호출, 60ms 디바운스). 옛 `#notice_container`·`#schedule_banner` 는
  숨긴 채 데이터만 유지(renderNotices 가 다시 보이게 하지 않음; 공지 편집은 관리자 탭).
  **대관 대기도 자리 차지(2026-11-04)**: `fetchReservations` 가 `performance_bookings` 를 approved **+ pending**(`_pbExpired` 로 4시간 지난 대기 제외)으로 받아 가상 예약 행(`__perf`, status pending/approved)으로 합친다 — 대관 달력(`loadPerfRangeConflicts`)과 같은 규칙. 종전엔 approved 만 받아 입금 대기 시간에 멤버가 겹쳐 예약할 수 있었다.
  주간 칸 「🎭 대관 대기」/「🎭 공간 대관」, 일 보기 「(외부 예약 · 입금 대기)」, 제출 충돌 검사(rejected/cancelled 만 제외)는 그대로 pending 을 막는다. **관리자 예약승인 탭 「승인 대기」는 가상 행(`__perf`)을 제외**하고 「🎭 공간 대관 입금 대기 N건 … 공간대관 탭」 안내만(`.admin-perf-pending-note`) — 2026-11-07 승인 버튼이 `reservations` 에 `perf-<uuid>` 를 보내 uuid 오류 났던 것. 테스트 `tests/ui-gatheo-perf-block.js`(5).
    **예약** 탭: 내 예약 줄 `#gtMyResRow`(`gtUpdateMyResRow` 승인/대기 칩 → 마이 › 내 예약) → `.gt-seg` 알약 [월간|주간](`.tab[data-view]` 는 종전 onTabClick 그대로, 달력 안 「내 예약」 탭은 제거) + [ⓘ 예약 안내]=`gtRulesSheet()`
  → 달력 카드(`.gt-card`, 월간에 내 예약은 `.cal-day-info .mine` 파란 칩, 범례 `.gt-leg`) → 참여 멤버 카드 → 제출. 공용 바닥 시트 `gtSheetOpen(title, html)/gtSheetClose()`(커뮤니티 `.cm-sheet` 스킨 재사용, `_hideAllScreens` 가 닫음).
  **고르면 바로 추가(2026-11-08, 「오른쪽 [+ 추가]를 안 누르면 안 들어가서 불편」)**: 예약 참여 멤버 `#participantSelect`·참여 멤버 수정 모달 `#editParticipantSelect`·시간차단 여러 날짜 `#blockMultiInput`(date) 은 **`onchange` 로 즉시 추가**하고 [+ 추가] 버튼은 없앴다(안내문 「고르면 바로 추가돼요(칩의 ×로 빼기)」, 셀렉트는 추가 뒤 '' 로 초기화).
  중복·빈 팀은 `alert` 대신 `showToast`(고르자마자 추가되는 흐름을 알림창이 끊지 않게). 글자 입력(팀 연습곡 직접 입력 `#manualSongTitle/#manualSongArtist`, 합주팀 팀원)은 **Enter** 로도 추가 — 버튼은 그대로. 테스트 `tests/ui-gatheo-blocks.js` 13절.
  **멤버** 탭: 알약 `#memberSeg .seg-btn[data-tab]` 멤버(수)/팀(수)/일정표/참여횟수(`setMemberTab` 이 `.on` 토글, `_MEMBER_SUBTABS` 의 docs/activity 는 딥링크 호환용으로만 남음), 멤버 카드 `.mlist-card` 앞에 `gaAvatar`,
  팀 카드는 수정/삭제 버튼 대신 `.team-more` ⋯ → `gtTeamMenu` 시트, 멤버 아바타 묶음 `.gt-stack`. **게시판**: 제목은 앱 바, `#main-content #comments_container` 평면, 글쓴이 아바타(`_gtMemberByKakao`).
  **마이** `renderMypagePanel()`: 프로필 카드 `.gt-prof`(아바타·역할 칩·세션 칩·[수정]) → 숫자 타일 `.gt-tiles` → 설정형 목록 `.gt-list`(내 예약·음악 취향·연락처·소속 팀·운영안내·활동 앨범·관리자(관리자만) / 푸시 알림·다크 모드·로그아웃).
  하위 화면 `gtMypageSub('res'|'taste'|'docs'|'activity')` → `renderMypageSubView()`(`state.mypageSub`, 머리 [‹]; `renderMypagePanel` 은 mypageSub 가 있으면 하위 화면을 그리고 끝 — 탭 전환의 비동기 렌더가 덮지 않게).
  운영안내 분류 버튼의 `render()` 호출은 하위 화면에서 `renderMypageSubView()` 로 바꿔 붙인다. 내 예약 목록은 종전 `renderMyPage(container)`(pager 는 `changePage('myRes')` 가 마이에서 하위 화면을 다시 그림).
  **아바타**: `gaAvatar(name, {url, cls})` — url 있으면 `.ga-avatar.img`(background-image), 없으면 이름 이니셜. `profiles.avatar_url`(마이그레이션 `20261015_profile_avatar.sql`) 기본값은 **카카오 프로필 사진**
  (`handleLogin` 이 `select('*')` 로 읽고 비어 있으면 thumbnail/profile_image_url 을 저장, `state.user.avatarUrl/kakaoAvatar`), 마이 › 수정 「프로필 사진」 [사진 바꾸기]=`gtAvatarPick`(가운데 정방형 256px JPEG →
  `community-images/avatars/<profile>-<ts>.jpg` → `gtAvatarSave`) / [카카오 사진으로|기본(이니셜)으로]=`gtAvatarReset`. 멤버 목록·팀·홈 참석자·게시판·앱 바가 같은 부품을 쓴다.
  **팀장·참여자 명단 보기(2026-10-16)**: 팀 구성 폼의 슬롯 줄마다 👑 라디오(`.slot-leader`, `setTeamLeader(idx)`) — 팀장은 **`teams.members` JSON 슬롯의 `leader:true` 한 명**(컬럼·마이그레이션 없음,
  `saveTeam` 이 `{session, memberId, leader}` 로 정규화·둘 이상이면 첫 번째만, `teamLeaderId(t)`). 팀 카드는 팀장 칩 `.team-slot.leader`(👑, 호박색) 을 맨 앞에·아바타 묶음도 팀장 먼저,
  일정 편집기가 팀 멤버를 복사할 때(`members[].leader`)와 일정 슬롯 멤버 칩도 👑. 일정표 참여자 명단(그룹 `#grp-att-…`·슬롯 `#slatt-…` 패널)은 `_attPanelHTML(ids, {myId, teamId})` —
  알약 `.gt-att-seg` [이름|세션별|팀장별](`state.attMode`, 기본 세션별) 을 누르면 `gtAttMode()` 가 **모든 `.gt-att` 패널을 data-ids 로 제자리에서 다시 그림**(재요청 없음).
  세션별 = 프로필 `instruments` 첫 악기(보컬·기타·베이스·키보드·드럼 순, 없으면 「미지정」), 팀장별 = 진행 중 팀(`isPastTeam` 제외)별 「👑 팀장 · 팀명 N」(슬롯의 `team_id` 팀 먼저, 여러 팀이면 각각 표시, 나머지 「소속 팀 없음」).
  칩 `.gt-att-chip`(아바타+이름, 나는 `.me` 파란 채움). 캡처 `gatheo/shoot-att.js`.
  **용병(2026-12-08)**: 팀 구성 폼의 멤버 셀렉트 맨 위 「용병 (이름 직접 입력)」(`__guest`) → 그 줄에 이름 칸 `.slot-guest-input`(`updateSlotMember`·`updateSlotGuestName`). 저장은 `teams.members` 슬롯 `{session, memberId:null, memberName, guest:true, leader}`(컬럼·마이그레이션 없음, 이름 없으면 저장 막음). 팀 카드 칩 `.team-slot.guest`(점선 + 「용병」), 일정 편집기가 팀 멤버를 복사할 때 이름도 따라간다. **참여 횟수는 memberId 기준이라 용병은 자동으로 빠진다.** 같은 날 추가: ① 일정표 [팀 전체 신청] 때 용병은 **신청한 사람의 외부인 줄**(`schedule_guests`, 호스트당 슬롯 한 줄 — 본인 줄만 고칠 수 있어 내 줄에 이름·인원을 합침)에 자동 반영(`_teamGuestsAdd`; 팀원 누군가의 줄에 같은 이름이 있으면 건너뜀 `_teamGuestPending`, 외부인을 안 받는 날·외부인 자리 없음이면 멤버만 신청하고 토스트로 알림, 팀원이 이미 다 신청됐으면 버튼이 「용병 N명 외부인 신청」), [팀 전체 취소]는 내 줄의 그 용병을 뺀다(`_teamGuestsRemove`, 다른 팀원 줄에 있으면 그 사람 이름 안내). ② 예약·참여 멤버 수정에서 팀을 고르면 용병 이름을 「기타」 칸에, 수를 비등록 참여 인원에 자동 작성(`_resFillTeamGuests`, 중복 이름 건너뜀). 테스트 `tests/ui-gatheo-team-apply.js`(28).
  **외부인 참여 신청(2026-11-02, 마이그레이션 `20261102_schedule_guests.sql`)**: 멤버가 본인 신청과 별도로 데려오는 외부인을 **슬롯마다 한 줄**(`schedule_guests`: schedule_date·`slot_key`=`slotAttKey`·host_profile_id·guest_count 1~30·guest_names 메모, unique(date, slot_key, host))로 적는다.
  `fetchScheduleAttendees` 가 같은 날짜 범위로 함께 받아 `state.scheduleGuests[date]`(행 배열); 표가 없으면(42P01) `state._guestsUnavailable=true` 로 버튼을 숨기고 조용히 빈 값. 슬롯 줄 [+ 외부]/[👥 외부 N](내 줄, `.gt-guest-btn.mine`) → `gtGuestSheet` 바닥 시트(인원 수 셀렉트 1~10 + 누구 입력) → `gtGuestSave`(update/insert)·`gtGuestDelete`.
  **합산**: 슬롯 `🙋 N명 · 외부 M`, 명단 패널 맨 아래 `.gt-att-guests`(모드 전환과 무관, 칩 `.gt-att-chip.guest` 「👤 이름 N명 · 초대 멤버」), 날짜 「전체 참여 N명 · 멤버 a · 외부 g」, 홈 카드 「N명 참석 (외부 g)」. **참여 횟수(멤버 출석)에는 넣지 않음.** 새 신청은 신청 기간(`checkSignupPeriod`) 안에서만, 수정·삭제는 언제나(지난 날짜 제외).
  **날짜별 받기/안 받기**(`schedules.allow_guests`, 마이그레이션 `20261102_schedules_allow_guests.sql`, 기본 false): 일정 편집기 체크박스 「외부인 참여 신청 받기」(`#schedGuestToggle` → `state.scheduleEditorAllowGuests`, 그 날짜 행 전부에 저장; 컬럼 없으면 42703 을 잡아 빼고 재저장 + 안내 토스트).
  `_guestsAllowed(date)` = 행에 컬럼이 없으면(마이그레이션 전) 허용, 있으면 하나라도 true — 켠 날짜만 [+ 외부] 버튼·머리줄 「👥 외부인 참여 가능」 칩, 꺼도 이미 적은 줄은 합산·수정·삭제 유지. 테스트 `tests/ui-gatheo-guests.js`(24, 포트 8765; 가짜 builder 는 배열 insert 지원).
  **팀으로 신청(2026-11-03)**: 슬롯 줄 [👥 팀](`.gt-team-btn`, 내가 속한 진행 중 팀 `_myActiveTeams(myId)` 가 있을 때만) → `gtTeamApplySheet` 바닥 시트 — 팀마다 카드(`.gt-team-apply`: 👑 팀장 먼저 칩, 신청된 팀원 ✓, 「n/N명 신청됨」)
  + [팀 전체 신청 (+미신청 수)](`gtTeamApply`: 미신청 팀원만 `schedule_attendees` 에 배열 insert, 슬롯 키 동일 — 개인 신청과 같은 행이라 마이그레이션 없음) / [팀 전체 취소](`gtTeamCancel`: 확인창 → 팀원 전원의 이 슬롯 행 `.in('profile_id')` delete).
  팀원 누구나 할 수 있고(팀장 제한 없음), 새 신청은 신청 기간 안에서만·취소는 언제나. 슬롯 줄 버튼 3개([팀][+ 외부][신청])는 `margin-left:auto` 묶음으로 폭이 모자라면 둘째 줄로 내려간다(flex-wrap). 테스트 `tests/ui-gatheo-team-apply.js`(14).
    **⚠️ 2026-11-02 일정 유실 사고**: `saveScheduleForDate` 가 「날짜로 delete → insert」 순서였는데 insert 가 모르는 컬럼(allow_guests, 마이그레이션 전)으로 실패해 그 날짜 일정이 통째로 사라졌다. PostgREST 는 모르는 컬럼을 **42703 이 아니라 `PGRST204`**("Could not find the '…' column … schema cache")로 거절하므로 코드가 아닌 메시지로 판정할 것.
  지금은 **insert 먼저 → 성공 후 옛 행을 id 로 delete**(실패해도 기존 일정 보존), `state.schedules` 에 컬럼이 없으면 처음부터 빼고 보낸다. 새 컬럼을 쓰는 저장 경로는 반드시 같은 순서로.
    **이동 뒤 포커스(2026-10-19)**: 다른 탭·폼으로 보내는 동작은 전부 `gtFocus(target, {focus, flash, block, ifHidden, tries})` 를 거친다 — 요소가 그려질 때까지(100ms×30) 기다렸다가 앱 바 아래(70px)로 스크롤,
  `.gt-flash`(파란 테두리 1.7초) 강조, `focus` 선택자는 포인터 기기에서만 포커스, `ifHidden` 이면 이미 다 보이는 요소는 스크롤 안 함. 적용: 홈 [일정 보기]·「내 다음 참여 일정」·배너 줄 → `openScheduleForDate` 가 지난 날짜면 `scheduleFilter='past'`
  로 바꾸고 날짜 카드 `#schedDay-<date>` 로 / 홈 새 글 `gtOpenPost` 는 게시판 fetch 를 기다려 글을 펼치고 `.board-row-wrap` 으로 / 팀 [팀 수정]·[새 팀] → 목록 위 폼 `#teamFormContainer` 로 + `#teamName` 포커스, 저장 뒤엔 그 팀 카드 `#team-<id>` 강조 + 토스트 /
  관리자 일정 [편집]·[+ 새 일정 추가] → `#schedEditor`, 저장 뒤엔 저장한 날짜 카드 / 예약 탭은 월간 날짜 클릭 → 주간 시간표(`#viewContainer`)가 화면 밖이면 거기로, 시작·끝 칸으로 범위를 완성하면 `#participantSection` 이 화면 밖일 때만 가운데로.
  모달(멤버 수정)·인라인 편집(공지·멤버 정보)·마이 하위 화면은 원래 제자리라 손대지 않음. 검사는 `gatheo/test.js` 2b·3c·4c·5b·9c.
  **탭 전환 체감(2026-10-16, stale-while-revalidate)**: 멤버 하위 화면 4종·마이는 마지막 HTML 을 `_gtViewCache` 에 두고 재진입 때 즉시 보여준 뒤 서버로 갱신(`renderMemberPanel` 이 캐시 주입·수거, 렌더러는
  `_gtPlaceholder(el)` 로 캐시 없을 때만 "불러오는 중"). 첫 진입도 로그인 때 받아 둔 `state.cachedMembers/teams/schedules`(+홈이 받아 둔 참석자)로 먼저 그린다 — 멤버 목록 `paint()`(서명 같으면 DOM 유지),
  팀 `paint()`(열린 팀 폼은 안 덮음), 일정표·마이는 `{quick:true}` 재귀 호출. 기다리는 동안 다른 하위 탭으로 옮기면 쓰지 않음(`state.memberPanelTab` 확인). `fetchScheduleAttendees` 는 요청 날짜 + 이미 받은 날짜(`state._attLoaded`)를
  합쳐 받고 응답 뒤 한 번에 상태를 바꾼다(홈·일정표·참여횟수가 서로 지우지 않게, 120일 초과면 요청분만). 로그아웃이 캐시를 비운다. 계측은 scratchpad `gatheo/probe.js`(탭별 요청 수·자리표시 노출).
  검증 scratchpad `gatheo/test.js`(Playwright, `gatheo/seed.js` 가짜 supabase — profiles/reservations(participant_ids)/schedules/schedule_attendees/documents/comments/teams, `.eq/.in` 만 흉내), 시안 목업 `gatheo/mock.html`, 캡처 `gatheo/shoot-new.js`(`W/H/OUT/DARK` 환경변수).
- **게더링 전체 QA(2026-11-09, scratchpad `qa/gatheo-qa.js` — 멤버·관리자 두 역할로 모든 탭·흐름을 돌며 pageerror·알림창·가로 넘침·작은 버튼을 수집, 390/820px·다크 캡처)**: 고친 것 —
  ① `parseMusicTaste`/`musicTasteTags` 가 객체·배열(jsonb)도 받는다(문자열만 가정해 한 행 때문에 멤버 목록·마이 탭이 「불러오는 중…」에서 멈추던 것), 마이 `data-music-taste` 도 문자열 강제. ② 참여횟수 「예약 (전체)」 건수에서 공간 대관 가상 행(`__perf`) 제외. ③ 공간대관 관리 카드 인원 없으면 「인원 미정」(종전 `undefined명`).
  ④ **예약 폼 검증·충돌 안내는 인라인 `#reserveResult.gt-res-msg`**(날짜 미선택·지난 시간·차단·겹침·2개월·5분 제한·실패 — `showErr`, 성공 때 비움), 로그아웃·예약 취소 성공은 토스트, 게시판 글쓰기 검증·일정표 신청/외부인/팀 신청 안내(`checkSignupPeriod` 등)는 토스트. 관리자 쪽 오류 alert 는 그대로.
  ⑤ 탭 타깃: `.gt-link`·`.gt-sec button` 32px, 참여 멤버 칩 ×·음악 취향 칩 × 24px, 일정표 「🙋 N명」 28px. ⑥ **주간 시간표가 폰(≤480px)에서 7일 한 화면**(종전 `min-width:460px` 로 금·토가 가로 스크롤 뒤에 숨음) — 칸이 좁아 라벨은 `_weekCellNarrow()` 때 압축(`_blockCellShort`: 고정팀/대체/모임/사유 5자, 대관 「🎭 대기/🎭 대관」; 전체는 title).
  ⑦ 운영안내 [+ 새 문서 추가](`quickAddDoc`)는 prompt 3번 대신 관리자 › 문서관리 편집기로 이동. ⑧ 관리자 멤버현황의 비동기 렌더가 탭을 바꾼 뒤 사라진 `#memberDash` 에 쓰던 오류 가드.
  ⑨ **관리자·폼 쪽 `alert` 전부 토스트로**(가입 모달·마이 저장·참여 멤버 수정·일정 편집기·팀·푸시 구독·문서·관리자 예약/멤버/권한·공지 — 오류 메시지는 `showToast('… 실패: ' + error.message, 5000)`, 줄바꿈 메시지는 한 줄로; 푸시 테스트 결과(여러 줄)는 `gtSheetOpen` 시트). 남은 alert 는 마이그레이션 SQL 을 보여주는 안내뿐.
  ⑩ 게시판 글쓰기 폼: 제목·내용 라벨 `.gt-field-label`(필수 `*`), 빈 칸은 `.gt-field-err`(빨간 테두리) + 포커스, 입력하면 해제. ⑪ 멤버현황 「권한 안내」: `ROLE_MATRIX` 한 배열로 **≤640px 는 기능별 카드 `.role-cards`**(역할 4칸 2×2), 그 위는 표 `.role-table-wrap` — CSS 가 폭에 따라 하나만 보인다. 테스트 `tests/ui-gatheo-blocks.js` 15절(46). 테스트 `tests/ui-gatheo-blocks.js` 14절(42)·`tests/ui-gatheo-perf-block.js`(압축 라벨). 확인된 정상: 예약 취소는 행 삭제(상태 변경 아님), 숨은 멤버 판정은 이름 기반 `isHiddenMember`.
- **게더링 관리자 「시간차단」 탭(2026-11-08 재점검 — 「중복 차단 오류」)**: 판정은 한 곳 `timeBlocksOverlap(a, b, today)`(겹치면 `{s,e,from,to}`) — **오늘 이후만** 본다(지난 1회 차단·끝난 반복 차단은 무시; 종전엔 지난 날짜의 1회 차단 때문에 같은 요일 반복 차단을 못 넣었다),
  1회 차단 날짜가 상대 반복 차단의 `skip_dates` 면 안 겹침, 두 기간이 겹쳐도 그 안에 해당 요일 날짜가 없으면(`_rangeHasDow`) 안 겹침. `timeBlocksConflict(a,b)` 는 `!!timeBlocksOverlap` 로 남김.
  **추가/수정 정책**: `blockFullyCovered(ins, blocks)` 로 **완전 중복(추가해도 달라지는 칸이 없음)만 막고**(인라인 `#blockFormResult` 「이미 전부 차단된 시간입니다: …」), 일부 겹침은 `confirm` 에 겹치는 차단(`_blockText`)을 보여준 뒤 추가(겹친 칸은 두 차단 모두 적용). 여러 날짜는 덮인 날짜만 건너뛰고 나머지 추가(결과칸 「건너뜀」).
  반복 차단은 1회 차단이 덮지 못하고, 건너뛰는 날(skip_dates)·늦게 시작·먼저 끝나는 반복 차단도 덮지 못한다. 검사는 항상 `fetchBlocks()` 뒤 최신 자료로. 이중 제출은 `addTimeBlock._busy`/`saveBlockEdit._busy` + 버튼 disabled(빠른 두 번 클릭이 같은 차단을 두 개 만들던 원인).
  입력 검증: 지난 날짜 거부, 매주 반복은 기간 안에 그 요일이 있어야(`시작일=종료일` 하루 기간은 start_date===end_date 라 1회 차단 모양으로 저장되므로 요일이 그 날짜와 같아야 함), 수정 폼엔 요일 셀렉트 `blk-dw-<id>` 추가, 행 안 오류 `#blk-err-<id>`.
  **출처** `_blockSource(b)` = band(`[고정팀]`/band_claim_id) · sub(`[고정팀 대체]`) · community(`[커뮤니티]`) · admin — 목록에 칩(`.status-badge`), `_blockLocked(b)`(band·sub 이고 band_claim_id 있음)는 **수정/삭제 없이 🔒 안내만**(팀 관리 › 고정 시간 [해제] / 건너뛰기권 [삭제] — 여기서 지우면 `band_slot_claims.block_id`·`band_skips.substitute_block_id` 가 허공을 가리키고 카카오 운영자 세션은 그 표를 못 고친다). 커뮤니티 차단 삭제 확인창엔 「모임 자체는 남습니다」.
  **중복 표시·정리**: `findDuplicateBlocks`(요일·시간·기간·사유 전부 같음) → 행에 「중복」 칩(`.block-list-row.dup`), 머리 `#blockDupAction` [중복 N개 정리]=`cleanupDuplicateBlocks()`(`duplicateBlockExtras`: 묶음마다 먼저 만든 것 하나만 남김, band_claim_id 행은 안 지움, `.in('id')` 일괄 delete). 사유만 다른 겹침은 행 아래 `⚠ 겹침 · …`(`.block-list-warn`)로만 알린다.
  달력 칸은 `getBlocks(date, time)`(적용되는 차단 전부, 고정팀→대체→커뮤니티→운영 순) — `getBlock` 은 첫 번째, 주간 칸 라벨 `_blockCellReason`(「사유 +N」)·title 은 전부 나열. 목록 글자는 줄바꿈 허용(`.block-list-label/.block-list-sub white-space:normal` — 칩이 잘리던 문제). 테스트 `tests/ui-gatheo-blocks.js`(32, 포트 8765), 캡처 scratchpad `blocks/shoot.js`.
- **보안 헤더(2026-11-09, 「보안이 널널하대」)**: HTTPS 자체는 Cloudflare Pages 가 항상 제공(인증서·pages.dev→https). 부족했던 건 응답 헤더 — `functions/_middleware.js` 의 `onRequest` 가 `handle()` 결과를 `withSecurityHeaders()` 로 감싸
  **모든 응답**(정적 자산·섹션 셸·OG·302·Functions JSON)에 `SECURITY_HEADERS`(HSTS 1년+includeSubDomains · nosniff · X-Frame-Options SAMEORIGIN · Referrer-Policy strict-origin-when-cross-origin · Permissions-Policy 카메라/마이크/위치/결제/USB 차단 · CSP)를 붙인다(원본이 이미 낸 같은 이름 헤더는 보존). `_headers` 의 `/*` 블록에 **같은 값**(정적 자산 안전망, 동기화 대상 — 단위 테스트가 두 곳이 같은지 비교).
  CSP 는 단일 파일 SPA(인라인 스크립트·onclick·CDN) 때문에 `default-src 'self' https: wss: data: blob: 'unsafe-inline' 'unsafe-eval'` 로 느슨하지만 `object-src 'none'`·`base-uri 'self'`·`frame-ancestors 'self'`(클릭재킹)·`upgrade-insecure-requests` 는 건다. `wss:` 는 Supabase Realtime, `data:`/`blob:` 은 QR·캔버스. **http:// 이미지·외부 iframe 삽입은 이제 안 된다**(모두 https). 더 조이려면 인라인 스크립트를 파일로 빼고 nonce 필요.
  검증: `tests/middleware-unit.mjs`(47, 통과·셸·302·보존·_headers 동기화) + scratchpad `sec/csp-smoke.js`(실제 index.html·wappen 을 새 헤더로 띄워 CSP 위반 콘솔 0건). Cloudflare 대시보드 쪽(코드 밖): SSL/TLS → Edge Certificates 「Always Use HTTPS」 ON·최소 TLS 1.2, SSL 모드 Full(strict) — 운영자가 확인.
- **쓰기는 서버 경유(gw, 2026-11-10 「A 전체 개선」)**: 카카오 멤버는 DB 입장에서 anon 이라 관리자 권한·본인 확인을 DB 가 가릴 수 없었다 → `functions/gatheo-api.js`(service role)가 대신 실행한다.
  **브라우저**: `_gwInstall(supabaseClient)`(createClient 직후)가 `client.from` 을 감싸 `GW_TABLES`(profiles·reservations·time_blocks·performance_bookings·comments·schedule_guests·schedule_attendees·teams·poll_votes·polls·schedules·documents·notices)의
  **쓰기 전부 + profiles 읽기 전부 + performance_bookings 의 달력용(`GW_PERF_SAFE` id·date·start_time·end_time·status·created_at) 외 컬럼 읽기**를 `GwBuilder`(메서드 호출 목록 기록, thenable)로 바꿔 `POST /gatheo-api {action:'db', table, calls, session?, sb_token?, prefer?}` 로 보낸다 — **호출부는 그대로**(응답 `{data, error{message, code}}` 모양 동일).
  신원 `_gwIds()`: 카카오 = 서버 세션 `localStorage.gaa_session {t,e,k}`(없으면 살아 있는 카카오 토큰으로 `login` 교환, 쓰기면 카카오 팝업까지) + Supabase 세션 `sb_token`(합주팀·이메일 가입) 둘 다 보내고 합주팀 화면(`#band-main-content` 보임)이면 `prefer:'sb'`. 401 이면 세션 버리고 한 번 재시도.
  서버 함수가 없는 환경(정적 서버·테스트: 404/405/501)은 `_gwDown=true` → 종전처럼 직접 호출(기존 UI 테스트는 `supabaseClient = __fakeSb` 로 바꿔 끼워 래퍼를 안 탄다). 부팅 때 캐시된 카카오 멤버는 `_gwBootSessionOk()` — 세션·토큰이 없고 서버가 살아 있으면 **한 번 재로그인**(토스트), 로그아웃은 `_gwSessionClear()`. 세션은 30일(자동 연장 없음).
  전용 액션 `_gwAction()`: `perf_lookup {code, phone}`(연락처까지 맞는 예약만 내려옴)·`perf_cancel {id, phone}`·`kakao_link {name, phone}`(로그인 수단 없는 프로필만 — 이메일 계정은 `kakao_link_self`, 2026-11-23)·`find_id`(가린 이메일)·`ping`·`login {kakao_token}` — `{down:true}` 면 호출부가 종전 직접 방식.
  **서버**: 세션 = HMAC-SHA256(키는 service role 키에서 파생 — 새 환경변수·표 없음, 요청마다 프로필을 다시 읽어 승인·역할 판정 → 강등·차단 즉시 반영). `makeActor`: `member`(승인된 게더링) · `mgr`(운영 총괄/총괄/세션장) · `lead`(총괄 이상) · `sup`(운영 총괄·`ADMIN_KAKAO_ID`) · `bandOk` · `bandAdmin`(승인된 합주팀 + wearegatheo). 신원이 둘이면 규칙을 통과하는 첫 신원으로 실행.
  `parseCalls`(허용 메서드 eq/neq/gt/gte/lt/lte/like/ilike/is/in/not/order/limit/range/select/single/maybeSingle — `or`·임베드 select 거부, update/delete 는 필터 필수) → `POLICY[table]` → `buildQuery`(PostgREST 변환, 소유권은 **추가 필터**로 강제 예: `kakao_id=eq.<나>`).
  규칙 요약: 공지 lead / 문서·일정·투표 mgr / 팀·참석·투표 응답 member / 외부인 줄 본인 것 / 게시글 작성자 강제·수정·삭제 본인 것(mgr 전체)·좋아요 member·고정 mgr /
  예약 insert 는 kakao_id·상태 강제(일반: 2슬롯 이하만 approved)·2개월·5분 제한·겹침(`slotTaken`: 예약 + 살아 있는 대관) 검사, 취소는 본인 것(sup 전체), 상태 변경 mgr /
  time_blocks 는 sup·bandAdmin 전부, 승인 팀은 `[고정팀 대체]` 1회 차단 insert·`skip_dates` update 만, `[커뮤니티] 제목` 차단은 그 제목·날짜 모임이 있으면 insert·없으면 delete(익명 포함) /
  대관 insert 누구나(허용 컬럼만·상태 못 정함·겹침 검사·응답 id,booking_code 만), `{status:'expired'}` 는 누구나(4시간 지난 pending 필터 강제), 나머지 sup /
  profiles: 읽기 — mgr·bandAdmin 전체, member 는 게더링 행(남의 push_subscription 가림), 승인 팀은 본인 행 + 팀 목록 공개 컬럼, 그 외는 본인 행, 익명 거부. 쓰기 — 가입 insert 는 status pending·role 일반·kakao_id/id 강제, 합주팀 upsert 는 id·instruments(auth 이메일 접두) 강제,
  본인 수정은 `SELF_COLS`/`BAND_SELF_COLS` 만, mgr 는 `MGR_PROFILE_COLS`(게더링 행), role 은 sup 만, bandAdmin 은 합주팀 행, kakao_id/member_type/id 변경·`wearegatheo` 표식 심기·delete 거부.
  **새 표·새 쓰기 경로를 추가하면**: `GW_TABLES`(index.html) + `POLICY`(gatheo-api) + 잠금 마이그레이션 표 목록 세 곳. 본인 수정 컬럼이 늘면 `SELF_COLS`. 합주팀 전용 표(band_*)는 종전 RLS 로 직접.
  **DB**: `20261110_booking_guard.sql`(예약·대관 INSERT 트리거 — 날짜 단위 `pg_advisory_xact_lock` + `gaa_slot_conflict` → 겹치면 `SLOT_TAKEN`(sqlstate GA001), 검사 실패는 fail-open, UPDATE 미적용; 화면은 「방금 다른 예약이 먼저 들어왔습니다」) ·
  `20261110_gatheo_lockdown.sql`(13개 표 기존 정책 전부 삭제 → 쓰기 정책 없음, 읽기는 profiles 본인 행만(authenticated)·나머지 공개, performance_bookings 는 달력용 컬럼만 grant; 파일 끝에 되돌리기 SQL) — **새 사이트 배포·확인 뒤 실행**. 잠금 전에도 코드는 동작(service role).
  남은 것: community_applications(신청자 이름·연락처)·community_visits 는 종전 그대로 anon, documents 읽기 공개, time_blocks 겹침은 DB 트리거가 안 봄.
  테스트 `tests/gatheo-api-unit.mjs`(122)·`tests/ui-gatheo-gw.js`(26, `/gatheo-api` 가짜 route), 마이그레이션은 로컬 PG16 으로 검증(동시 6건 중 1건만 성공·anon 쓰기 거부·대관 이름 컬럼 거부).
  **⚠ 두 신원을 같이 보낼 때의 로그인 버그(2026-11-30, 멤버 제보 「프로필 정보 계속 못 부른다고 뜸」)**: `_gwIds` 는 브라우저에 남아 있는 카카오 세션(`gaa_session`)·살아 있는 카카오 토큰(게더링 카카오 로그인 **시도**만 했거나 호스트 센터·포스터 꾸미기에 카카오로 로그인한 흔적)을 이메일 세션과 **같이** 보내고, 서버는 카카오 신원을 먼저 썼다.
  그 카카오가 미가입·승인 대기면 profiles 조회에 「본인 행만」 필터(`kakao_id=eq.<카카오>`)가 붙어 이메일 계정 행이 0건 → `checkEmailUserApproval` 이 「프로필 정보를 불러올 수 없습니다」 로 멈췄다(로그인 불가; 게더링 카카오 멤버인 사람이 합주팀 계정으로 로그인할 때도 같은 이유로 실패). 막힌 사람이 카카오로 새로 가입 신청해 **중복 계정**이 생기는 원인이기도 했다(→ 관리자 [중복 · 통합]).
  지금: **서버** `dbAction` — ① `orderActors`: profiles 요청이 가리키는 프로필(`id`/`kakao_id` eq 필터, 가입 insert 의 `id`/`kakao_id`)의 주인인 신원을 먼저 ② 조회(select)가 비면(`emptyRead`) 다음 신원으로 다시 ③ 가입 insert 의 `kakao_id` 는 요청 행에 kakao_id 가 있을 때만(값은 내 카카오로 강제) — 이메일 가입에 남아 있던 카카오가 딸려 붙지 않게.
  **화면** `_gwIds` — 이메일로 로그인한 멤버(`authType:'email'`)는 카카오 세션을 **연결된 내 카카오(`linkedKakao`)일 때만** 싣고(저장된 세션은 지우지 않음) `prefer:'sb'`, 카카오 토큰 자동 교환도 안 한다. 로그인 도중(state.user 없음)은 둘 다 보내고 서버가 고른다.
  프로필 조회 실패 문구는 행 없음(PGRST116·data 없음 → 「로그인은 됐지만 가입 정보를 찾지 못했습니다. 운영진에게 문의」)과 통신 오류(「잠시 후 다시」)를 구분하고 `_gaaReportError('login', …)` 로 오류 기록에 남긴다. **새 gw 정책에서 「본인 행만」 필터를 쓸 때는 신원이 둘인 요청을 같이 테스트할 것.** 테스트 `tests/gatheo-api-unit.mjs`(204, 4f절)·`tests/ui-gatheo-gw.js`(67, 14절).
  **가입 중복 확인(2026-11-30, 「같은 이메일·연락처면 등록돼 있다고 떠야」)**: 종전엔 이메일 가입만 같은 이메일을 Supabase 가 막았고(그마저 「이메일 확인」 설정이면 **오류 대신 가짜 사용자** — `identities: []`·무작위 id — 를 돌려줘 그 id 로 프로필이 한 줄 더 생겼다), 카카오 가입·연락처는 확인이 없었다.
  서버 `findSignupDup(env, {phone, email, exceptId})`(게더링 계정만 · 연락처는 숫자 기준 · 이메일은 대소문자 무시 · 돌려주는 건 칸·거절 여부·문구뿐) → ① 공개 액션 `signup_check {phone, email}`(IP 당 1시간 30회, `auth_attempts` scope `signup-check`; 표 없으면 제한 없이) ② profiles 가입 insert 정책의 백스톱(`DUP_PHONE`/`DUP_EMAIL`). 거절된 계정과 겹치면 「운영진에게 문의」.
  화면 `_signupDupCheck(phone, email)`: 이메일 가입(`handleEmailSignup`)은 **signUp 전에** 확인(로그인 계정만 생기고 프로필이 없는 반쪽 계정 방지) + `identities` 빈 배열·already registered 를 「이미 가입된 이메일」로 안내, 카카오 가입(`submitKakaoSignup`)은 `_kakaoSignupDupNotice` 로 **계정 연동 화면**(`showKakaoLinkView`, `#klResult` 에 이유)으로 보낸다. 이미 생긴 중복은 관리자 [중복 · 통합]. 테스트 `tests/gatheo-api-unit.mjs`(214, 4g절).
- **멤버에게 보내는 푸시(2026-11-30)**: 종전 푸시는 전부 운영진용(`/notify-admins`)이라 일반 멤버는 「푸시 알림」을 켜도 받을 것이 없었다. 서버 `/gatheo-api` **`member_push {kind}`** — `res {reservation_id}`(mgr; 예약 주인 한 명에게 「✅ 예약이 승인됐어요/🚫 거절됐어요 · M/D(요일) 시작~끝」, 상태가 approved/rejected 일 때만) · `notice {title}`(lead; 「📢 새 공지」) · `schedule {date}`(mgr; 「🎸 새 합주 일정」).
  전체 발송은 승인된 게더링 멤버 중 구독자에게, **한 번에 `MEMBER_PUSH_PAGE`(30)명씩**(Workers 요청당 외부 호출 한도) — 응답 `{sent, more, next}`, 화면 `_memberPush(kind, payload)` 가 more 가 끝날 때까지 offset 을 올려 이어 부른다. 보낸 사람 본인은 제외, 발송은 `${origin}/push` 재사용.
  부르는 곳: `approveReservation`/`rejectReservation` · `postNotice` · `saveScheduleForDate`(그 날짜에 **처음** 올리는 일정이고 지나지 않은 날짜일 때만 — 수정 저장은 안 보냄). 실패해도 본 작업엔 영향 없음. **가입 승인 푸시는 없다**(요청으로 제외). 테스트 `tests/gatheo-api-unit.mjs`(222, 4h절).
  **권한 안내는 기본 접힘(2026-12-23)**: 관리자 › 멤버 탭의 권한 안내 전체(권한표·푸시 표·역할 설명)가 `<details class="role-guide" id="roleGuide">` — 제목 줄(summary)을 눌러 펼치고, 펼친 상태는 `state.roleGuideOpen`(ontoggle)으로 다시 그려도 유지(새로 접속하면 다시 접힘).
  **권한 안내에 역할별 푸시 표(2026-11-30)**: 관리자 › 「🔐 권한 안내」 아래 `#pushRoleGuide` 「🔔 푸시 알림을 켜면 받는 것」 — `PUSH_MATRIX`(`js/app-3-admin.js`, 권한표와 같은 카드/표 부품 `_roleCardsHTML`·`_roleTableHTML`). 전원: 내 예약 결과·새 공지·새 합주 일정 / **그 밖의 운영 알림은 전부 운영 총괄만**(같은 날 요청 — 총괄·세션장은 일반과 같은 알림만; `/notify-admins` 기본 수신 = 운영 총괄, 종전 3역할). **푸시 수신 대상(`sendAdminPush` 의 roles·`member_push`·`send-reminders`)을 바꾸면 이 표도 같이.** 테스트 `tests/ui-gatheo-blocks.js` 15절.
  **대관 접수 푸시는 서버가(2026-12-09, 「멤버 예약 알림은 오는데 대관 알림이 안 온다」)**: 종전엔 접수한 **방문자 브라우저**가 `sendAdminPush` → `/notify-admins` 를 불러, 방문자 쪽(인앱 브라우저·광고 차단 등)에서 그 요청이 빠지면 알림이 통째로 없었다(멤버 예약은 멤버 브라우저라 정상 — 원인은 추정, 운영 확인 못 함). 지금은 `/gatheo-api` 가 `performance_bookings` insert 성공 직후 같은 요청 안에서 `perfNewPush`(→ `${origin}/notify-admins`, 운영 총괄)를 보내고, 화면은 서버 함수가 없을 때(`_gwDown`)만 직접 보낸다. 테스트 `tests/gatheo-api-unit.mjs`(228).
  **푸시 켜기 실패·초기화·안내 팝업(2026-11-30)**: 「A subscription with a different applicationServerKey already exists」 = 그 브라우저에 예전 VAPID 키로 만든 구독이 남아 있는 것 — `subscribePush` 가 옛 구독을 `unsubscribe()` 하고 한 번 다시 구독한다(저장 실패도 실패로 안내). 같은 날 운영자가 기존 구독을 전부 비웠다(`update profiles set push_subscription = null`, 요청).
  `gtPushIntroOnce()`(`loginUI` 끝, 1.5초 뒤): 계정·브라우저마다 **한 번**(`localStorage gaa_push_intro_1:<기록 키>`) 시트 「🔔 푸시 알림이 생겼어요」(`#gtPushIntro`: 세 가지 알림 + [나중에]/[알림 켜기]=`subscribePush`, 운영진에겐 「운영진 알림도 다시 켜야」 한 줄, 푸시 미지원 브라우저는 [확인]만). 다른 시트·모달이 떠 있거나 그사이 화면을 나갔으면 다음 접속으로 미룬다. 로컬(127.0.0.1)은 안 뜸(`window.__gaaPushIntroTest`). 테스트 `tests/ui-gatheo-gw.js`(69, 15절).
- **외부 라이브러리 자체 호스팅(2026-11-10)**: supabase-js 2.119.0·marked 18.2.0(UMD)·DOMPurify 3.4.17 을 `vendor/<이름>/<파일>.v<버전>…js` 로(파일명에 버전 = `/vendor/*` 불변 캐시, npm pack 으로 받음 — 컨테이너에서 jsdelivr 는 막혀 있음). index.html·wappen/index.html 의 `<script src>` 는 `/vendor/…` 절대 경로.
  종전엔 버전 없는 jsdelivr 주소(`npm/marked/marked.min.js` 는 최신 marked 에 그 파일이 없어 깨졌을 수 있음). 올릴 땐 새 파일을 넣고 태그 경로를 바꾼다. 남은 외부 스크립트: 카카오 SDK 1.43.0(버전 고정)·GTM, 스타일: Pretendard(버전 고정).
- **포털로 버튼(2026-11-10)**: 게더링 앱 바 맨 왼쪽 `.cm-ib.gt-back`·합주팀 `.band-header .band-back` = `showPortal()`. **로그아웃하지 않는다**(포털 [게더링]/[고정 합주팀] 이 복구된 세션으로 바로 재진입; 자동 로그아웃은 카카오 토큰을 같이 쓰는 호스트 센터 로그인까지 끊어 채택 안 함).
- **운영 개선 묶음(2026-11-10 「B-8,9,10 / C-13~17」)**:
  **공용 규칙 `shared/rules.js`**(클래식 스크립트 겸 부수효과 import — `globalThis.GAA_RULES`, freeze): `TIMES`·`PERF_EXPIRE_MS`·계좌(`BANK_NAME/ACCOUNT/HOLDER/LINE`)·회차 수식(`bandCycle*`·`bandExtOffset`·`bandNextCycle`·`bandInferCycle`·`bandSkipResolution`·`bandExtDates`). 브라우저는 `<script src="/shared/rules.js">`, 서버 함수(send-reminders·send-sms·gatheo-api·community-admin)는 `import '../shared/rules.js'`.
  **계좌·슬롯·회차 일수를 다른 파일에 다시 적지 말 것**(`tests/shared-rules-unit.mjs` 가 사본을 찾으면 실패, Deno Edge Function `check-band-payments` 사본은 같은 결과인지 비교). community-admin 의 TIMES 가 10:00~ 로 낡아 오전 8·9시 모임 수락이 실패하던 것도 이때 고침.
  **대관 자동취소**: `/send-reminders` POST 가 올 때마다(크론 하루 6회쯤, scope 무관) 4시간 지난 pending 을 `expired` 로(응답 `expired` 수). 화면의 lazy 판정·관리자 탭 sweep 은 그대로.
  **브라우저 오류 수집**: `js/app-1-core.js` 머리의 수집기(`_gaaReportError`, error·unhandledrejection, 세션당 8건·같은 메시지 1회, 로컬은 안 보냄) → `functions/client-log.js`(출처 검사·20KB·5건·전화/이메일/토큰 가림) → 표 `client_errors`(마이그레이션 `20261110_client_errors.sql`, 정책 없음; 표 없으면 Cloudflare 로그만). **앱 안 브라우저 오류는 버린다**(2026-11-16): 인스타·페이스북·카톡 인앱이 끼워 넣은 다리 코드의 「Java object is gone」 류(`NOISE_RE` — client-log.js 와 수집기 두 곳 같은 목록, 단위 테스트가 비교).
  **관리자 「🛠️ 운영 도구」 탭(운영 총괄)** `renderAdminOpsSection`: 오류 기록(같은 메시지 묶음·횟수·화면·역할·기기, `/gatheo-api client_errors|client_errors_clear`) + **백업 내려받기** `opsBackupDownload`(`backup_tables` → 표마다 `backup_table {table, offset}` 1,000행씩 → `gatherallaround-backup-YYYYMMDD.json`; 대상 `BACKUP_TABLES`, 없는 표는 `missing`). 절차·복구는 `docs/BACKUP-RUNBOOK.md`.
  **숨김 멤버**: `profiles.hidden`(마이그레이션 `20261110_profile_hidden.sql`) — `isHiddenMember(m)` 는 boolean 이면 그 값, 컬럼 없으면 종전 이름 목록(`_LEGACY_HIDDEN_NAMES`). 관리자 › 멤버 수정에 「멤버 목록에서 숨김」 체크(바뀔 때만 전송, 컬럼 없으면 빼고 저장), 관리자 목록에 「숨김」 칩. 서버 `MGR_PROFILE_COLS` 에 hidden.
  **자동 테스트**: `bash tests/run-all.sh [unit]`(단위 전부 + 8765/8766 서버 띄워 화면 전부, 요약·종료 코드) = `.github/workflows/tests.yml`(push master·claude/**, playwright **1.47.0 고정** — 최신 버전은 포스터 꾸미기 테스트가 흔들렸다). 화면 테스트의 브라우저 경로는 `PW_CHROMIUM`(run-all 이 이 컨테이너의 `/opt/pw-browsers/chromium` 을 자동 지정). 배포를 막지는 않는다(빨간 표시·메일).
  **화면 QA(합주팀·공연·호스트·커뮤니티·대관, scratchpad `qa2/run.js` — 390/820px)**: pageerror·넘침 0. 한 줄 `alert` 131곳을 `showToast` 로(여러 줄·SQL 안내 15곳은 alert 유지), `#auto-toast` 는 줄바꿈 허용·`max-width: 100vw−32px`·z 100000(시트 위). 탭 영역: `.portal-back-btn` 36px(음수 마진으로 위치 유지), 호스트 센터 링크·문의하기 `.lnk`·합주팀 바닥 연락처·`<summary>` 2종·시간 띠 체크박스 32px.
- **커뮤니티 신청자 명단은 서버 경유(2026-11-10)**: `community_applications`(이름·연락처·답변)를 공개 키로 읽고 쓰지 않는다 — 종전엔 모임 상세가 방문자 브라우저로 명단 전체(`select('*')`)를 내려받았다.
  서버 `functions/community-admin.js handleApplications`(action 이 `app_` 로 시작): `app_counts {meeting_ids}`(거절 제외 수) · `app_public {meeting_id}`(행마다 `{status, form_data(select·multi 질문 답만)}` — 정원·선택지 마감 계산용, 이름·연락처 없음) ·
  `app_apply {meeting_id, name, phone, email, form_data}`(같은 연락처(숫자 기준) 409 `dup`, 저장) · `app_mine {name, phone}`(둘 다 맞는 행만) · `app_cancel {app_id, phone}`(연락처 일치) ·
  `app_auth {meeting_id, pw}` → 모임장 토큰(HMAC, 모임 id 에 묶임·2시간; 비밀번호 확인은 RPC `community_can_edit` → Edge `verify-meeting-password` → `verify-community-admin` 순 = 화면 `checkCommunityOrganizer` 와 같은 순서) · `app_list` / `app_status {app_id, status}` / `app_delete {app_id}`(토큰 필수, `meeting_id=eq.` 로 이 모임 신청만).
  브라우저(`js/app-5-community.js`): `_cmApi(action, payload)`(404/405/501 이면 `_cmApiDown` → 종전 직접 조회 폴백)·`_cmOrgApi`(토큰 첨부, 401 이면 `communityEditAuth`·`communityOrgTok` 해제). `renderCommunityDetail` 은 인증된 모임장이면 `app_list`, 아니면 `app_public` — `state.communityCurrentAppList` 에 공개 방문자는 이름이 없다.
  `checkCommunityOrganizer` 성공 때 `app_auth` 로 `state.communityOrgTok[id]` 를 받는다. 마이그레이션 `20261110_community_applications_lockdown.sql`(정책 전부 삭제 + RLS, 정책 없음 = service role 만; 끝에 되돌리기) — **배포 확인 뒤 실행**. `/send-email` 은 service role 이라 무관.
  테스트 `tests/community-admin-unit.mjs`(45, 7절)·`tests/ui-community-apps.js`(25).
- **커뮤니티 상시 모집(2026-11-11, 마이그레이션 `20261111_community_open_meetings.sql` — meeting_date/meeting_time NOT NULL 해제)**: 만들기 폼 맨 위 체크 `#cc_open`(`ccOpenToggle()` 이 달력·날짜·시간 묶음 `#ccWhenWrap` 을 숨김) → `submitCommunityCreate` 가 날짜·시간 검사·충돌 검사·`time_blocks` insert 를 건너뛰고 `meeting_date:null, meeting_time:null, status:'active'` 로 저장(NOT NULL 오류 23502 면 마이그레이션 안내 토스트).
  표시: 목록은 날짜 있는 모임 뒤 「상시 모집」 묶음(카드 시간 자리에 「일정 협의」), 상세 눈썹 「상시 모집 · 일정 협의」·신청 마감 「상시」, 수정 폼 날짜 칸 「상시 모집」. 지난 모임으로 넘어가지 않으므로 끝낼 땐 모임장이 [모집 마감](is_closed)·정원·신청 마감일로 닫는다. 삭제 때 time_blocks 정리는 날짜 있는 모임만. 테스트 `tests/ui-community-apps.js`(20).
  **기존 모임 → 상시 모집 전환(같은 날)**: 수정 화면(모임 정보 탭)의 체크 `#ce_open`(날짜 있는 모임만) → `saveCommunityMeetingEdit` 가 confirm 뒤 나머지 내용을 종전대로 저장하고 **`/community-admin {action:'app_open_switch', meeting_id, token, prev_title}`**(모임장 토큰; 401 이면 `communityEditPw` 로 `app_auth` 를 다시 받아 한 번 재시도)를 부른다 — 서버가 service role 로 meeting_date/meeting_time 을 null 로 PATCH 하고 1회 차단(`[커뮤니티] 현재 제목|이전 제목`·그 날짜)을 지운다. NOT NULL 이면 409 `not_null` + `20261111_community_open_meetings.sql` 안내. 서버 함수 없는 환경은 직접 update 폴백. 반대 방향(상시 → 날짜 지정)은 없다.
  ⚠ 처음엔 RPC `community_update_meeting` 에 `open_ended` 를 실어 보냈는데(마이그레이션 `20261111_community_open_switch.sql` — 남아 있지만 화면은 안 씀) 운영에서 RPC 가 FORBIDDEN 이 아닌 오류로 실패 → `communityUpdate` 의 직접 update 폴백이 `open_ended` 를 컬럼으로 보내 「Could not find the 'open_ended' column」 이 났다(2026-11-11). **`communityUpdate` 는 RPC 실패를 삼키고 직접 update 로 넘어가므로 컬럼이 아닌 키를 payload 에 넣지 말 것.** 운영 RPC 가 왜 실패하는지는 미확인(추정: `community_can_edit` 의 `digest()` 가 `search_path=public` 에서 안 보임 — pgcrypto 는 extensions 스키마).
- **커뮤니티 만들기: 이전 모임에서 가져오기 + 정원 선택(2026-11-11)**: 만들기 폼 맨 위 카드 `#ccCopyCard`(`ccCopyCardHTML()` — `_ccCopySources()`: 공개 목록(지난 모임 포함) 중 질문이나 설명이 있는 모임, 최근 것부터; 없으면 카드 숨김) 셀렉트 `#cc_copy_src` + [질문 복사][설명글 복사][둘 다] = `ccCopyFrom('fields'|'desc'|'both')`: 질문은 `form_fields` 깊은 복사 → `state.communityCreateFields` + 편집기 재렌더, 설명은 `renderMarkdown(description)` 을 `#cc_desc` 에(옛 평문도 같은 경로). 이미 적은 내용이 있으면 confirm. 수정 화면에는 없다.
  **정원은 선택**: 만들기에서 비우면 `capacity:null`(종전 필수) — 목록 「정원 제한 없음」, 상세 「제한 없음」, `communityIsClosed` 는 정원 없으면 인원으로 닫지 않는다. 날짜 있는 모임도 같다. 테스트 `tests/ui-community-apps.js`(23).
- **이용 흐름 기록(구글 애널리틱스 GA4 `G-GTNNQQ0W43`, 2026-11-16 「어디서 멈추는지」)**: `js/app-1-core.js` 의 `gaaTrack(name, params, key)`(같은 name+key 는 페이지를 연 동안 한 번, `gtag` 없으면 조용히 무시) — **이벤트 이름이 곧 단계**라 GA 에서 맞춤 측정기준 등록 없이 유입경로(퍼널)로 묶는다.
  공간 대관 `perf_view`(섹션 진입) → `perf_time_selected`(`_perfCalOnChange` 범위 완성) → `perf_form_view`(`goPerfStep2`) → `perf_submit`(접수 성공) / 커뮤니티 `meet_view`(`renderCommunityDetail`, 모임별) → `meet_apply_open`(`cmApplySheetOpen`) → `meet_apply_submit` /
  공연 `show_view`(`renderShowDetail`) → `show_book_open`(`openBookingSheet`) → `show_book_submit` / 합주팀 `band_landing_view`(`showBandMenu`) → `band_times_view` → `band_signup_view` → `band_signup_submit`. 넘기는 값은 `meeting_title`·`show_title`·`qty` 뿐 — **이름·연락처·예매번호 금지**(테스트가 검사).
  **화면 제목**: SPA 라 제목을 안 바꾸면 GA 「페이지」 보고서가 한 줄로 뭉친다(종전엔 처음 들어온 주소의 제목만 찍힘) → `_pushNav(path, title?)` 가 주소를 바꾸기 **전에** `gaaSetTitle(title || gaaTitleFor(path))`(GA 의 자동 화면 기록이 그 순간의 제목을 읽음), `_routeToPage` 도 같은 제목. 상세는 「모임명 | 커뮤니티」·「공연명 | 공연 예매」(서버 OG 제목과 같은 모양), 나머지는 「공간 대관 | Gather all around」 식(`_GAA_SECTION_TITLES`/`_GAA_SUB_TITLES`, 티켓 화면은 「내 티켓」 — 예매번호 안 넣음). 새 섹션·하위 화면을 만들면 두 표에 추가.
  GA 쪽(코드 밖): 관리 › 이벤트에서 `*_submit` 4개를 「주요 이벤트」로 표시, 탐색 › 유입경로 탐색에서 단계에 이벤트 이름을 차례로. 테스트 `tests/ui-community-apps.js`(25)·`tests/ui-shows.js`(50).
- **모임 만들기 이중 제출(2026-12-30, 「모임을 만들었는데 두 개가 생김」)**: `submitCommunityCreate` 에 중복 방지가 없어 사진 업로드·저장을 기다리는 동안 [모임 만들기]를 다시 누르면 같은 모임이 두 번 들어갔다(원인은 코드로 추정 — 운영 자료는 확인 못 함). 지금은 `submitCommunityCreate._busy` + `#ccSubmitBtn` 비활성(「만드는 중…」), 본체는 `_submitCommunityCreate`. 이미 생긴 중복은 모임장이 하나를 삭제. 테스트 `tests/ui-community-apps.js`(36).
- **주인 없는 타임 신청 정리(2026-11-11, 「신청이 없는데 다른 팀 신청 중」)**: `bandDefStatus` 의 `wait` 는 pending `band_slot_claims` 가 있으면 뜨는데, `rejectBandProfile` 이 프로필만 rejected 로 바꾸고 신청은 pending 으로 남겼다(가입 화면은 anon 이라 팀 상태를 못 봄 → 자료를 고쳐야 함).
  이제 거절 때 그 팀의 pending 신청을 rejected 로 닫고, `renderBandAdminTab`(가입 신청·팀 관리 탭)이 **거절·탈퇴한 팀의 남은 pending 신청을 한 번에 rejected 로 정리**(토스트)한다. 테스트 `tests/ui-band-slots.js` 끝 절(100).
- **공간 대관 승인 안내 문자(2026-11-16, 마이그레이션 `20261116_perf_approved_sms.sql` — `performance_bookings.approved_sms_sent_at`)**: 관리자 [승인](`approvePerfBooking`) 성공 뒤 `_perfSendApprovedSms(id)` 가 `/send-sms {booking_id, kind:'approved'}` 를 부른다(결과 토스트).
  서버 `handlePerfApproved`: 공개 호출이지만 service role 로 대조 — status approved · 이용일이 오늘(KST) 이후 · 휴대폰 번호 · 미발송일 때만, 1회 보장은 `approved_sms_sent_at=is.null&status=eq.approved` 조건부 PATCH 선점(발송 실패 시 되돌림). **컬럼이 없으면 보내지 않는다**(`no-column` + 마이그레이션 안내 토스트). 마이그레이션이 기존 승인 건을 발송 완료로 표시해 소급 발송 없음.
  본문 `buildApprovedText`(제목 「게더 올 어라운드 예약 확정」): 입금 확인·일시·인원·예약번호·예약 조회·인원 변동 안내·맨 끝 홈페이지 주소 `https://gatherallaround.com/perf`(https:// 가 없으면 문자 앱이 링크로 안 만든다; 문의 전화번호 대신, 2026-11-16 요청) — **금액·계좌·도어락 번호 없음**. 수정 화면에서 상태를 approved 로 바꾸는 경로(`savePerfEdit`)는 문자 없음. `/send-sms` GET 진단 `대관_승인문자_컬럼`. **문자에 넣는 주소는 항상 `https://` 를 붙인다**(고정팀 승인 문자의 `BAND_SITE` 도 같은 날 고침) **그리고 주소는 한 줄에 혼자 둔다** — 「주소 · 아이디 · 비밀번호」 처럼 같은 줄에 다른 글이 붙으면 링크가 안 걸렸다(실기기 확인). 테스트 `tests/send-sms-unit.mjs` 10절(`SHOW_TEXT=1`).
- **공간 대관 안내 문자 2종(2026-11-30, 마이그레이션 `20261130_perf_guide_sms.sql` — `performance_bookings.guide_sms_sent_at/checkout_sms_group_id/checkout_sms_at`)**: 본체는 **`shared/perf-sms.js`**(서버 전용 모듈 — send-sms·send-reminders·gatheo-api 가 import).
  ① **「공간 사용 안내」**(`buildGuideText`: 예약 정보·주소·**1층 현관/지하 1층 비밀번호**·Wi-Fi·매뉴얼 주소·냉난방기/빔프로젝터·주의사항·담당자 연락처·`/perf` 주소) — 승인(입금 확인)된 예약에만, 이용일이 오늘~2일 뒤(`PERF_GUIDE_DAYS`)·시작 전일 때 1회(`guide_sms_sent_at` 조건부 PATCH 선점, 실패 시 되돌림).
  **출입 번호·담당자 연락처는 소스에 없다** — `band_settings`(운영안내 › 공간 이용 안내에서 저장하는 그 값)에서 읽고, 번호가 하나도 없으면 보내지 않는다(`no-door`). 주소·매뉴얼 주소는 `shared/rules.js` `SPACE_ADDRESS`·`MANUAL_URL`(화면 `spaceGuideParts` 와 공용).
  ② **「퇴실 안내」**(`buildCheckoutText`: 10분 뒤 종료·냉난방기/장비/전등 OFF·분리수거·원위치·잠금) — 안내 문자를 보낼 때 **솔라피 예약 발송**으로 종료 10분 전(`PERF_CHECKOUT_MIN`)에 걸어 둔다: `POST /messages/v4/send-many/detail {messages, scheduledDate:'…+09:00'}` → `groupInfo.groupId` 를 `checkout_sms_group_id` 에, 취소는 `DELETE /messages/v4/groups/<id>/schedule`(공식 SDK 6.1 소스로 확인; 과금은 발송 시점, 최대 6개월 뒤까지). GitHub 크론은 몇 시간씩 늦어 분 단위 발송에 못 쓴다.
  `perfCheckoutSync(env, bk, {drop})` 가 **예약 문자를 예약 상태에 맞춘다**(멱등): 승인·안내 발송됨·10분 전이 안 지남이면 있어야 하고(시각이 다르면 취소 뒤 다시 예약), 그 밖(취소·거절·`drop`)엔 취소 + 기록 비움.
  부르는 곳: 관리자 [승인] 뒤 `_perfGuideSms(id)` = `/send-sms {booking_id, kind:'guide'}`(2일 넘게 남았으면 `too-early` — 매일 도는 실행이 그때 보냄) · 거절/취소/수정 뒤 `kind:'perf_sync'` · 삭제 **전** `{drop:true}` · 고객 취소는 서버 `perf_cancel` 이 직접 · **크론 `/send-reminders` POST 마다 `perfGuideSweep`**(scope 무관, 응답 `perf_guide {guide, scheduled, cancelled, skipped}` — 놓친 발송·정리의 안전망). `/send-sms` 두 kind 는 공개 호출이지만 서버가 예약을 다시 읽어 판정한다.
  운영 총괄 테스트: 공간대관 탭 머리 `#perfSmsTest` 「📨 안내 문자 테스트」 3버튼 = `perfSmsTest(btn, 'guide'|'checkout'|'schedule')` → `/gatheo-api perf_sms_test`(sup, 내 프로필 번호로만; schedule = 30일 뒤로 예약했다가 바로 취소 — **솔라피 예약·취소가 실제로 되는지 확인하는 버튼**). `/send-sms` GET 진단 `대관_안내문자_컬럼`·`대관_퇴실문자_예약_대기`·`대관_안내문자_출입번호`.
  한계: 안내 문자를 보낸 뒤 날짜·시간을 고치면 퇴실 문자만 새 시각으로 옮기고 안내 문자는 다시 보내지 않는다. 삭제 때 정리 호출이 실패하면 퇴실 문자가 나갈 수 있다. 테스트 `tests/perf-sms-unit.mjs`(31, `SHOW_TEXT=1`)·`tests/gatheo-api-unit.mjs`(226, 4i절).
- **게더링 일정표 슬롯 정원(2026-11-17, 마이그레이션 `20261117_schedule_capacity.sql` — `schedules.capacity integer`, null = 제한 없음)**: 일정 편집기의 시간 줄마다 「정원 N명」 칸(`.sched-cap input` → `schedEditorUpdateEntry(…,'capacity')`, 저장 `capacity` 1~999 또는 null).
  **세는 것 = 그 슬롯의 멤버 신청 + 외부인 합**(화면 「🙋 N명」과 같은 수 — 개인 신청·팀으로 신청·외부인이 같은 자리를 쓴다). 도우미는 `js/app-1-core.js`: `_slotCapacity(date, key)`·`_slotUsed`·`_slotLeft`(정원 없으면 Infinity)·`_slotFresh`(정원 있는 슬롯만 신청 직전 `fetchScheduleAttendees([date])` 로 최신 명단)·`_slotFullErr(error)`.
  화면(`renderScheduleView`): 정원 있으면 「🙋 3/4명」, 신청자 없으면 칩 「정원 N명」, 차면 칩 「마감」(`.gt-cap-chip.full`) + [+ 신청]→비활성 [마감]·[+ 외부] 비활성(내 신청·내 외부인 줄의 취소·수정은 가능). `toggleSlotAttendance`·`gtTeamApply`(남은 자리 < 미신청 팀원이면 전체 거절 — 일부만 넣지 않음, 시트에 「정원 N명 · 남은 자리 M명」)·`gtGuestSheet/Save`(인원 수 셀렉트를 남은 자리까지만)가 검사한다.
  **동시 신청은 DB 트리거가 막는다**: `gaa_attendee_capacity_guard`(schedule_attendees BEFORE INSERT)·`gaa_guest_capacity_guard`(schedule_guests INSERT/UPDATE — 줄이는 수정은 통과)가 슬롯 단위 `pg_advisory_xact_lock` 뒤 다시 세어 넘으면 `SLOT_FULL`(sqlstate GA002) → 화면 「방금 정원이 찼어요」. 정원 없는 슬롯·날짜/그룹 단위 행·DELETE 는 안 건드리고 검사 실패는 fail-open. 로컬 PG16 검증: 동시 6건 중 남은 자리만큼만 성공, 팀 3명 한 번에(남은 2) 전체 거절.
  저장(`saveScheduleForDate`)은 나중에 추가된 컬럼(`OPTIONAL = ['allow_guests','capacity']`)이 로딩된 행에 없으면 처음부터 빼고, 그래도 거절되면 오류 문구의 컬럼을 빼고 재시도 — 빠진 설정은 **저장 완료 토스트 자리에** SQL 파일 이름과 함께 안내(따로 띄우면 덮인다). insert 먼저 → 옛 행 삭제 순서는 그대로. 테스트 `tests/ui-gatheo-capacity.js`(23, 캡처 `SHOT_DIR=`).
  **팀 정원(같은 날 추가 — 같은 마이그레이션 파일이 `schedules.team_capacity integer` + `schedule_attendees.team_id text` 도 만든다, 첫 판을 실행했어도 다시 실행)**: 편집기 시간 줄 「팀 정원 N팀」(`.sched-cap.team input` → `teamCapacity`). `gtTeamApply` 가 팀 신청 행에 `team_id` 를 남기고(컬럼 없으면 `/team_id/` 오류를 잡아 빼고 재시도 + `state._attNoTeamCol`), **그 슬롯 행의 서로 다른 team_id 수 = 신청한 팀 수**(`fetchScheduleAttendees` → `state.scheduleSlotTeams[date][key]`, select 도 컬럼 없으면 빼고 다시 — 명단이 통째로 비면 안 됨).
  도우미 `_slotTeamCap`·`_slotTeams`·`_slotTeamNames`·`_teamFullErr`. 화면 칩 「팀 n/N」(`.gt-teamcap-chip`, 차면 빨강 `.full`, title 에 팀 이름), 팀 시트 「팀 정원 N팀 · 신청한 팀 M팀 (이름…)」 + 찬 슬롯은 새 팀의 [팀 전체 신청] 비활성. **이미 신청한 팀의 팀원 추가·개인 [+ 신청]은 팀 정원과 무관**(개인 신청 행은 team_id 없음 — 인원 정원만 본다), 팀원이 각자 취소해 그 팀의 team_id 행이 다 없어지면 팀 수에서 빠진다. 이 기능 전에 팀으로 신청한 행은 team_id 가 없어 팀 수에 안 잡힌다.
  DB: 같은 트리거 `gaa_attendee_capacity_guard` 가 새 팀일 때만 세어 넘으면 `TEAM_FULL`(GA003) → 「방금 팀 정원이 찼어요」. 로컬 PG16: 동시 5팀 중 2팀만, 인원·팀 정원 동시 적용 확인. 저장 `OPTIONAL = ['allow_guests','team_capacity','capacity']`(오류 문구 대조는 `'col'` 또는 `\bcol\b` — capacity 가 team_capacity 에 걸리지 않게).
  **외부인 상한(2026-12-02, 마이그레이션 `20261202_schedule_guest_capacity.sql` — `schedules.guest_capacity integer`, null = 정원 안에서 제한 없음)**: 편집기 시간 줄 「외부인 N명」(`.sched-cap.guest input` → `guestCapacity`). 그 슬롯 외부인 합계(`schedule_guests.guest_count`)의 상한 — 인원 정원과 **둘 다** 지켜야 한다. 도우미 `_slotGuestCap`·`_slotGuestLeft`(= min(남은 정원, 상한 − 지금 외부인))·`_guestFullErr`, 화면 칩 「외부 n/N」(`.gt-guestcap-chip`, 차면 `.full`), `gtGuestSheet/Save` 가 인원 수를 그만큼만. 차도 멤버 신청은 그대로. DB: `gaa_guest_capacity_guard` 가 `GUEST_FULL`(GA004). 저장 `OPTIONAL` 맨 앞에 `guest_capacity`. 테스트의 정원 칸 선택자는 `.sched-cap:not(.team):not(.guest)`. 로컬 PG16 확인(6명 뒤 1명 거절·멤버 24명 통과·31번째 SLOT_FULL). 테스트 `tests/ui-gatheo-capacity.js`(27).
- **섹션 홍보 배너(2026-11-17, 시안 A 「사진 한 줄」 — 시안 아티팩트 https://claude.ai/artifact/WWWYWJBQVDWEWbJTQEv5j8)**: 앱 바 바로 아래 66px 띠 `.sec-promo`(사진 `/img/portal/<이름>.webp` 위 어두운 그라데이션 + 굵은 한 줄·보조 한 줄·›, 사진 위라 두 모드 모두 흰 글자) — **목록 화면에만**: 커뮤니티 목록(`renderCommunityList`, 알약 탭 앞·만들기 폼 열렸을 땐 없음·테스트 탭 없음) / 공연 목록(`renderShowsList`, `#showsListTabs` 앞) / **공간 대관 1단계만**(`renderPerfStep1`, 단계 표시 위 — 2단계 신청서·조회엔 없음: 예약 흐름을 방해하지 않게).
  `js/app-1-core.js` 의 `sectionPromoHTML(section)`(설정 `_PROMO`: 커뮤니티 → 공간 대관 고정 문구 / 공연 예매 → 가장 가까운 모집 중 모임 「M/D(요일) 제목」, 없으면 고정 문구 / 공간 대관 → 문구 고정 `PROMO_PERF_OPEN_TITLE`「신촌에서 같이 합주할 팀 찾습니다!」(요청)) → 자동 띠는 `_promoHydrate` 가 `_promoMeetings()`(커뮤니티에 들어온 적 있으면 `state.communityMeetings`, 아니면 `community_meetings` 조회 5분 캐시; 공개·마감 아님·지나지 않음)로 제자리에서 글자·목적지만 고친다.
  대관 띠의 목적지는 `_promoPick('open')` — 상시 모집(날짜 없는) 모임 중 제목이 문구와 같은 것 → 「합주」 든 것 → 아무거나, 없으면 커뮤니티 목록. 이동 `sectionPromoGo`(모임은 `window.__routeCommunityMeeting = id; showCommunitySection()`). **사진은 홍보하는 내용의 대표 사진**(2026-11-17 요청): 대관 홍보 = 대관 첫 공간 사진(`portalHeroUrls()[0]`), 모임 홍보 = 그 모임 `cover_image_url`(자동 띠는 사진 없이 그렸다가 hydrate 가 넣는다 — 모임·사진이 없거나 못 불러오면 `_PROMO.img` 공간 사진). 문구는 코드 고정(관리자 편집은 나중).
  애널리틱스 `promo_view`/`promo_click` `{promo_from, promo_to}`(화면당 한 번). 테스트 `tests/ui-community-apps.js`(29, 캡처 `SHOT_DIR=`)·`tests/ui-shows.js`(51).
- **게더링 계정: 비밀번호 재설정 + 이메일 계정 ↔ 카카오 연결(2026-11-23 점검·수정)**
  **재설정이 깨져 있던 것**: 메일 링크(`#access_token…&type=recovery`)로 들어오면 supabase-js 가 해시를 지우며 popstate → `_routeToPage('portal')` → 포털이 떠서 **새 비밀번호 화면이 안 보였다**(실측) + `initSession` 이 `recoveryMode` 가 서기 전에 세션을 복원해 **비밀번호를 안 정한 채 로그인만 된 상태**가 됐다(그 뒤 마이 › 비밀번호 변경은 현재 비밀번호를 요구).
  지금: **index.html 머리 스크립트**(gtag 보다 앞)가 토큰을 주소에서 떼어 `window.__pwReset` 에만 둔다 — `{hash}`(`?pwreset=<해시 토큰>` 우리 메일) / `{at, rt}`(Supabase 기본 메일의 해시) / `{expired}`(`error_code=otp_expired`) — 주소는 `/` 로(토큰이 애널리틱스·방문 기록에 안 남고, supabase-js 가 해시를 볼 일도 없다).
  `initSession` 머리가 `__pwReset` 이면 세션 복원 없이 `showResetPwScreen()`(만료면 `showResetPwExpired()` = 비밀번호 찾기 화면 + 안내). **토큰은 [비밀번호 변경]을 누를 때 쓴다**(`handleResetPw`: `verifyOtp({token_hash, type:'recovery'})` 또는 `setSession` → `updateUser` → `signOut()`(전 기기) → 로그인 폼에 이메일 채움) —
  메일 보안 검사·미리보기가 링크를 먼저 열어도 1회용 토큰이 안 닳고, 화면만 열고 나가면 로그인되지 않는다. 확인 뒤 `updateUser` 가 거절되면(`_pwErrText`: 같은 비밀번호·약함·과다) `__pwReset.authed` 로 토큰을 다시 쓰지 않는다. [취소하고 로그인으로]=`cancelResetPw()`. 화면 전환 공용 `_pwLandingOnly(formId)`.
  **메일 발송**: `_sendPwResetMail(email)` — ① `/send-email {action:'pw_reset', email}`(`functions/send-email.js handlePwReset`: 우리 출처만 · 서비스 롤 `POST /auth/v1/admin/generate_link {type:'recovery'}` 로 토큰만 발급(메일 X) → Resend 로 `https://gatherallaround.com/?pwreset=<hashed_token>` 링크 메일(`buildPwResetEmail`) ·
  속도 제한 `auth_attempts`(scope `pw-reset`, ip 칸에 IP / `e:<이메일 sha256 앞 32>`): IP 1시간 6회 → 429, 같은 이메일 5분 1통(조용히 ok) · 없는 이메일도 ok(가입 여부 비노출) · `@band.gatheo.kr` 는 메일 없음 · Resend 키·속도 제한 표가 없거나 실패면 `ok:false`)
  → ② `ok:false`/404 면 종전 `resetPasswordForEmail(email, {redirectTo: origin + '/'})`(Supabase 기본 메일 — **시간당 2통 제한**, 커스텀 SMTP 미설정으로 보임), 429 는 우회하지 않고 안내. `/send-email` GET 진단 `재설정메일_속도제한_표`·`재설정메일_발송방식`.
  **「보냄」 기록은 발송 성공 뒤에만(2026-11-30)**: 종전엔 요청(IP)·이메일 해시 두 줄을 발송 **전에** 남겨, 첫 발송이 실패(토큰 발급·Resend 오류)한 뒤 5분 안에 다시 누르면 「방금 보낸 주소」로 보고 메일 없이 ok 를 돌려줬다(화면은 「보냈습니다」, 실제 발송 없음·기본 메일 폴백도 안 탐). 지금은 IP 줄만 먼저, 이메일 해시 줄은 Resend 가 성공한 뒤. 5분 안 재요청은 `{ok:true, recent:true}` → 화면 「조금 전에 보냈습니다 … 5분 뒤 다시」.
  `/send-email` GET 진단 추가: `재설정메일_최근24시간 {요청, 발송_기록}`(개인정보 없음)·`Resend_도메인`(이름: 상태 — verified 가 아니면 메일이 안 나간다; 발송 전용 키면 「확인 불가」).
  마이 › 비밀번호 변경 아래 [현재 비밀번호를 잊었어요 · 재설정 메일 받기]=`gtSendMyPwReset`(내 이메일로 같은 경로). 합주팀 계정(가짜 이메일)은 대상 아님.
  **카카오 연결**: 종전엔 카카오로 처음 들어온 사람이 가입 모달 「기존 계정 연동」에서 **이름+전화번호만** 맞추면 그 프로필에 자기 카카오가 붙었다(멤버 연락처를 아는 누구나 남의 계정으로 들어올 수 있었음) + 연결해도 이메일 로그인 때 만든 예약·글(`kakao_id` = 계정 id)과 카카오 로그인 기록(카카오 ID)이 따로 놀았다.
  지금: 서버 `/gatheo-api` **`kakao_link_self`** — 「이메일 계정 주인」(`sb_token`)과 「카카오 계정 주인」(`kakao_token` 또는 서버 세션) **둘 다** 확인돼야 `profiles.kakao_id` 를 채운다(게더링 계정만 · 이미 다른 카카오와 연결 409 `linked_other` · 그 카카오가 다른 프로필에 있음 409 `kakao_taken` · 같은 카카오면 멱등) + `syncIdentity`(reservations.kakao_id · comments.kakao_id · polls.created_by 의 계정 id → 카카오 ID).
  **기록 키 통일**: 연결된 계정은 이메일로 로그인해도 서버 `makeActor().uid` = 카카오 ID(합주팀 제외), 화면 `state.user.kakaoId` = `profiles.kakao_id || 계정 id` + **`state.user.profileId`(= 계정 id, 프로필 행 조회·푸시 구독은 이것으로)** · `linkedKakao`. 예전에 연결한 사람의 옛 기록은 이메일 로그인 때 `_gwIdentitySyncOnce`(`identity_sync`, 브라우저당 한 번 `gaa_idsync_<id>`)가 옮긴다.
  화면: ① 마이 목록 줄 `#gtKakaoLinkRow` 「카카오 계정 연결」=`gtLinkKakao()`(카카오 팝업 → 닉네임 확인창 → 연결; 인앱 리다이렉트 로그인은 `sessionStorage.gaa_link_kakao`(5분)로 돌아와 이어 함; 연결되면 「연결됨」) ② 가입 모달 연동 화면 = **이메일 + 비밀번호**(`#klEmail/#klPassword/#klResult`, `submitKakaoLink` → `_sbPasswordToken`: 저장 안 하는 임시 supabase 클라이언트로 토큰만 — 이 브라우저의 로그인 상태 불변, Supabase 자체 로그인 횟수 제한 적용) → `_enterAsLinkedKakao`. [비밀번호를 잊으셨나요?]=`kakaoLinkForgotPw`.
  **팝업은 클릭 직후에**(같은 날 실사용 「카카오 로그인을 완료하지 못했습니다」): `gtLinkKakao` 는 **다른 await 보다 먼저** `_kakaoPopupDetailed()`(`{token}`|`{error:'no-sdk'|'failed', detail}`)를 부른다(세션 조회 뒤에 띄우면 브라우저가 팝업을 막을 수 있음). 이 브라우저에 살아 있는 카카오 토큰(`_gwKakaoToken()`)이 있으면 팝업 없이 그 계정으로(`_kakaoNick()` 으로 이름 확인, 만료면 팝업).
  실패는 토스트가 아니라 시트 `_gtLinkFailSheet`(`#gtLinkFail`: 이유(카카오 오류 문구)·팝업 차단 허용·**다른 방법 = 로그아웃 → 카카오 로그인 → 「계정 연동하기」에서 이메일·비밀번호** · [다시 시도]). 마이 수정 폼의 재설정 메일 링크는 `.find-link-btn` 한 줄(오른쪽 정렬), `#changePwResult` 는 min-height 없음.
  옛 액션 `kakao_link {name, phone}` 은 남아 있지만 **이메일 로그인 계정이 있는 프로필**(`hasAuthUser`: `/auth/v1/admin/users/<id>`)·합주팀은 거부(`need_login`). 연결 해제 화면은 없다(운영진이 DB 에서 `kakao_id` 를 비움).
  테스트 `tests/ui-gatheo-account.js`(52, 실제 supabase-js + 가짜 supabase.co)·`tests/send-email-unit.mjs`(30)·`tests/gatheo-api-unit.mjs`(153, 4b절).
- **계정 통합(2026-11-23, 마이그레이션 `20261123_profile_merge.sql` — DB 함수 `gaa_merge_profiles(p_keep text, p_drop text)`)**: 같은 사람이 이메일 가입 + 카카오 가입으로 두 프로필을 가진 경우(연결 때 409 `kakao_taken` 이 나는 상황) 운영 총괄이 하나로 합친다.
  화면: 관리자 › 멤버 목록 줄의 **[중복 · 통합]**(`renderAdminMemberListEl` — `_memberDupes(m, members)`: 전화번호 숫자(10자리 이상)가 같거나 이름이 같은 다른 게더링 계정이 있을 때만, 운영 총괄만) → `gtMergeSheet(id[, otherId, keepId])`(후보가 둘 이상이면 고르는 시트 `#gtMergePick`) →
  서버에 계획 조회(dry) → 시트 `#gtMergeBody`(「남는 계정」/「없어지는 계정」 카드 `.merge-card.keep/.drop`: 로그인 방식·역할·가입일, 전화번호가 다르면 동명이인 경고, 옮겨지는 것·되돌릴 수 없음) → [통합하기]=`gtMergeRun(keepId, dropId)`(confirm → 실행 → 목록 새로고침, 오류는 시트 안 `#gtMergeResult`).
  서버 `/gatheo-api {action:'profile_merge'}`(sup 만): `{a_id, b_id, dry:true[, keep_id]}` → `{keep, drop, swappable, kakao_lost}` — **남길 쪽 = 이메일 로그인 계정(`hasAuthUser`)이 있는 쪽**(고를 수 없음; 없앨 쪽에 로그인이 있으면 그 로그인이 갈 곳을 잃는다), 둘 다 없으면 역할 높은 쪽 → 먼저 가입한 쪽(이때만 `swappable`, [남길 계정 바꾸기]), 둘 다 있으면 409 `both_login`, 합주팀 400, 로그인한 본인 계정을 없애는 건 400 `self`.
  `{keep_id, drop_id}` → `rpc/gaa_merge_profiles`(함수 없으면 `no_function` + SQL 파일 안내). DB 함수(security definer, **service_role 만 execute**, 한 트랜잭션): 프로필 id 로 남긴 기록(schedule_attendees·schedule_guests·poll_votes — 같은 슬롯/투표에 둘 다 있으면 남는 쪽 것, reservations.participant_ids·teams.members·schedules.members 는 값 안의 id 치환·컬럼 타입 무관) 이동 →
  작성자 키 통일(reservations/comments.kakao_id·polls.created_by: 두 계정이 써 온 키 → 남는 계정의 기록 키 = 카카오 ID, 없으면 계정 id) → 없앨 프로필 삭제 → 남는 프로필에 카카오 ID(없을 때만)·빈 칸(phone/instruments/music_taste/avatar_url/email) 채움. 역할·상태는 남는 쪽 그대로. 오류 `MERGE_SAME/NOT_FOUND/BAND/DROP_HAS_LOGIN`.
  로컬 PG16 검증(uuid[]/jsonb 참여 멤버, 카카오 둘, anon·authenticated 실행 거부). 테스트 `tests/gatheo-api-unit.mjs`(167, 4c절)·`tests/ui-gatheo-gw.js`(37, 11절).
- **회원 탈퇴 · 거절된 멤버 삭제(2026-11-24, 마이그레이션 `20261124_profile_delete.sql` — DB 함수 `gaa_delete_profile(p_id text)`)**: 종전엔 프로필을 지우는 길이 없었다(gw 가 profiles delete 를 거부, 「차단」은 status rejected 로만).
  **탈퇴**: 마이 맨 아래 작은 링크 `#gtWithdrawLink` 「회원 탈퇴」(`.gt-withdraw`) → `gtWithdrawSheet()`(지워지는 것·남는 것 안내 + `#gtWithdrawConfirm` 에 「탈퇴」 입력, 운영 총괄은 「역할을 넘긴 뒤」 안내만) → `gtWithdrawRun()` → `/gatheo-api {action:'profile_withdraw', profile_id}`(요청자의 신원 중 그 프로필과 일치하는 것이 있어야 — 본인만 · 합주팀 400 · sup 400) → 성공하면 이 브라우저의 로그인 흔적(`gaa_session`·`gaa_kakao_uid`·Supabase 세션(local)·카카오 토큰)을 지우고 포털로.
  **거절 삭제**: 관리자 › 멤버 목록의 거절된 줄 [삭제] + 「🚫 거절됨」 묶음 머리 `#rejectedDeleteAllBtn` [전체 삭제](운영 총괄만) = `deleteRejectedMembers(ids?)`(confirm 에 「삭제하면 다시 가입 신청 가능 — 계속 막으려면 거절 상태로 둘 것」) → `profile_delete {ids≤100}`(sup 만, **status rejected 인 게더링 계정만** 지움 — 승인·대기·본인은 건너뜀, 하나도 없으면 409 `not_rejected`).
  DB 함수(security definer, service_role 만 execute, 한 트랜잭션): 일정표 신청·외부인 줄·투표 응답 삭제 → 다른 사람 예약의 participant_ids 에서 빼기(배열 `array_remove`/JSON `-`) → teams.members·schedules.members 의 그 칸을 빈 자리로(`memberId:null`, memberName·leader 제거) →
  작성자 키(계정 id·카카오 ID)로 남긴 것: **앞으로의 예약은 삭제, 지난 예약·게시글·만든 투표는 남기되 `user_name`/`creator_name` = 「탈퇴한 멤버」·키는 ''** → 프로필 삭제 → `auth.users` 삭제(권한이 없어 실패하면 `auth:'failed'` → 서버가 관리 API `DELETE /auth/v1/admin/users/<id>` 로 지움 — 남으면 같은 이메일로 재가입 불가). 서버는 프로필 사진 파일(`community-images/avatars/<id>-…`)도 지운다(best-effort).
  함수가 없으면 `no_function` + SQL 파일 안내. 공연 호스트·포스터 꾸미기 계정(카카오 ID 기준 별도 표)은 건드리지 않는다. 로컬 PG16 검증(uuid[]/jsonb 참여 멤버, json/jsonb 팀, anon 실행 거부). 테스트 `tests/gatheo-api-unit.mjs`(181, 4d절)·`tests/ui-gatheo-gw.js`(49, 12절).
  **운영 총괄의 바로 탈퇴 처리(2026-12-22, 「승인된 멤버를 바로 지우는 버튼」)**: 관리자 › 멤버 목록의 **승인된 줄 [탈퇴 처리]**(`removeMemberNow(id)`, 운영 총괄만 · 본인(`_isMeMember`)·운영 총괄 역할·합주팀 줄엔 없음) → confirm(지워지는 것·남는 것·다시 가입 신청 가능 — 계속 막으려면 [차단]) → `/gatheo-api {action:'profile_remove', id}`(sup 만, 한 번에 한 명; 합주팀 400 `band` · 본인 400 `self` · 대상이 운영 총괄 400 `sup`; 승인·대기·거절 상태 모두 가능) → 본인 탈퇴와 같은 `gaa_delete_profile`(`removeOne`) → 목록·`state.cachedMembers` 새로고침. 새 마이그레이션 없음. 테스트 `tests/gatheo-api-unit.mjs`(239)·`tests/ui-gatheo-gw.js`(72).
- **합주팀 운영 안내에 공간 이용 정보 추가(2026-11-24, 마이그레이션 `20261124_band_settings.sql`)**: `bandGuideHTML()` 맨 앞에 4절 — 「기본 정보」(주소·출입 방법·Wi-Fi, 이것만 펼침) · 「이용 시 주의사항」 · 「시설 이용법 및 세팅」(매뉴얼 구글 문서 `BAND_MANUAL_URL` 새 창·냉난방기·빔프로젝터) · 「문의처」 → 뒤에 종전 7절(모두 접힘), 총 11절.
  **출입 번호·담당자 연락처는 소스에 적지 않는다**(저장소·JS 가 공개 — 민감정보 규칙): 표 `band_settings(key, value)` 의 `door_1f`·`door_b1`·`ops_contact`·`sound_contact`(`BAND_SETTING_KEYS`). RLS: 읽기 = 승인된 합주팀(`band_is_approved()` 신규 헬퍼) + 운영 계정, 쓰기 = 운영 계정(`band_is_admin()`), anon 권한 없음. gw 를 안 타는 합주팀 전용 표(직접 조회).
  `bandPageTab('guide')` 가 계정마다 카드를 다시 그리고(`dataset.for`) 열 때마다 `bandGuideLoadSettings()` → `bandGuideApplySettings()`(`#bandGuideDoor` 「[1층 현관] … · [지하 1층] …」, 값 없으면 「운영팀이 따로 안내드립니다」 / `#bandGuideOps` 기본 `PORTAL_PHONE` / `#bandGuideSoundRow` 값 없으면 숨김, 번호는 `_bandContactHTML` 로 tel 링크).
  운영 계정(`isBandAdmin()`)에게만 기본 정보 절 안 입력 칸 `#bandGuideAdmin`(`bs-<key>` 4칸 + [저장]=`bandGuideSaveSettings` upsert onConflict key, 결과 `#bandGuideAdminResult`, 표가 없으면 SQL 파일 안내). 로그아웃(`handleBandLogout`·`logoutUI`)은 `bandGuideReset()` 으로 카드와 `state.bandSettings` 를 비운다.
  로컬 PG16 검증(운영 계정 쓰기·승인 팀 읽기만·승인 전 팀/게더링 멤버 0행·anon 거부). 테스트 `tests/ui-band.js`(75, 7c절 — 소스에 번호가 없는지도 검사).
- **이탈률 개선(2026-11-24, GA 10/27~11/23: 대관 이탈 53%·1인당 48초)**: ① **공간 대관 1단계 순서** = 단계 표시 → **사진·요금 카드 `.perf-col-intro`**(사진 → `.perf-intro-lead` 한 줄 소개 → 요금 띠) → 달력(`.perf-cal-title` 「날짜·시간 선택」) → 공간 소개 글·유의사항·환불 → **홍보 띠는 맨 아래**(예약 흐름 위에서 커뮤니티로 내보내지 않게).
  `.perf-layout` 은 DOM 순서 intro·cal·info, 넓은 화면(>900px)은 grid 로 달력이 왼쪽 두 줄·소개/상세가 오른쪽. 갤러리 사진은 **경량 WebP(`portalHeroUrls()`, `data-full` 원본은 라이트박스만)** + 3번째부터 `loading=lazy`(종전엔 원본 0.7~3.6MB × 11장을 전부 받음).
  ② **첫 화면 시간**: 섹션으로 바로 들어온 부팅(해시 있음)은 최소 노출 `BOOT_MIN_DEEP_MS`(0.3s, 포털은 종전 0.9s)·글꼴 대기 0.2s, index.html 머리의 marked·DOMPurify 는 본문 끝(앱 스크립트 앞)으로, Pretendard CSS 는 `media=print → all` 비차단, jsdelivr·supabase·kakaocdn `preconnect`. **포털 → 섹션 전환 로딩도 약 1.3초 → 약 0.6초**(같은 날 승인): `showPortalLoading()` 최소 노출 `PORTAL_LOADING_MS`(0.25s) + 걷힘 0.38s, 글자 흔들림은 `.pll-fast`(간격 0.015s·주기 0.6s — 짧은 노출 안에 17글자가 모두 움직이게).
  **커뮤니티는 `showPortalLoading({until: 자료 Promise})`** — 방문 수·모임 목록·예약/차단을 다 받을 때까지 덮고(상한 `PORTAL_LOADING_CAP_MS` 5s), 걷히기 시작하는 순간 목록이 이미 그려져 있다(종전엔 1.3초를 꼭 채운 뒤 그림; `/meet/<id>` 딥링크도 같은 경로라 빨라짐). 와펜 이동 `{hold:true}` 는 종전 그대로(걷지 않음·간격 0.055s·주기 1s). 부팅 오버레이(정적 HTML)의 연출 속도도 그대로.
  ③ GA 「주요 이벤트」(`*_submit` 4개) 지정은 코드 밖 — 운영자가 GA 관리 화면에서. 테스트 `tests/ui-community-apps.js`(30). `tests/ui-wappen.js` 는 이 컨테이너에서 모달 클릭 타임아웃으로 실패(이 변경 전에도 동일).
- **게더링 운영안내 › 고정 탭 「공간 이용 안내」(2026-11-24)**: 합주팀 운영 안내의 앞 4절(기본 정보·이용 시 주의사항·시설 이용법 및 세팅·문의처)을 게더링 멤버에게도 — 본문은 **한 곳 `spaceGuideParts(idp, extra)`**(`js/app-6-band.js`, `[{icon,title,body,open}]`; idp = 값 요소 id 접두 `bandGuide`|`gtSpace`)를 두 화면이 같이 쓰고 값 채우기도 공용 `spaceGuideApply(idp, s)`. 문구를 고치면 두 화면에 같이 반영된다.
  `renderDocsPage` 가 문서 분류(`documents.category`) **뒤에** 고정 탭 `GT_SPACE_CAT` 을 붙인다(문서가 0건이어도 이 탭은 있음 — 종전 「등록된 운영 안내가 없습니다」 화면은 없어짐; 기본 선택은 종전처럼 첫 분류). 탭 내용 `gtSpaceGuideHTML()` = `.docs-card` 4장(`docs-card-space-<i>`, 기본 정보만 펼침, `toggleDocsCard`). 문서(documents)가 아니라서 관리자 문서관리에는 안 나온다.
  **출입 번호·담당자 연락처는 합주팀과 같은 표 `band_settings`** — 카카오 멤버는 DB 입장에서 anon 이라 직접 못 읽으므로 서버 `/gatheo-api` **`space_info`**(승인된 게더링 멤버·sup 읽기, 정해진 4개 키만, 표 없으면 `missing`) / **`space_info_save {settings}`**(운영 총괄만, upsert `on_conflict=key`, 표 없으면 409 `no_table` + SQL 파일 안내). 합주팀 계정은 이 경로가 아니라 종전 RLS 직접 조회.
  화면: `gtSpaceLoad()`(탭을 열 때마다, `state.spaceInfo`/`spaceInfoMissing`) → `gtSpaceApply()`, 운영 총괄(`isSuper()`)에게만 기본 정보 카드 안 입력 칸 `#gtSpaceAdmin`(`gs-<key>` 4칸 `.gt-space-grid` + [저장]=`gtSpaceSave`, 결과 `#gtSpaceAdminResult`) — 여기서 저장해도 합주팀 안내에 같이 반영(반대도). 로그아웃(`logoutUI`)이 `state.spaceInfo` 를 비운다. 서버 함수가 없는 환경은 「운영팀이 따로 안내드립니다」.
  테스트 `tests/gatheo-api-unit.mjs`(191, 4e절)·`tests/ui-gatheo-gw.js`(62, 13절 — 소스에 번호가 없는지도 검사).
- **대관·게더링 세부 QA(2026-12-14, scratchpad `qa3/perf.js`·`qa3/gatheo.js` — 가짜 supabase 로 접수→조회→취소→관리자, 멤버·운영 총괄 두 역할의 모든 탭을 390/820/1100px·다크로 돌며 pageerror·넘침·`undefined` 글자·작은 버튼 수집)**: 고친 것 —
  ① **대관: 오늘 이미 시작한 시간을 고를 수 있었다**(지난 날짜만 막음) → `_perfSlotPast(dateStr, idx)` 를 주간 칸·시간 칩·`perfWeekSlotClick`·제출이 본다. 서버(`POLICY.performance_bookings` insert)도 오늘 지난 시각·**3시간 미만(`PERF_MIN_SLOTS`)·인원 1~30 밖**을 거절(종전엔 화면만 검사).
  ② **대관 연락처는 휴대폰 번호만**(`^01[016789]\d{7,8}$`, 화면 인라인 오류 + 서버) — 종전 서버는 숫자 9자리 이상이면 통과라 문자가 못 가는 번호·조회(10자리 이상 필요)가 안 되는 번호로 접수됐다.
  ③ **이용일이 지난 예약은 고객 취소 불가**(조회 카드에 버튼 없음 + 서버 `perf_cancel` 이 `past` 로 거절). ④ **고객 취소 푸시도 서버가**(`perf_cancel` 안에서 `/notify-admins`, 접수 푸시와 같은 이유 — 화면은 `_gwDown` 일 때만). ⑤ 「알게 된 경로 › 기타」 입력값 escape + 상태 보존.
  ⑥ 음악 취향 편집 `initMtEdit` 가 `artists` 배열·숫자도 받는다(문자열만 가정 → 마이 › 수정이 통째로 죽을 수 있었음). ⑦ 「나」 찾기를 `_gtMe()` 로 통일 — 종전 `m.kakao_id === … || m.email === state.user.email` 은 두 email 이 모두 비면(`undefined === undefined`) **첫 멤버를 나로 잡을 수 있었다**(운영 자료는 null/undefined 라 안 걸렸지만 칸 구성이 바뀌면 남이 예약 참여 멤버로 자동 추가됨).
  ⑧ 관리자 멤버현황 `.stat-card` 가 긴 이름에 폭을 넘던 것(`min-width:0; overflow-wrap:anywhere`). 확인된 정상: 대관 요금(평일/주말·5인 초과 1회 가산)·입금 대기 겹침 거절·4시간 지난 대기 시간 재예약·이중 제출 방지·조회(소문자·하이픈 없음)·게더링 예약 겹침/차단/2개월/5분 제한·일정표 신청 기간·게시판 글의 스크립트 미실행. 남긴 것: 게시판 좋아요는 브라우저 저장소 기준(기기를 바꾸면 한 번 더 누를 수 있음). 테스트 `tests/gatheo-api-unit.mjs`(233).
  **누르는 영역 28px(2026-12-15 후속)**: 위 QA 에서 28px 미만으로 잡힌 15종을 전부 올렸다 — 일정표 [팀][+ 외부][+ 신청/취소](인라인 `min-height:26px` → 28), 예약 참여 멤버 칩 ×·음악 취향 칩 ×(24 → 28), 팀 폼 닫기 ×·`.slot-leader`·`.slot-remove`·`.song-chip-remove`·`.mt-genre-chip`·`.docs-card-title`·`.comment-delete-btn`·관리자 역할 셀렉트, 글 속 링크(대관 카드 전화번호·「공간대관 탭」·멤버 전화번호 복사 = `.gt-tap-inline`)는 `inline-block`+위아래 패딩(줄 간격은 음수 마진으로 유지), 대관 신청서 체크박스 라벨 `min-height:28px`. 새 버튼을 만들 때 인라인으로 26px 이하를 주지 말 것(점검은 scratchpad `qa3/lib.js audit()` 의 `small`).
- **일정 저장 중복(2026-12-21, 「마감 시간 고쳐 저장했더니 일정이 2개」)**: `saveScheduleForDate` 는 「새 행 insert → 옛 행을 id 로 delete」 라 **두 번 겹쳐 돌면**(저장 버튼 연속 클릭·느린 통신에 다시 누름) 둘 다 같은 옛 id 만 지우고 새 행이 두 벌 남는다(원인은 코드로 추정 — 운영 자료는 확인 못 함).
  지금: `saveScheduleForDate._busy` + `#schedSaveBtn` 비활성(「저장 중…」), 본체는 `_saveScheduleForDate`. 이미 두 벌인 날짜는 `schedEditorInit` 이 똑같은 줄(그룹·시작·끝·팀·메모)을 한 줄로 불러오므로 **[편집] → [저장]** 으로 정리된다(신청 명단은 날짜+슬롯 키라 영향 없음). 테스트 `tests/ui-gatheo-capacity.js`(29).
- **팀 구성 폼 선택 칸(2026-12-22, 「세션은 선택으로 · 멤버 보기 힘들다」)**: 세션은 글자 입력 대신 `<select class="slot-session-input">`(`TEAM_SESSIONS` 보컬·기타·베이스·키보드·드럼; 옛 팀에 적힌 다른 이름은 그 줄에서만 선택지로 남음), 멤버 `<select class="slot-member-select">` 는 `_teamMemberOptionsHTML(slot)` — 프로필 `instruments` 의 첫 해당 악기(`_teamSessionOf`, 없으면 「그 외」)로 **`<optgroup>` 묶음 + 그 안은 이름순**, 그 줄에서 고른 세션 묶음이 맨 위(세션을 바꾸면 `renderTeamSlots` 다시).
  **숨김 멤버(`isHiddenMember` — 같은 사람의 여벌 계정 등)는 멤버 목록처럼 선택지에서 뺀다**(이미 그 줄에 들어가 있는 사람은 유지). 같은 날 후속: 묶음 부품을 `_memberGroupsHTML(members, optionFn, first)` 로 빼서 **예약 참여 멤버 `#participantSelect`·참여 멤버 수정 `#editParticipantSelect`** 에도 적용(「팀」 묶음 뒤에 세션별 묶음). 새 멤버 선택 칸은 이 부품을 쓸 것. 테스트 `tests/ui-gatheo-team-apply.js`(32).
- **사용자용 정리(2026-12-22, 「사용자들을 위해 정리 필요한 부분」)**: ① 멤버 화면에 뜨던 개발자용 알림창(일정표 신청·게시판 답글/좋아요/삭제의 「Supabase SQL Editor 에서 … ALTER TABLE」, 프로필 사진의 SQL 파일 이름)을 **사용자 문구 토스트 + `console.error`** 로 — **멤버가 보는 문구에 SQL·파일 이름을 넣지 말 것**(운영 총괄 전용 화면의 마이그레이션 안내는 그대로).
  ② 예약 안내 시트(`gtRulesSheet`)에 서버 규칙 추가: 2시간 이하 바로 확정 · 일반 멤버 2개월 이내 · 예약/공간 대관(입금 대기 포함)/고정팀·차단과 겹치면 불가 · 5분에 한 번 — 서버 `POLICY.reservations` 를 바꾸면 이 문구도.
  ③ 커뮤니티 안내 알림창(이미 신청·사용 요청 보냄·사진 업로드 실패·상태 변경 실패) → 토스트. ④ **자동 복사가 막힌 브라우저의 `prompt` → `gaaCopySheet(text, title)`**(`js/app-1-core.js`, `#gaaCopySheet` — 다른 시트 위에 따로 뜨고 열린 시트를 닫지 않음, [복사]=`execCommand('copy')` 시도): 공유 링크 6곳·포털 전화번호. 새 복사 기능의 폴백은 이 부품을 쓸 것.
  ⑤ 쓰이지 않던 `quickAddNotice`(입력창 2번짜리 공지 작성 — 부르는 곳 없음) 삭제. ⑥ 합주팀 [입금 확인] 금액 입력은 `bandDepositSheet(id)` 시트(`#bandDepAmt`, 숫자만, 오류 `#bandDepResult`) → `bandMarkDepositPaid(id, btn, amount)`. 남은 `prompt` 는 서식 편집기 링크 주소(`rteLink`) 하나.
  테스트 `tests/ui-gatheo-blocks.js`(48)·`tests/ui-band-slots.js`·`tests/ui-community-apps.js`(30).
- **일정표 카드 목록형(2026-12-22, 「가독성이 좋은가?」 → 시안 A 「목록형」 + 「신청을 누르면 선택」)**: 칩·회색 상자를 없애고 `renderScheduleView` 의 날짜 카드를 다시 짰다.
  머리: 날짜 + (묶음이 하나면) 묶음 이름, 「N그룹 · N슬롯」 표기는 없앰. 그 아래 **신청 상태 띠 `.gt-sig`** 하나(`open` 「신청 받는 중 · …까지」/`soon` 「마감 D-n」/`urgent` 「오늘 마감 · N시간 남음」/`before` 「신청 전 · …부터」/`closed` 「신청 마감됨 · … 마감」/`past`, 외부인 받는 날은 「· 외부인 참여 가능」 덧붙임; 시각 `fmtDT` = 「12/21(월) 23:59」).
  줄 `.gt-slot` = 시간(`.gt-slot-time` 시작 굵게 + 「~ 끝」) · 이름과 인원(`.gt-slot-info`: `h4` = team_name‖묶음 이름, **인원 줄 `.gt-slot-meta`** 「12/30명 · 팀 0/4 · 외부 1/6 ›」/「6명 참여 ›」/「아직 신청 없음」 — 누르면 명단 패널; 팀·외부 정원은 종전 클래스 `.gt-teamcap-chip`/`.gt-guestcap-chip`(차면 `.full` 빨간 글자), 정원이 차면 이름 옆 `.gt-cap-chip.full` 「마감」) · **버튼 하나 `.gt-slot-btn`**(「신청」/내 것 `.gt-applied` 「✓ 신청함」/「마감」/「오픈 전」).
  **버튼을 누르면 줄 아래 선택지 `.gt-slot-opts`**(`gtSlotOpts(btn)` — 한 번에 한 줄만 열림): [나만 신청|내 신청 취소](`toggleSlotAttendance`) · [👥 팀으로 신청](`.gt-team-btn`, 내 진행 중 팀이 있을 때) · [+ 외부|👥 외부 N](`.gt-guest-btn`). 팀도 외부인도 없으면 선택지 없이 바로 신청(내 신청 취소는 confirm).
  묶음이 여럿이면 얇은 제목 `.gt-grp-head`, 팀 일정의 멤버·곡은 `.gt-slot-team`. 테스트는 줄을 `.gt-slot`·인원을 `.gt-slot-meta` 로 찾는다(`tests/ui-gatheo-capacity.js` 29·`ui-gatheo-guests.js` 24·`ui-gatheo-team-apply.js` 32). 캡처 scratchpad `sched/shoot.js`(`PORT/ROLE/CLOSE/MINE2/OPEN/OUT`).
  **목록 정돈(같은 날 후속 「나열된 부분 가독성」)**: 날짜 카드 = `.gt-day#schedDay-<date>`(+`.today`·`.collapsed`) → 머리 `.gt-day-head`(**달력 타일 `.gt-day-cal`**(파란 채움, 「11월」 작게·「20」 크게; 접히면 회색) + `.gt-day-title`(요일 굵게 + 알약 `.gt-day-d` 「D-17」/「오늘」, 아래 줄 `.gt-day-grp` 묶음 이름들) — 글자만 키우는 대신 타일로(「키우기보다 잘 보이게」), 오른쪽에 접혔을 때만 보이는 상태 `.gt-day-sum`·운영진 [편집][삭제] `.gt-day-admin`(펼쳤을 때만)·화살표) → `.gt-day-body`(상태 띠·줄·바닥).
  **일정 종류 색**: 묶음 이름에 「정기」→ `.gt-day.t-reg`(파랑) / 「자유」→ `.t-free`(보라) / 그 밖 `.t-etc`(회색) — CSS 변수 `--day-c/--day-bg` 로 타일 월 띠·종류 알약 `.gt-day-type`·D-day 가 같은 색, 머리 첫 줄은 종류 알약(+ 「+ 뒤풀이」 `.gt-day-rest`), 둘째 줄 요일·D-day. 새 종류 색은 `typeOf` 와 CSS 두 곳.
  **월 띠(같은 날 「월 표시를 탑바로」)**: 달이 바뀌는 자리에 `.gt-month`(「11월 2026」, 페이지 배경색(`--wds-gray-50`) 띠 + 아래 구분선 + **큰 월 글자 1.55rem**(검정·남색·회색 띠를 거쳐 「색은 처음 것, 글씨만 키워서」 로 확정), `position:sticky; top:54px` = 앱 바 높이) — 스크롤해도 그 달 이름이 앱 바 아래에 남는다. 그래서 타일은 **요일(띠)·일(숫자)**, 둘째 줄은 D-day(+접혔을 때 상태 `.gt-day-sub`). sticky 가 되도록 `#memberPanelView` 는 `overflow: clip`(hidden 이면 스크롤 상자가 돼 안 붙는다 — 되돌리지 말 것).
  **가장 가까운 날짜·오늘·신청 받는 중(기간 미설정 포함)만 펼치고** 신청 전·마감·지난 날짜는 한 줄로 접는다 — 머리를 누르면 `gtDayToggle(date)`(상태는 `state.schedOpen[date]`, 다시 그려도 유지; `openScheduleForDate` 는 그 날짜를 펼침). 바닥 「전체 참여 N명 · 멤버 a · 외부 g … 명단 보기 ›」는 글자 한 줄 `.gt-day-total`(button, 명단 `.gt-day-names`), 위 전환은 작은 알약 `.gt-sched-seg`(`.on`).
- **스크립트 파일 누락 자동 복구(2026-12-23, 오류 기록 「initApp is not defined」·「applyTheme is not defined」 각 2회·PC·비로그인)**: 본 스크립트 8개 중 하나가 내려받기에 실패하면(순간 통신 끊김 — 원인은 추정) 마지막 파일이 그 파일의 함수를 불러 화면이 멈췄다.
  `js/app-8-shows.js` 머리의 `_gaaMissingAssets` — 파일 1~7 마다 대표 함수 하나(`gaaTrack`·`initApp`·`removeMemberNow`·`renderPerfStep1`·`renderCommunityList`·`bandGuideHTML`·`applyTheme`)를 `typeof` 로 확인해 빠졌으면 **한 번만** `location.reload()`(`sessionStorage.gaa_asset_retry`, 정상 로딩 때 지움), 다시 실패하면 맨 위 안내 띠 `#gaaAssetFail`([새로고침]). 빠진 상태에선 `initApp()` 을 부르지 않는다.
  **대표 함수 이름을 바꾸거나 다른 파일로 옮기면 이 목록도 같이**(`tests/assets-unit.mjs` 가 그 번호 파일에 함수가 있는지 검사). 재현 scratchpad `assetfail.js`(app-2 요청을 한 번/계속 끊음).
- **사용자 편의 전면 점검(2026-12-23, 「일정표처럼 개선할 곳 전면 체크」 → 9건 전부)**: 폰 폭 캡처(scratchpad `qa3/gatheo.js`·`perf.js`, `ux/cm-shot.js`·`shows-shot.js` = 테스트 사본에 캡처만 끼움, `ux/sheet.py` 로 모아 붙임)로 훑은 결과.
  ① **내 예약**(`renderMyPage`): [예정 N|지난 예약 N] 탭(`#myResSeg`, `state.myResTab`, `gtMyResTab`) — 예정은 가까운 날짜부터·지난 것은 최근부터, 줄 `.gt-res-row`(날짜 타일 `.gt-day-cal` 월 띠·일 + 「수요일 14:00 ~ 16:00」·상태 칩·시간/멤버 + [멤버 수정][예약 취소] xs 버튼). **이미 시작한 예약엔 버튼이 없고 서버도 본인 삭제에 `res_date=gte.<오늘>` 필터**(`POLICY.reservations` delete; 운영 총괄은 전부) — 지난 예약을 지우면 참여횟수(`countParticipationDates` 는 예약 기록 기준)가 줄던 문제.
  ② **예약 화면 고정 띠** `#gtResSticky.gt-res-sticky`(`gtResStickyUpdate` ← `renderParticipantSelector`): 주간에서 시간을 고르면 하단 탭 위에 「12/16(수) 10:00 ~ 12:00 · 2시간 · 바로 확정|승인 후 확정」 + [예약하기](`gtResStickySubmit` → 폼 `requestSubmit`), 원래 `.submit-btn` 은 그동안 숨김. bottom 은 하단 탭 높이를 JS 로.
  ③ **계좌 복사** `gaaCopyAccount()`·버튼 조각 `GAA_ACC_COPY_BTN`(`.gaa-acc-copy`, 계좌번호만 복사) — 대관 조회 입금 안내·합주팀 회차 카드. ④ **커뮤니티 신청 완료 시트** `cmApplyDoneSheet(meeting, name)`(`#cmApplyDone`: 모임·일시·장소·참여비 + [신청 조회][확인]; 종전 토스트 대신).
  ⑤ **대관 공간 소개는 항목별** `PERF_SPACE_INFO` → `perfSpaceInfoHTML()`(한 줄 소개 · 위치(+[지도 보기] 카카오맵 검색 링크·[주소 복사] `perfCopyAddress`) · 구비 장비 표 · 편의시설 칩) — 옛 `PERF_SPACE_DESC_DEFAULT` 긴 글은 삭제. ⑥ **자동 채움** `gaaPrefill(nameId, phoneId)`: 게더링 로그인 상태면 대관(`goPerfStep2`)·공연 예매 시트·커뮤니티 신청 시트의 빈 이름·연락처 칸을 내 프로필(`_gtMe`)로.
  ⑦ **참여횟수**: 0회는 순위에서 빼고 `<details class="gt-stat-zero">` 「아직 참여 기록이 없는 멤버 N명」. ⑧ **마이 › 수정**: 음악 취향 `#gtTasteFold`·비밀번호 변경 `#gtPwFold` 를 `<details class="gt-edit-fold">` 로 접음(저장 버튼이 한 화면 안). ⑨ **베이스 아이콘**은 `/base_icon.png`(종전 raw.githubusercontent 주소 8곳).
  **참여횟수: 예약 ↔ 일정표 분리(같은 날 후속)**: `participationBreakdown(profileId, reservations, schedules)` → `{res, sched, total}`(전부 날짜 수 — res = 예약 참여 멤버로 들어간 날, sched = 일정표 팀 배정 + 직접 신청한 날, total = 합집합; `countParticipationDates` 는 total 그대로). 참여횟수 탭에 **순위 기준** 알약 `#statsBasisSeg` [합계|예약|일정표](`state.statsBasis`, `setStatsBasis`) — 고른 기준으로 순위·막대·0회 접기, 줄마다 「예약 n · 일정표 m」(`.gt-stat-split`). 마이 타일 「참여 횟수」 아래 `.gt-tile-sub` 「예약 n · 일정 m」.
  **참여횟수에서 운영 총괄 제외(같은 날)**: `role === '운영 총괄'` 인 멤버(최경수(관리자))는 참여횟수 탭 순위·0회 목록·「참여 멤버」 수에서 뺀다(`renderParticipationStatsTab` 의 `approved` 필터 — 멤버 목록·예약 참여 멤버 선택·마이 타일에는 그대로).
  테스트 `tests/gatheo-api-unit.mjs`(240)·`tests/ui-gatheo-account.js`(비밀번호 접힘을 펼친 뒤 검사). 화면 테스트는 `xargs -P 6` 으로 나눠 동시에 돌리면 1분쯤.
- **합주팀 로그인이 남은 브라우저의 게더링 카카오 로그인(2026-12-25, 「카카오 로그인하면 합주팀으로 로그인됨」)**: `initSession` 이 Supabase 세션(합주팀)을 찾으면 거기서 끝나 **카카오 캐시(`gaa_kakao_uid`) 복원을 건너뛰었다** — 새로고침할 때마다 게더링은 로그인 폼, 합주팀만 로그인된 상태(재현 scratchpad `dual/repro.js`).
  지금: `checkEmailUserApproval(user, {target, bandQuiet:true})` 가 합주팀이면 `'band-bg'`(상태만 복구) / `'band'`(합주팀 화면 진입)를 돌려주고, `initSession` 은 `'band-bg'` 면 카카오 복원으로 이어 가며 `'band'` 면 `_restoreKakaoQuiet()` 로 게더링 상태만 조용히 복구. 카카오 멤버의 로그아웃(`handleLogout`)은 합주팀 세션이 같이 있으면 `gaa_portal_required` 를 남기지 않는다(그 표식이 다음 부팅에서 합주팀 로그인까지 지웠다).
  같은 날: 예약 고정 띠 `#gtResSticky` 가 **BGM 바에 가려 [예약하기]가 안 보이던 버그** — bottom 을 하단 탭 높이가 아니라 「하단 탭·`#bgm-player` 중 더 위쪽 가장자리」로(`gtResStickyUpdate`). 아래에 고정하는 새 요소는 BGM 바(탭 위 56px)를 같이 피할 것.
- **고정 합주팀 예약권(2026-12-28, 마이그레이션 `20261228_band_tickets.sql`)**: 운영자가 팀에 추가 합주 시간을 주는 권. 표 `band_tickets(profile_id, hours 1~8, expires_on(그날 포함, null=기한 없음), reason, used_date/used_start/used_end(끝 exclusive)/block_id/used_at)` — RLS: 읽기 본인+운영 계정, insert/delete 운영 계정(`band_is_admin()`), update 본인+운영; 트리거 `band_ticket_guard` 가 팀의 hours·기한·사유 변경(`TICKET_LOCKED`)·쓴 권 재사용(`TICKET_USED`, block_id 를 처음 적는 것만 허용)을 막는다. gw 를 안 타는 합주팀 전용 표(직접 조회), 백업 대상(`BACKUP_TABLES`).
  **운영자**(팀 관리 카드 「고정 시간·건너뛰기권」 머리 [+ 예약권] → `#bs-tk-<id>`: 사용 시간 `bt-hours`(1~5)·장수 `bt-count`(1~5)·유효기한 `bt-exp`·사유 `bt-reason` → `bandGrantTicket` 가 장수만큼 행 insert) · 목록 `bandTicketAdminHTML`(「예약권 N장 · 미사용 n」, 칩 `bandTicketChip` 미사용/「M/D 시간 사용」/기한 지남) · [삭제]=`bandTicketDelete`(쓴 권이면 그 1회 차단도 삭제). `fetchBandTickets` → `bandAdminCache.ticketsMap`(표가 없으면 빈 값 + `state._bandNoTickets`, 부여 때 SQL 파일 안내).
  **팀**(`renderBandSlotSection` 머리 아래 `#bandTicketBox` = `bandTicketTeamHTML`: 미사용·예정 사용 줄 + 지난 것 접힘) [시간 고르기]=`bandTicketSheet(id)` — 오늘~min(유효기한, 오늘+`BAND_TICKET_LOOKAHEAD` 28일) 에서 그 시간이 통째로 빈 시작 시각(`_bandFreeDays(from, to, dur)`, 칩은 대체 합주와 같은 `_bandSubDaysHTML`) → `bandTicketPick`: confirm → 재확인 → **권을 `used_date is null` 조건부 update 로 선점** → 1회 차단 `[고정팀 예약] 팀명`(`_bandTicketReason`, band_claim_id 없음) → block_id 기록 → `/notify-admins` 「🎟️ 고정팀 예약권 사용」. **고른 뒤 팀이 바꾸거나 취소하는 기능은 없다**(운영자가 [삭제] 후 다시 부여).
  **팀이 직접 취소(2026-12-30, 「예약권 자체 취소는 가능하게」)**: 잡아 둔 사용이 **내일 이후**면 그 줄에 [예약 취소]=`bandTicketCancel(id)` → `/gatheo-api {action:'band_ticket_cancel', ticket_id}`(승인된 합주팀 `sb_token` · 본인 권(`profile_id=eq.<내 id>`) · 사용일 ≤ 오늘이면 409 `late` · 권을 `used_date=eq.<그 날짜>` 조건부 PATCH 로 미사용으로 되돌린 뒤 그 1회 차단 삭제 · 「🎟️ 고정팀 예약권 취소」 푸시) — 팀 계정은 차단 삭제 권한도, 쓴 권을 되돌릴 권한(트리거 `TICKET_USED`)도 없어 서버(service role)가 대신 한다. **새 SQL 없음.** 취소하면 권이 다시 살아나 다른 시간을 고를 수 있다(유효기한은 그대로). 서버 함수가 없는 환경은 화면이 직접 처리. 위 「고른 뒤 바꾸거나 취소하는 기능은 없다」 는 옛 설명. 테스트 `tests/gatheo-api-unit.mjs`(247)·`tests/ui-band-slots.js`(112).
  **취소 시 반환은 사용일 7일 전까지(2026-12-30 후속)**: 사용일까지 `BAND_TICKET_REFUND_DAYS`(7, 서버 `band_ticket_cancel` 과 같은 값)일 이상 남았으면 권이 미사용으로 돌아오고, 그보다 가까우면 **시간(차단)만 풀리고 권은 사용 처리** — 표시는 「used_date 있음 + block_id 없음」(새 컬럼 없음, 서버가 `{block_id:null}` 만 PATCH, 응답 `refund`). 화면 칩 「M/D 취소 · 사용 처리」, 그 줄엔 취소 버튼 없음, 확인창이 어느 쪽인지 알린다. 푸시 본문 끝에 「· 예약권 반환|사용 처리」. 당일·지난 예약은 종전처럼 취소 불가.
  **고정 사용이 끝나면 예약권도 끝(같은 날 요청)**: `_bandVoidTickets(profileId, endDate)` — 안 쓴 권 + 종료일 뒤(탈퇴면 오늘 뒤)로 잡아 둔 사용(그 1회 차단 포함)을 삭제, 이미 지난 사용 기록은 남김. 부르는 곳: 탈퇴 처리 `removeBandProfile`(토스트에 장수) · 운영자 탭 `renderBandAdminTab` 이 열릴 때 종료 예정일이 지난 팀·거절 팀 것을 한 번에(토스트). 팀 화면은 `bandEndedDate(profile)` 면 예약권 줄을 안 그리고, 시간 고르기는 `band_end_date` 뒤 날짜를 못 고른다(시트 범위 + `bandTicketPick` 검사). 종료 예정일만 지난 팀의 권은 운영자가 탭을 열기 전까지 DB 에는 남아 있다(화면·사용은 이미 막힘).
  **예약권·대체 합주 푸시는 서버가(2026-12-29, 「예약권으로 잡아도 알람이 안 온다」 — 원인은 확인 못 함, 팀 브라우저가 `/notify-admins` 를 부르던 것을 대관 접수와 같은 방식으로)**: `/gatheo-api` 가 `time_blocks` insert 성공 뒤 `bandBlockPush`(1회 차단이고 사유가 `[고정팀 예약]`·`[고정팀 대체]` 일 때만 → 「🎟️ 고정팀 예약권 사용」/「🔁 고정팀 대체 합주」 「팀 · M/D 시작~끝」, 운영 총괄). 화면(`bandTicketPick`·`bandTeamSubPick`)은 `_gwActive()`(`js/app-1-core.js` — 쓰기가 서버를 거치는 중인지: `!_gwDown` + `_gwInstall` 이 붙인 `__gwOn`)가 아닐 때만 직접 보낸다. 건너뛰기권의 대체 합주(`bandSubstitutePick`)도 같은 사유라 이제 알림이 간다. 테스트 `tests/gatheo-api-unit.mjs`(242).
  차단 출처 `_blockSource` 에 `ticket`(시간차단 탭 칩 「예약권」·항상 잠금 「팀 관리 › 예약권 [삭제]로 관리」, 주간 칸 라벨 「예약권」, 다른 팀 겹침 사유 「다른 팀 예약」), 서버 `POLICY.time_blocks` 는 승인 팀의 `[고정팀 예약]` 1회 차단 insert 허용(대체 합주와 같은 줄). 회차·이용료·문자에는 영향 없음. 로컬 PG16 검증(팀 insert 거부·남의 권 0행·시간 변경 거부·재사용 거부·anon 거부). 테스트 `tests/ui-band-slots.js`(107).
- **커뮤니티 목록: 모임이 적을 때(2026-12-29, 「1~2개면 비어 보인다」 → 제안 1~5 전부)**: ① 모집 중 모임이 `CM_BIG_MAX`(3)개 이하면 타임라인 대신 **큰 카드** `.cm-bigs.n<수> > .cm-big`(`_cmBigCardHTML`: 사진 `.cm-big-cover` — 정방형 원본을 자르지 않게 흐린 같은 사진(`.bg`) 위에 통째로(contain), 사진 없으면 `.noimg` 이니셜 · 칩(D-day|상시 모집·모집중·마감 임박·무료) · 제목 · 일시(상시는 「일정 협의」) · 장소 · 소개 두 줄 `_cmExcerpt`(서식 HTML 에서 글자만) · 바닥에 모임장·정원·참여비 + [자세히][참여 신청하기]=`cmListApply(id)`(상세를 열고 신청 시트까지; 마감이면 비활성 「모집 마감」)). 4개부터는 종전 타임라인(`.cm-tl`)으로 자동 복귀 — ≥768px 은 2·3개일 때 2열.
  ② 모집 중 탭 아래 **「지난 모임」 가로 줄** `.cm-past`(`_cmPastStripHTML`: 최근 10개 정방형 사진·제목·날짜, [전체 보기]=지난 모임 탭). ③ 요약 줄 `cmSubLead`: 이번 주 모임이 없으면 「0개」 대신 「다음 모임 D-n」(없으면 「상시 모집 N개」, 그것도 없으면 방문 수만). ④ 맨 아래 **모임 열기 안내** `.cm-host-cta`([모임 만들기]; 떠 있는 `.cm-fab` 도 그대로). ⑤ **「마감 임박」 칩**(`.cm-chip.warn`, `_cmUrgent`: 신청 마감일(없으면 모임일)이 오늘~`CM_URGENT_DAYS`(3)일 안 — 타임라인 카드·큰 카드 공통). 신청 인원은 종전처럼 비공개.
  모집 중이 0개인데 지난 모임이 있으면 빈 안내는 짧게(`.cm-empty.slim`) + 지난 모임 줄. 테스트 `tests/ui-community-apps.js`(35 — 자료가 3개라 큰 카드, 4번째를 넣어 타임라인 검사), 캡처 scratchpad `cm-list-shot.js`(테스트 사본 + `OUT=`; 날짜는 화면 시계 기준으로 만들 것).
- **공연 목록: 공연이 적을 때(2026-12-31, 「커뮤니티 목록처럼 안 비어 보이게」)**: 다가오는 공연이 `SX_BIG_MAX`(2)개 이하면(검색 중·지난 공연 탭 제외) 포스터 격자 대신 **큰 카드** `.sx-bigs.n<수> > .show-card.sx-big`(`_showBigCardHTML`: 포스터 3:4 왼쪽 · 칩(D-day `_sxDdayAny` — 멀어도 표시 · 좌석 상태 · 무료) · 제목 · `_showDateLong` · 팀·장소 · 소개 세 줄 `_sxExcerpt` · 바닥에 가격 + [자세히][예매하기]=`showsListBook(id)` → `_showsState.autoBook` 을 `renderShowDetail` 끝이 소비해 예매 시트까지; 예매 불가면 비활성 라벨). 3개부터는 종전 격자.
  다가오는 탭 아래(검색 중 아님)에 **지난 공연 가로 줄** `.cm-past.sx-past`(`_showsPastStripHTML`, 최근 10개 포스터, [전체 보기]=지난 공연 탭) + **호스트 안내** `.cm-host-cta.sx-host-cta`([공연 등록하기]=호스트 센터). 요약 줄: 큰 카드일 땐 「다음 공연 D-n · 예매 가능 N개」, 예정 0개·지난 공연 있음이면 「지난 공연 N개 다시 보기」 + 짧은 빈 안내(`.cm-empty.slim`). 예매 마감일 칸이 없어 「마감 임박」 칩은 없다(잔여 10석 이하 칩이 그 역할). 테스트 `tests/ui-shows.js`(57, 캡처 `SHOT_DIR=`).
- **호스트 센터: 지난 공연 표시(2026-12-31, 「날짜 지난 건 자동 예매 마감 안 돼?」)**: 예매는 공연 시작이 지나면 서버(`event-api` book → 409 `started`)·공개 화면(`_seatInfo` 「공연 종료」)이 이미 막는다. 호스트 카드(`evCard`)만 `events.status` 그대로 「공개중」으로 보였던 것 — 시작이 지난 공연은 칩 「공연 종료」(숨김 공연은 「숨김」 그대로), [마감]/[오픈] 버튼 없음. DB 의 status 는 바꾸지 않는다(자동 변경 작업 없음).
- **공연 소개 기본 틀(2026-12-31)**: 공연 등록·수정 폼의 「공연 소개」 머리 [기본 틀 넣기]=`evDescTemplate()`(`#evDescTplBtn`) → `evDescTemplateHTML({startsAt, venue, addr, price})` 를 편집기 `#evDescRte` 에 넣는다(이미 글이 있으면 confirm 뒤 아래에 덧붙임). 구성은 지난 공연 소개의 공통 순서 — 한 줄 문구(h2)·소개 → 공연 안내(일시·장소·티켓·입장 — 폼에 적은 값 자동 채움) → 공연팀(이름·인스타·멤버·한 줄 소개 ×2) → SET LIST(팀 [시간] + 곡 ×2) → 관람 안내. 나머지는 바꿔 쓰는 예시 문구. 테스트 `tests/ui-host.js`(60). 같은 날 후속: 멤버 줄에 키보드 추가, **관람 안내는 미리 써 둔 문장**(예매·입장(입금 확정/무료는 바로 확정 — 가격으로 구분 · 내 티켓 조회 · QR 입장 · 양도 · 현장 예매) / 공연장 이용(스탠딩·음료 포함·조기 소진·화장실·외부 음식·촬영) / 오시는 길·주차(공영주차장) / 문의) — 지난 공연 소개의 안내 문구 + 이 사이트의 실제 예매 방식 기준. **예매·양도·입장 방식을 바꾸면 이 문장도 같이.** **가독성(같은 날)**: 글자 단계 = 한 줄 문구 h1(1.55rem) → 묶음 h2(1.3rem, 앞에 `<hr>`) → 소제목 h3(1.08rem: 팀 이름·「팀 · 시간」·예매·입장 등) → 본문, 셋리스트는 번호 목록 `<ol>`, 팀 정보는 목록. 표시 쪽 `.cm-desc`(공연·모임 소개 공통)에 구분선 여백(22/18px)·`hr` 바로 뒤 제목 위 여백 0·h3 위 18px·목록 줄 간격 5px·회색 목록 점 추가 — 이 규칙은 `.cm-desc` 기본 규칙보다 **뒤에** 둘 것(같은 특이도라 앞에 두면 덮인다).
- **공연 예매: 티켓 종류 · 초대/할인 코드 · 예매 마감 시각 · 캘린더 · 홍보 QR(2026-12-31, 마이그레이션 `20261231_event_tiers_promo.sql` — 배포 뒤 실행, 실행 전엔 새 기능만 「준비 중」)**
  **DB**: `events.sales_close_at`(null=공연 시작 전까지) · `events.ticket_types jsonb` `[{id,name,price,limit(null=정원 안에서 무제한),until(null=마감까지)}]`(공개 읽기; 종류가 있으면 `events.price` = 최저가) · `event_tickets.type_id/type_name/unit_price/promo_code`(예매 당시 값) · 표 `event_promos(event_id, code ^[A-Z0-9]{4,16}$, kind percent|amount|free, value, max_uses(매수), expires_at, memo)`(정책 없음 = service role 만) · 뷰 `event_type_seats(event_id,type_id,taken)`(공개) · 함수 **`book_event_ticket_v2(…, p_type_id, p_promo)`**(종전 함수는 그대로 — 공연 행 잠금 안에서 마감 시각·종류(need_type/bad_type/type_closed/type_sold_out)·코드(bad_promo/promo_expired/promo_used_up)·정원 검사, `unit_price` 기록, 0원이면 바로 confirmed).
  **서버 `event-api`**: `book` 은 `type_id`·`promo` 를 받아 v2 를 부르고, v2 가 없는 DB 면(404/PGRST202) 종류·코드 없는 예매만 종전 함수로(있으면 409 `not_ready` — 정가로 조용히 예매하지 않는다). `validateEventFields` 가 `sales_close_at`·`ticket_types`(최대 `TICKET_TYPE_MAX` 6, id 없으면 발급, 이름 중복 거부) 처리, `writeEvent` 가 새 칸 없는 DB 에 빈 값이면 빼고 저장·값이 있으면 `not_ready`. 공개 `promo_check {event_id, code}`(금액 미리보기용 — 실제 검사는 예매 때 DB), 호스트 `list_promos/create_promo/delete_promo`(호스트 액션 허용 목록에 추가 필요했음 — **새 호스트 액션은 그 목록에도**). `my_events` 통계에 `sales`(확정 매수 × 예매 당시 1매 가격). 양도: 합치기는 `unit_price` 가중 평균, 분리는 원 예매의 종류·가격을 물려줌.
  **화면(`js/app-8-shows.js`)**: 도우미 `_evTypes`·`_evPriceStr`(지금 살 수 있는 종류 기준, 값이 다르면 「₩10,000~」)·`_typeState`·`_ticketUnit(t, ev)`(= unit_price ?? 공연 가격 — **금액 계산은 이것으로**). 상세에 종류 표 `#showTypeList.sx-types`, 예매 시트에 종류 라디오 `input[name=showType]`·코드 `<details #showPromoBox>`(`applyShowPromo` → `_showsState.promo`)·합계 `#showTotal`(`showBookRecalc`). `_seatInfo` 가 마감 시각 지남·종류 전부 종료/매진을 반영, 목록 칩 「마감 임박」(`SX_CLOSE_SOON_DAYS` 3). 호스트 폼: `#evSalesClose`·종류 편집 `#evTypeList`(`addEvTypeRow`/`_evTypeRows`), 예매자 관리에 코드 상자 `#hostPromoBox`(`_hostPromoBoxHTML`, 목록은 `_hostState.promos`)·예매 줄에 종류/코드/금액·명단 파일에 3칸 추가.
  **캘린더에 추가**: 상세 「일정」 줄·티켓 화면 `showCalSheet(id)` — 구글 캘린더 링크 + `.ics`(`showCalIcsText`, 끝 시각은 시작 +2시간). **홍보용 QR**: 호스트 카드 [홍보 QR]=`hostShowQr(id)`(공연 페이지 `/show/<id>` QR · 이미지 저장 · 주소 복사 — 입장용 티켓 QR 과 별개).
  **코드 맞혀 보기 방지**: `promoTryLimited` — IP 당 10분 `PROMO_TRY_MAX`(15)회(`auth_attempts` scope `promo-try`, 코드 확인 + 코드를 쓴 예매 시도 합산, 넘으면 429 `too_many`; 표가 없으면 통과). **종류별 수량과 양도**: 다른 종류의 예매에 합쳐진 좌석은 `event_ticket_seats.type_id`(처음 팔린 종류, 보통 null)를 남기고 뷰 `event_type_seats`·예매 함수가 그 좌석을 처음 종류로 센다. 로컬 PG16 검증(13가지 시나리오·anon 은 코드 표/함수 접근 불가). 테스트 `tests/event-api-unit.mjs`(139)·`tests/ui-shows.js`(65)·`tests/ui-host.js`(64).
- **공연 상세 다듬기(2026-12-31, 폰 폭 점검 7건)**: ① 예매 바 `#showSticky.cm-sticky.sx-sticky` 는 화면 바닥(`bottom:0`)에 두고 `sxStickyFit()` 이 배경음악 바가 **보일 때만** 그 위로 올린다(종전 고정 56px 틈으로 본문이 비침) + 바 윗줄에 「D-7 · 잔여 3석」. ② 주최 팀 카드(`.sx-host`, 소개·SNS 가 있을 때)가 있으면 정보 줄의 「주최」는 뺀다(공동 팀은 카드 `.sx-host-co`). ③ 「장소」 줄이 있으면 제목 아래 `.cm-place` 생략, 「오시는 길」(`#showMapSec`)은 주소를 다시 적지 않고 `.sx-map-acts` [카카오맵에서 보기][주소 복사](`sxCopyAddress`), 장소 줄 [지도]는 그 구역으로 이동(`sxJump`). ④ 소개의 h2 가 3개 이상이면 바로가기 알약 `#showDescToc.sx-toc`(`_sxDescToc`). ⑤ 포스터를 누르면 크게(`sxPosterOpen/Close`, `#sxPosterBox.sx-lb`, `_sxSheetReset` 이 닫음). **디자인 정돈(같은 날 후속)**: 윗줄 `.cm-top` 을 없애고 **흐린 포스터 무대 `.sx-stage`**(본문 좌우 여백만큼 음수 마진 — ≤600px 12px/그 위 24px 과 짝, `.bg` 흐린 포스터 + 작은 포스터 58%·최대 230px, 위에 유리 버튼 `.sx-glass` [‹ 공연 목록]·`#showShareBtn`; ≥768px 은 종전 2단·흰 버튼) · 눈썹은 칩만, 제목 아래 **큰 일시 줄 `.sx-when`**(`_showDateNice` 「1월 6일 (수) 오후 7:30」 + `#showCalBtn` — 「일정」 줄은 삭제) · 종류가 있으면 요약 띠는 2칸(`.cm-stats.two`, 가격 칸 없음)·종류 표는 테두리 상자 대신 구분선 줄(머리 `.sx-types-h` 「티켓」, 매진·종료는 알약 `.sx-off-chip`) · 구역 제목 1.16rem > 소개 속 제목(h1 1.22/h2 1.06/h3 0.98rem, `#shows-container` 범위만 — 모임 소개는 그대로) · 주최 카드는 이니셜 원 `.sx-host-av`·선 아이콘(이모지 없음). **참여 팀 카드(같은 날 후속, 마이그레이션 `20261231_event_co_hosts_profile.sql` — 뷰 `event_co_hosts_public` 에 bio·sns 추가, 실행 전엔 공동 팀이 이름·로고만)**: 주최 팀에 소개·SNS 가 있거나 공동 관리팀(`event_co_teams` — 호스트 센터에서 초대·수락한 팀; 소개 글에 적은 출연 팀은 해당 없음)이 있으면 `#showTeamsSec`(팀이 하나면 「주최 팀」, 둘 이상이면 「참여 팀 N」) — 흰 카드 `.sx-teams`(≥768px·여러 팀이면 `.multi` 2열) 안에 팀마다 줄 `.sx-team.sx-host`(`_sxTeamHTML`: 로고|이니셜 원 52px `.sx-team-av` · 이름 + 주최 팀만 `.sx-team-tag` 「주최」 · 소개 · SNS 알약 `_sxSnsLink` — 인스타그램은 「@계정」). 이때 정보 줄의 「주최」 는 뺀다. 테스트 `tests/ui-shows.js`(70).
- **공연 목록 큰 카드 소개 · 캘린더 버튼(2026-12-31 후속, 「설명글이 너무 대충」)**: 큰 카드 소개가 소개 글 전체(제목·「공연 안내」 목록·기본 틀 예시 문구)를 한 줄로 이어 붙여 보였다 → `_sxExcerptParts(ev)`: **소개 문단만**(첫 묶음 제목·구분선·목록 앞의 글, 공연 제목과 같은 줄·기본 틀 예시 문구 `_SX_TPL_RE` 제외) `{text}`, 문단이 없으면 「공연 안내」 목록의 「이름 : 값」 줄 중 일시·장소를 뺀 최대 3줄 `{facts}` → `_sxExcerptHTML`(`.sx-big-ex` 또는 표 모양 `.sx-big-facts`). **기본 틀(`evDescTemplateHTML`)의 예시 문구를 바꾸면 `_SX_TPL_RE` 도 같이.** **카드에는 참여팀을 먼저**(같은 날 요청): `_sxCardTeams(ev)` = 소개 글 「공연팀/팀 소개/라인업/출연」 묶음 아래의 작은 제목들(`_sxDescTeams` — 없으면 「SET LIST」 묶음의 「팀 · 시간」 제목에서 시간을 뗀 이름, 기본 틀의 「팀 이름」 제외) → 없으면 주최 팀 + 공동 관리팀(`_sxLoadCoTeams` 가 큰 카드일 때 `event_co_hosts_public` 을 한 번 받아 `_showsState.coTeams`) → `.sx-big-teams`(「참여팀」 + 이름 알약 6개 + 「외 N팀」). 팀을 못 찾을 때만 위 소개 문단/핵심 줄. 캘린더 시트는 버튼 하나 [캘린더에 등록](`#showCalIcs`, .ics) — 구글 캘린더 버튼은 삭제. 테스트 `tests/ui-shows.js`(73).
- **게더링 활동 구분 · 반기 조사(2026-12-30, 마이그레이션 `20261230_activity_survey.sql`)**: 구글폼으로 받던 「상반기 활동 여부 조사」와 운영진이 손으로 만들던 세션×구분 결과표를 사이트로. 표 `activity_terms(id '2027-1'=상반기/'-2'=하반기, title, closes_on, status open|closed|confirmed, teams{regular,beginner})` · `activity_members(term_id, profile_id, answer jsonb, answered_at, category regular|free|beginner, session, sub free|rest, placed_at)` — 정책 없음(service role 만), 백업 대상.
  **멤버가 적는 「희망」(answer)과 운영진이 정하는 「확정 배치」(category·session·sub)는 따로**(실제 조사에서 답과 최종 표가 다른 사람이 있었다; 조사 뒤 들어온 신규 멤버는 답 없이 배치만). 구분은 정기 / 자유·휴식(한 칸, 그 안의 자유↔휴식은 본인이 직접) / 비기너.
  서버 `/gatheo-api` `activityAction`(action 이 `act_` 로 시작): `act_state`(멤버: 조사·내 줄, **배치표는 확정 뒤에만**(답 제외) / 세션장 이상: 전원의 답·비활동 사유까지) · `act_answer`(조사가 열려 있고 마감일 전, `actCleanAnswer` 로 갈래에 맞는 값만) · `act_sub`(본인, category free 일 때만) · `act_place {items≤300}`(세션장 이상, 답은 안 건드림) · `act_term_save`(운영 총괄: 열기·설정·마감/다시 열기) · `act_confirm`(운영 총괄: 확정 = 멤버 전체 공개, 취소 가능). 표 없으면 `act_state` 는 `missing`.
  화면(`js/app-7-members.js` 끝): `state.activity`(`gtActLoad`) · 접속 때 `gtActPromptOnce`(조사 중·미응답이면 브라우저를 연 동안 한 번 `gtActSheet`) · 조사 시트는 갈래 질문(`data-if` active/beg/nobeg/change/kind/inactive, `gtActFormSync`) — 활동 여부 → 비기너 소속 → (졸업 의향 | 세션 변경·비기너 합류 → 희망 세션) → 참여 유형(정기/자유만) / 비활동이면 사유(선택)·복귀 의향 · 마이 목록 줄 `#gtActRow` → `gtMypageSub('act')`(`gtActMyHTML`: 내 응답·확정 구분·자유↔휴식 전환·확정 배치표) · 멤버 목록 칩 `gtActChip`(확정 뒤).
  운영진: 관리자 › 「📋 활동 조사」(`renderAdminActivitySection`, 세션장 이상) — 숫자 타일(대상=숨김 아닌 승인 멤버·응답·미응답·배치) · 배치표 `gtActBoardHTML({admin})`(세션 5 × 구분 3, 정기·비기너 칸에 「n/정원」 = 팀 수 × `ACT_PER_TEAM`(기타 2·나머지 1), 이름을 누르면 `gtActMoveSheet`) · [응답대로 채우기]=`gtActFill`(`actSuggest` — **세션 변경 희망자는 자동으로 안 채움**, 이미 배치한 사람도 안 건드림) · 「협의 필요」(응답했는데 미배치) · 미응답([이름 복사]) · 응답 전체. 운영 총괄에게만 조사 설정·[조사 마감]·[확정 · 멤버에게 공개].
  **가입 승인에 구분 선택**(같은 날 후속): 조사(반기)가 있으면 관리자 › 멤버 [승인]=`approveMember(id)` 가 바로 승인하지 않고 `gtApproveSheet`(구분 정기/자유/휴식/비기너 + 세션, 가입 때 고른 세션이 기본값) → `gtApproveGo` → `approveMember(id, {category, session, sub})`(승인 뒤 `act_place`) / [구분은 나중에] = `approveMember(id, null)`. 조사가 없으면 종전처럼 바로 승인.
  **확정하면 배치표의 세션이 메인 세션이 된다**(같은 날 후속): `act_confirm` 이 **정기·비기너로 배치된 멤버만**(자유·휴식은 그대로) `profiles.instruments` 첫 번째를 배치 세션으로 옮긴다(`actMainSession` — 원래 메인은 뒤로 밀려 부세션, 이미 같으면 안 건드림, 한 번에 `ACT_SESSION_SYNC_MAX` 30명·넘으면 `sessions_left`). 확정 확인창이 바뀌는 사람(「이름: 기타 → 베이스」)을 미리 보여 준다. 확정 취소로는 되돌아가지 않는다. 조사 답·실명을 저장소에 넣지 말 것(시작 자료는 운영자가 SQL Editor 에 직접 넣었다). 테스트 `tests/gatheo-api-unit.mjs`(265, 4k절)·`tests/ui-gatheo-activity.js`(26, 캡처 `SHOT_DIR=`).
- **게더링 운영 도구 3종 — 행사 신청 · 팀 배정 도우미 · 당일 시간표(2026-12-30, 마이그레이션 `20261230_member_ops.sql`)**: 공지방에서 손으로 하던 MT·파티 수요 조사, 정기합주 팀 짜기(보컬 카드 → 지망), 공연 당일 타임테이블을 사이트로. 표 6개(`member_events`·`member_event_apps` / `team_drafts`·`team_draft_members` / `run_sheets`·`run_sheet_lates`) 전부 정책 없음(service role 만), 백업 대상.
  서버 `/gatheo-api` `opsAction`(action 이 `mev_`·`tdr_`·`rs_` 로 시작; 읽기 = 승인된 멤버, 만들기·배정·입금 확인 = 세션장 이상 `mgr`, 표 없으면 목록 액션이 `missing`):
  **행사** `mev_list`(행사·신청 수·내 신청; 세션장 이상에게만 전원 명단 `apps`) · `mev_save`/`mev_delete` · `mev_apply`(`mevCleanAnswers` — 질문에 있는 답만, 필수·정원·마감 검사, 본인 줄 upsert)/`mev_cancel`(마감 전만) · `mev_paid {profile_id, paid}`. 질문 `form_fields [{label, type text|select|check, required, options}]`(`mevCleanFields`, 12개까지).
  **팀 배정** `tdr_save {title, deadline, hide_vocal, roster[{profile_id, session}]}`(보컬 = 팀 하나, 번호는 무작위) → 단계 `leads`(보컬이 `tdr_lead {genre, artists}`) → `picks`(세션 멤버 `tdr_pick {picks≤3}`) → `assign`(`tdr_assign {items[{profile_id, team_no|null}]}`, 팀별로 묶어 PATCH) → `tdr_finish`(보컬마다 `teams` 행 등록 — 이름 「팀 <보컬 이름>」·보컬 = 팀장·시작일 오늘 → `done`) · `tdr_status` · `tdr_delete`. **`hide_vocal`(기본 켬)이면 `tdr_state` 가 일반 멤버에게 보컬의 profile_id 를 주지 않는다(번호·장르·아티스트만), 남의 지망·배정 중 결과도 안 준다 — `done` 이 되면 이름·팀 공개.** 한 번에 한 건(가장 최근 것)만 다룬다.
  **시간표** `rs_list`(멤버: 공개된 것·어제 이후 / 세션장 이상: 전부 + 지각 알림) · `rs_save`(`rsCleanRows` — 줄 `{id, t, e, kind gather|rehearsal|show|booth|etc, label, team_id, note}` 시각순, **공개된 뒤 달라진 줄에 `ch`(바뀐 시각)** , 응답 `changed`·`first_publish`) · `rs_delete` · `rs_late {id, eta, note}`(본인 줄 upsert + `/notify-admins` 「⏰ 지각 알림」 운영 총괄)/`rs_late_clear`. `member_push` 종류 `event`·`draft`·`sheet`(세션장 이상, 화면이 확인창으로 물은 뒤 보냄).
  화면(`js/app-7-members.js` 끝): `state.ops {ev, dr, rs}`(`gtOpsLoad` ← loginUI, 로그아웃 때 비움) · 홈 카드 `gtOpsHomeHTML`(`#gtOpsHome .ops-home`: 신청 받는 행사 · 내가 할 일이 있는 팀 배정 · 7일 안의 시간표) · 마이 줄 `gtOpsRowsHTML`(`#gtEvRow/#gtDraftRow/#gtSheetRow`) → `gtMypageSub('ev'|'draft'|'sheet')` = `gtEvListHTML`(신청 시트 `gtEvSheet`, 참가비 있으면 「입금 확인 전/확인됨」) / `gtDraftHTML`(단계·역할별: 카드 작성 폼 `#drGenre/#drArtists`, 지망 셀렉트 `#drPick0~2`, 결과 `.ops-team.mine`) / `gtRunSheetHTML`(`.ops-rs-row` 종류별 왼쪽 색 띠, 내 팀 줄 `.mine` 「내 순서」, 72시간 안에 바뀐 줄 「변경」, [⏰ 늦어요]=`gtLateSheet`).
  운영진: 관리자 › 「🎉 행사·팀 배정」(`renderAdminOpsmSection`, `state.opsAdminTab` ev|draft|sheet, 편집 상태 `state.opsEdit`) — 행사 폼(질문 편집 `state.opsEvFields`)·신청자 명단(입금 확인 토글·합계·명단 파일·미신청 이름 복사) / 새 배정(대상 = 확정된 활동 배치표의 정기 멤버, 없으면 승인 멤버 전체의 메인 세션 — 이름을 눌러 빼기 `state.opsRoster`)·단계별 진행·배정판(이름 → `opsDraftMove`, [지망대로 자동 배정]=`opsDraftAuto`: 1→2→3지망 순, 팀당 기타 2·나머지 1(`DR_PER_TEAM`), 자리 없으면 미배정으로 남김, 1지망이 아닌 팀은 노란 테두리, 「빈 자리」 표시) / 시간표 편집(`state.opsRsRows`, [임시 저장]·[저장 · 멤버에게 공개]).
  **같은 날 후속(요청 3건)**: ① 보컬 카드는 `tdr_save` 가 그 보컬의 `profiles.music_taste`(마이 › 음악 취향)로 **미리 채운다**(`tasteCard` — 장르 30자·아티스트 80자, 보컬이 확인·수정) ② **정기팀 팀장은 보컬이 아니라 그 팀의 세션장**(`profiles.role === '세션장'`; `tdr_finish` 가 팀원 중 세션장에게 `leader:true`, 없으면 팀장 없이 등록 — 화면 `opsIsChief`, 배정판·결과의 👑 와 「세션장 없음」 표시) ③ 시간표 편집 [팀 목록에서 가져오기]=`opsRsFromTeams`(진행 중 팀을 공연 줄로: 팀 칸 + 연습곡을 메모에, 이미 있는 팀은 건너뜀·시각은 직접), 멤버 화면의 팀 줄에는 팀원 이름(`.tm`). 테스트 단위 308·화면 42.
  입력칸은 `.ops-form … .ops-in`(전역 `input[type=text]` 52px 규칙보다 특이도 높임 — `#main-content`·`#gtSheet` 범위). 실명·신청 답을 저장소에 넣지 말 것. 테스트 `tests/gatheo-api-unit.mjs`(307, 4l절)·`tests/ui-gatheo-ops.js`(40, 캡처 `SHOT_DIR=`).
- 공용 시간표 달력: 대관 달력 렌더러(renderPerfCal/renderPerfMonth/renderPerfWeek/perfWeekSlotClick 등)는
  `_calCtx`{state, ids, minSlots, onChange} 컨텍스트로 구동 — 대관 페이지(`_perfCalCtx`, 최소 3슬롯)와
  커뮤니티 모임 등록 폼(`initCommunityCal`, 최소 1슬롯, 선택 시 cc_date/cc_start_time/cc_end_time 자동 입력)이 공유.
  달력 함수 안에서는 `_perfState` 대신 `_cs()`를 쓸 것.
- 테스트: `tests/` (event-api·send-sms·send-email·send-reminders·notify-admins·music-search·community-admin 단위, shows/host/band UI —
  Playwright는 scratchpad node_modules 필요, `ui-band.js`·`ui-band-slots.js`는 가짜 supabase 쿼리빌더로 밴드 관리자·타임 신청 화면 검증)
- 개발 브랜치: `claude/remove-main-page-button-oi3bml` (2026-11 현재; 작업 후 master 에 ff 머지)

## ⚠️ Git 작업 전 필수 체크리스트 (중요)

> **2026-06-04 실수 기록:** 세션을 이어받자마자 `git merge master`를 했는데,
> 신뢰한 `origin/claude/...` 참조가 **오래된 로컬 캐시**였다. 실제 원격은
> 다른 계보로 한참 앞서 있었고(`ffe2b44`), 그 위에 틀린 베이스로 커밋을 쌓았다.
> push 권한이 막혀 있어 divergence가 마지막에야 non-fast-forward 거부로 드러났다.

이 실수를 반복하지 않으려면 **작업(merge/rebase/commit) 시작 전에 항상:**

1. **원격을 먼저 fetch한다** — stale한 `origin/` 추적 참조를 절대 믿지 말 것
   ```bash
   git fetch origin claude/complete-index-modification-siszr
   git log --oneline origin/claude/complete-index-modification-siszr -5
   ```
2. **현재 로컬 베이스가 진짜 원격 최신인지 확인한 뒤** merge/rebase 진행
3. **이어받은 세션(continued session)에서는 특히** 로컬 상태를 신뢰하지 말고 fetch로 검증
4. **push가 막혀 있으면** 단순 권한 문제로 단정하지 말고 **divergence 가능성도 의심**
5. 작업이 원격 최신 위에 깔끔히 fast-forward되는지 push 전에 확인:
   ```bash
   git rev-list origin/<branch>..HEAD --count   # 올릴 커밋 수
   git merge-base --is-ancestor origin/<branch> HEAD && echo OK   # ff 가능 여부
   ```

## 배포 규칙
- 작업 완료 후 **항상 master에도 머지·push**한다 (feature 브랜치만 push하고 끝내지 말 것)
- fast-forward 가능하면 `git merge --ff-only origin/<feature>` → push
- push는 PAT를 github.com URL에 직접 넣어 프록시 우회:
  ```bash
  git push "https://<PAT>@github.com/wearegatheo-netizen/gatherallaround.git" master
  ```

## 커밋 서명
- 커밋 전 항상: `git config user.email noreply@anthropic.com && git config user.name Claude`
- 서명 검증 로컬 확인이 필요하면:
  `git config gpg.ssh.allowedSignersFile <file>` 에 `noreply@anthropic.com <pubkey>` 등록

## 코드 컨벤션 / 패턴
- **인라인 오류 메시지**: 로그인/가입/공연대관 폼은 `alert()` 대신 폼 내부 result div 사용.
  패턴: `<div id="xxxResult" style="font-size:0.88rem;text-align:center;min-height:22px;padding:2px 0"></div>`
  핸들러에서 `const showErr = (msg) => { res.textContent = msg; res.style.color = '#e74c3c'; }`,
  진입 시 `res.textContent = ''`로 초기화, 폼 전환 함수에서도 stale 메시지 비우기.
- 성공 알림은 `showToast(msg)` 사용. DB 오류는 사용자 문구("저장하지 못했습니다…")로 바꾸고 원문은 `console.error`.
- **버튼은 공용 클래스만**: `gaa-btn` + 변형(`-primary` 파란 채움 / `-secondary` 회색 테두리 / `-danger` 빨간 테두리 /
  `-ghost`·`-ghost-danger` 텍스트) + 크기(`-sm` 8px 15px·9px / `-xs` 5px 10px·8px, 목록 밀도용) + `-block`(전체 폭).
  인라인 `style`로 색·반경·패딩을 새로 쓰지 말 것(레이아웃 속성 flex/margin 만 허용). 소형 액션 줄은 `_gaaBtn(label, onclick, color)`.
  예외(의도적 차별): 카카오 브랜드(#FEE500), `.inst-btn` 칩 선택, 원형 아이콘, 세그먼트 필, 게임/테스트 존.
- **상태 칩은 `.status-badge`** (+`sm`) 와 `status-pending/approved/rejected/info/neutral` 조합 — 다크모드 색이 함께 정의돼 있다.
- 합주팀 화면 폼 입력은 `.band-input`, 빈/로딩 상태는 `_bandEmptyHTML()`, 제출 버튼은 `_bandBusy(btn, on)`으로 이중 제출 차단.
  레이어는 [페이지 배경]→[`.band-section-card`] 한 겹만(팀 항목은 `.band-team-card` 구분선 리스트, 인라인 폼은 점선 구분, 중첩 카드 금지).
  크기: 입력 44px(`--b-input-h`) · 폼 제출 `gaa-btn`(md 44px) · 카드 액션 `gaa-btn-sm`(38px) · 목록 소형 `gaa-btn-xs`(32px).
  입력+버튼 한 줄은 `.band-form-row`(≤480px에서 버튼이 아래로), 폼 하단 버튼은 `.band-submit-row`.
  전역 `input[type="text"]{height:52px}`·`[style]{height:auto}` 규칙 때문에 밴드 입력 선택자는 `#band-main-content input.band-input`로 특이도를 올려 둠.
  밴드 페이지는 `fullwidth-view`(본문 좌우 패딩 0) — 새 화면도 `#band-main-content { margin:-12px -6px }` 같은 음수 마진 해킹 금지.
  "댓글" 섹션의 정식 명칭은 "요청사항"(팀→게더링 요청 창구, 테이블·함수명은 band_comments 유지).
  팀 관리 탭은 `.band-team-group`(+`.band-group-title`)으로 「계약 팀 N팀」→「관리 팀(게더링 운영 계정)」 순 분리, 관리 팀은 계약·회차·문자 대상에서 제외.
  요금 명칭은 화면·문자 모두 「이용료」(사용료 ✗). 미납 관리자 푸시는 문자 발송 시 서버(`/send-reminders`)만 보내며, 페이지 접근 시 클라이언트 푸시는 없음(2026-09-16 제거).
  여러 소제목(계약 정보·회차·입금)을 가진 팀 항목은 `.band-team-card.block` — 이름 줄(`.band-card-top`)이 섹션 카드 폭 전체의 배경 띠(헤더,
  `margin:0 calc(-1*var(--b-card-pad))`, 관리 팀은 `.admin` 파란 톤)가 되어 팀 경계를 소제목 구분선과 구별한다(팀 관리·현황표 카드 공통). 가입 신청 목록은 단순 구분선 리스트. 시드 표식 메모 "시트 이관"은 DB엔 두고 화면에서만 `_bandDisplayNote()`로 숨김.
  `.band-form-grid`는 `minmax(0,1fr)` 열 + `label{min-width:0}` — date/number 입력은 `appearance:none`으로 모바일 고유 폭 넘침 방지.
- 민감정보(도어락 번호 등)는 관리자 UI에서만 노출, 공개 화면 금지.
- **서식 편집기(`docEditorHTML`, 2026-10-21)**: 블록은 제목(h1 1.55rem)·큰제목(h2 1.3rem)·소제목(h3 1.08rem) + 「글자 크기」 셀렉트(`.rte-size` → `rteFontSize`: execCommand fontSize 7 의 `<font>` 를 `<span style="font-size:…em">` 로 치환).
  저장(`rteValue`) 전 `_rteScrubStyles` 가 인라인 style 에서 **font-size·text-align 만 남기고 color/background 제거**(붙여넣기 색이 다크 모드에서 고정색으로 남던 문제), `<font>`·color 속성도 제거.
  표시 쪽(`.docs-card-content/.cm-desc [style]`)도 `color:inherit !important` 로 옛 글의 인라인 색을 무시하고 제목은 `--wds-black` 으로 고정.
- **공유는 링크만(2026-10-20)**: `navigator.share` 에 `title`/`text` 를 주면 카카오톡 등이 그 글을 메시지 본문에 같이 써 넣으므로 모든 공유(공연·모임·밴드 뉴스·티켓 양도·포스터 꾸미기 「다른 앱으로 공유」·파일 공유)는 `{ url }`(파일은 `{ files }`)만 넘긴다.
  미리보기 카드는 경로형 URL 의 OG 가 담당. 포스터 꾸미기 카카오 버튼(`sendDefault` 피드 카드)의 title/description 은 카드 내용이라 그대로.

## 포스터 꾸미기 (`/wappen/`, 2026-10-06 — 서비스명은 2026-10-12 「와펜 꾸미기」→「포스터 꾸미기」로 변경, URL 경로·코드 식별자(wappen)는 그대로)
- **별도 페이지** `wappen/`(index.html·style.css·app.js·editor.js·render.js·presets.js, ESM) — index.html 과 독립. 같은 카카오 앱·Supabase.
  디자인 토큰·`.gaa-btn`·`.status-badge`·토스트는 `wappen/style.css` 에 복사본(index.html 과 동기화 대상). 다크모드 키 `gaa_theme` 공유.
- **계정**: 전용 `wappen_users`(카카오 로그인 즉시 이용, 승인 없음). 관리자 = 카카오 ID `4883868250` 백스톱 + `is_admin`.
  **세션**: `login {kakao_token}` 1회 kapi 검증 → 서버 발급 토큰 30일(DB 엔 sha256 해시, `wappen_sessions`) → `localStorage.wappen_session`.
  인앱 브라우저 리다이렉트 복귀는 `sessionStorage.wappen_return` 마커로 자동 로그인.
  **이름(닉네임)은 카카오 프로필 그대로(2026-10-20)**: `login` 이 기존 일반 사용자의 nickname 을 카카오 이름과 다르면 동기화(+`syncAuthorName` 으로 프로젝트·작품 `author_name` 복제 갱신),
  `me_update` 는 관리자(is_admin·백스톱 ID)만 허용(403) — 관리자만 직접 바꾼 이름을 유지. 내 페이지의 닉네임 변경 버튼도 관리자에게만, 일반 사용자는 「이름은 카카오 프로필을 따라요」 안내.
- **쓰기는 전부 `functions/wappen-api.js`**(service role, `{action, session}`; 우리 출처 아니면 403). 읽기는 anon(RLS `status='active'`) + RPC `wappen_ranking`.
  `wappen_users/sessions/reactions/item_requests/reports` 는 anon 정책 없음. 작성자 표시명은 `author_name/author_avatar` 복제(뷰 join 없음, 닉네임 변경 시 서버가 함께 PATCH).
  집계는 트리거(`reaction_count/reaction_counts`, `works_count`) — 클라 read-then-write 금지.
- **업로드**: 바이트 프록시 없음. `upload_sign {kind, ext}` → 서명 URL(경로 `base|thumbs|previews|requests/<uid>/`, `items/` 는 관리자만) → 브라우저 PUT(`Content-Type` 필수).
  저장 액션은 URL 접두를 재검증(event-api `posterOk` 방식). 버킷 `wappen` 공개·8MB·PNG/JPEG/WebP.
- **사이즈 프리셋**은 `wappen/presets.js` 한 곳 — 브라우저와 Pages Function 이 같은 파일을 import. 인쇄(A1~A5·B4/B5 JIS, mm→300dpi px, 세로/가로)·SNS(px 고정).
  **레이아웃** `{v:1, items:[{id,x,y,w,r,fx}]}` 비율 좌표(배열 순서 = z, ≤200개) — `render.js drawScene` 하나로 에디터·미리보기(1080px JPEG)·다운로드를 그린다.
  다운로드는 300→200→150→100dpi 폴백(`probeCanvas` 로 기기 한계 감지).
  **에디터 레이어 패널(2026-10-08)**: 서랍 머리의 `.seg` 탭 [와펜 N]/[레이어 N] — 붙인 순서 목록(위가 앞, `#n` = 붙인 순서, 위치·폭·각도 요약),
  행 클릭 = 캔버스 선택, 체크박스 다중 선택([전체 선택]/[선택 해제] 버튼). 순서 이동·반전·회전·삭제 버튼은 패널에 두지 않고(중복, 2026-10-08 요청)
  **캔버스 아래 도구 막대(반전·회전 | 맨 아래·한 칸 아래·한 칸 위·맨 위 | 복제·삭제)가 `targets()`(체크 선택 있으면 그 전체, 없으면 캔버스 선택)에 적용**:
  `editor.reorder(indices, 'front'|'forward'|'backward'|'back')`(상대 순서 유지, 새 인덱스 반환)·`applyTo(indices, fn)`(반전·회전)·`removeMany`. 체크 선택이 있으면 캔버스 선택이 없어도 막대를 보인다(모바일은 버튼 34px 로 9개 한 줄).
  [전체 선택]/[선택 해제]·선택 수는 서랍 머리(레이어 탭일 때 검색창 자리). 패널은 한 줄 `.ed-nudge`(X/Y 중심 px 입력 `setPos` + ↑↓←→, 단계는 화면 10px 고정 = `stepNow()`,
  누르고 있으면 60ms 반복 — `beginBatch()/endBatch()` 로 실행 취소는 한 번에) + 목록뿐(설명글·단계 칩 없음, 2026-10-08 요청).
  패널 갱신은 `onChange/onSelect` → `renderLayers()`(레이어 탭일 때만 그림).
- **공유 링크는 경로형** `https://gatherallaround.com/wp/<프로젝트>`·`/ww/<작품>`(`shareUrl()`) — Pages Function `functions/wp/[id].js`·`ww/[id].js`
  (본체 `wappen/share-page.js`)가 **사람(브라우저 UA)에겐 와펜 셸을 그 URL 에서 바로 200 으로** 낸다(`appShellHTML`: `env.ASSETS.fetch('/wappen/')` + `<base href="/wappen/">` 주입
  + `injectOg`; `app.js boot()` 가 경로 `/wp|ww/<id>` 를 `/wappen/#/project|work/<id>` 로 `replaceState`). 리다이렉트·해시·쿼리가 전혀 없어 인앱 브라우저가 깎을 것이 없다.
  **크롤러**(`isCrawler`: kakaotalk-scrap·facebookexternalhit·curl 등, UA 없음 포함)에게만 OG 태그 HTML(즉시 이동 스크립트·meta refresh 포함). 자산 바인딩이 없거나 포털 HTML 이 오면 302 폴백.
  경위: `/wappen/?p=` → 루트 `?wp=`+인라인 리다이렉트 → `/wp/<id>` 302+해시 순으로 고쳤지만 계속 연결 안 됨(2026-10-06~07; 운영 응답은 매번 정상 — `share-diag` 실측).
  302 의 `#fragment` 를 인앱 브라우저가 버릴 가능성까지 없앤 형태가 현재 것. 예전 쿼리형(`/?wp=`·`/?ww=`, `/wappen/?p=`·`?w=`)은 `functions/_middleware.js` 가
  사람은 302 → `/wp|ww/<id>`, 크롤러는 OG 주입(`?news=` 우선)으로 계속 받고, 루트 `index.html` `<head>` 맨 앞 인라인 스크립트는 정적 폴백용으로 남겨 둔다. `og:url` 은 항상 경로형.
  운영 응답 확인은 `share-diag` 워크플로(Actions, 수동: curl·카톡 인앱·스크랩 UA 별 상태/Location/og:url).
  **원인 확정(2026-10-08 실측)**: 카톡 카드를 누르면 `gatherallaround.pages.dev` 루트(포털)가 열렸다 = 카카오가 공유 링크 도메인이 [플랫폼 → Web 사이트 도메인]
  등록값과 정확히(https·www 포함) 일치하지 않으면 **등록된 첫 번째 도메인 루트로 바꿔 연다**. 코드로는 못 막는다 — 카카오 디벨로퍼스에서
  `https://gatherallaround.com` 을 사이트 도메인에(가능하면 첫 번째로) 등록하면 끝 — **2026-10-08 등록 후 해결 확인**. 서버 쪽(/wp·/ww 셸·302·OG)은 `share-diag` 로 매번 정상이었다.
- **프로젝트 ↔ 공연 연결(2026-10-20)** — 마이그레이션 `20261020_wappen_project_event.sql`(`wappen_projects.event_id` → `events` FK, on delete set null). 쓰기는 `project_create/project_update` 의 `event_id`
  (공개 공연만 — 서비스 롤은 RLS 를 우회하므로 `eventOk()` 가 `status=neq.hidden` 으로 직접 거름, 아니면 400 `bad_event`; `null`/`''` 은 해제). 읽기는 anon 임베드 `wappen_projects(…, events(id,title,host_name,venue,starts_at,sales_open_at,price,status))`
  — **마이그레이션 전엔 관계가 없어 임베드 조회가 실패**하므로 `qEmbed(withEmbed, plain)` 이 임베드 없는 조회로 폴백(홈·프로젝트·작품·공유 OG 모두). 잔여석은 `event_seats` 뷰(anon), 상태 칩은 본 사이트 `_seatInfo` 와 같은 규칙(`showState`).
  화면: 홈·작품 카드에 `.card-ev`(공연명), 프로젝트 페이지 `#evCard`(`eventCardHTML`: 이 포스터의 공연·제목·일시·장소·가격·상태 칩 + [예매하러 가기] = `showUrl(id)` 경로형 `/show/<id>`),
  작품 페이지 `#evStrip`(`eventStripHTML`, 띠 전체가 링크), 새 프로젝트 폼 `#pEvent`(예매 중 공연 `fetchUpcomingEvents`: published·시작 전, 60개), ⋯ 시트 「공연 연결/변경」 → `eventPickModal`(검색·현재 체크·[연결 해제]; undefined=취소/null=해제/id).
  공유 OG(`share-page.js showPrefix`)는 「공연명 (일시) 공연 포스터 · 」 접두. 본 사이트 공연 상세엔 연결된 프로젝트 카드 `#showPosterProjects`(`_renderShowPosterProjects`, anon `wappen_projects.event_id` 조회, 없으면 숨김) → `/wappen/#/project/<id>`.
  아이콘 `icon('ticket')` 추가. 테스트 `tests/wappen-api-unit.mjs`(event_id 6개)·`tests/ui-wappen.js`(카드·폼·프로젝트 카드·고르기·작품 띠)·`tests/ui-shows.js`(상세 카드). `app.js?v=19`.
- **이름 중복 방지(2026-10-07)**: 프로젝트 제목은 전체에서, 작품 제목은 같은 프로젝트 안에서 유일 — 키는 `titleKey()`(앞뒤·연속 공백, 대소문자 무시).
  서버가 저장 전 `titleTaken()`(ilike 후보 → 정확 비교)로 검사해 **409 `dup_title`**, 비워 보낸 작품 기본 제목(프로젝트명)은 `uniqueTitle()` 이 "이름 (2)" 번호를 붙인다.
  클라는 프로젝트 생성 전 anon 사전 확인(`projectTitleTaken`, 공개 행만 보임), 작품 저장 프롬프트 기본값은 `suggestWorkTitle()` 로 비어 있는 번호 제안.
  선택 마이그레이션 `20261007_wappen_unique_titles.sql`(기존 중복 정리 후 `wappen_title_key()` 유일 인덱스) 적용 시 동시 요청까지 차단 — PostgREST 409 를 서버가 `dup_title` 로 변환.
- **관리자 와펜 일괄 관리**: 와펜 탭에 검색(이름·분류·태그)·분류 칩·행 체크박스(분류 전체 선택) → 하단 `.bulk-bar` [선택 삭제], 분류 머리줄 [분류 전체 삭제].
  서버 `admin_items_delete {item_ids≤500 | category}` — 작품 레이아웃이 참조하는 와펜은 숨김, 나머지 삭제(단건과 같은 규칙). 사용 여부는 `usedItemIds()` 가
  `or=(layout.cs.{"items":[{"id":…}]},…)` 로 30개씩 한 요청(단일 항목 JSON 엔 쉼표가 없어 or 파서에 안전) — 와펜 수만큼 count 를 돌리지 말 것(Workers 서브리퀘스트 한도).
- 반응 5종(love/cool/lol/wow/fire, 작품당 1인 1개) · 리믹스(`remix_of`) · 신고/숨김/차단 · 와펜 요청(관리자 승인 시 등록 와펜 연결). 댓글 없음.
  **작품 이름 바꾸기(2026-10-20)**: 작품 페이지 ⋯ 시트 「이름 바꾸기」(작성자·관리자) → `promptModal` → `work_rename {work_id, title}`(본인/관리자, 같은 프로젝트 안 중복은 409 `dup_title`, title·updated_at 만 PATCH) → `render()`.
  에디터의 「작품 수정」은 미리보기 재업로드까지 하므로 이름만 바꿀 땐 이쪽.
  와펜 등록 폼(`itemFormModal`)은 PNG·JPG·WebP 를 받아 **클라이언트에서 PNG 로 변환**(투명 유지, MIME 대신 디코드 성공으로 판정 — iOS 는 type 이 비기도 함).
  요청 승인은 같은 폼을 `prefill.request` 모드로 열어 요청자의 참고 이미지를 기본 선택 → [승인하고 등록] 한 번으로 등록+`admin_request_resolve(approved)`.
- **기본 와펜 세트 = 자수 패치 30개(래스터, SEED_VERSION 3)**. 코드로 그린 벡터 84개는 2026-10-07 요청으로 목록·`wappen/seed/` 에서 제거(옵트인: `build.mjs` 를 돌리면 다시 렌더·포함).
  DB 에 남은 이전 세트 행은 관리자 카드 [이전 세트 N개 삭제] → `admin_seed_prune`(seed 경로지만 manifest 에 없는 행만 `removeItems()`: 작품에 쓰인 것은 숨김·나머지 삭제; `admin_seed_status.stale`).
  **기본 세트 와펜 영구 삭제(2026-10-20)**: 관리자가 seed 경로 와펜을 삭제하면(단건 `admin_item_delete`·선택/분류 `admin_items_delete`) 행을 지우지 않고 **`status='deleted'` 묘비**로 남긴다
  (`removeItems(…, {tombstoneSeed:true})`) — [불러오기](`admin_seed_items`)는 image_url 이 있으면 건너뛰므로 다시 받아지지 않는다. 마이그레이션 `20261020_wappen_item_deleted.sql`(status 체크에 'deleted' 추가) 전이면
  체크 위반(23514)을 잡아 종전처럼 삭제하고 `needs_migration:true` 를 돌려주며 화면이 토스트로 알린다. 작품에 쓰인 것은 종전처럼 숨김(hidden 행도 image_url 이 있어 재등록 안 됨), 업로드 와펜(items/)은 행 삭제.
  관리자 목록은 `status!=='deleted'` 만 보이고, 기본 세트 카드에 「영구 삭제한 N개」 + [복원](`admin_seed_restore`: 현재 manifest 에 있는 묘비만 active 로). `admin_seed_status` 는 `select=id,image_url,status`, 응답에 `deleted`.
  벡터 파이프라인(7 카테고리 — 과일 18개는 얼굴 없는 입체 표현: `vol()` 방사 그라데이션+클립 그늘+하이라이트, `ribbon()` 곡선 띠): `tools/wappen-seed/designs.mjs` 에서 코드로 그린 원본 SVG(CC0) → `build.mjs`(Playwright 렌더) + `finish.py`(여백 자르기·256색 팔레트) →
  `wappen/seed/*.png` + `manifest.js`(생성 파일, 서버·클라 공용 import). 관리자 와펜 탭 [기본 와펜 세트 불러오기] → `admin_seed_items`: `image_url` 이
  `https://gatherallaround.com/wappen/seed/<file>` 인 행만 삽입(스토리지 복사 없음, 이미 있으면 건너뜀). `_headers` 가 `/wappen/seed/*` 에 CORS `*`(캔버스 오염 방지).
  한글 글자 와펜은 저장소 꾸불림체 TTF 를 빌드 때 가짜 URL(`http://seed.local/`)로 서빙해 렌더. 새 와펜은 designs.mjs 에 `add()` 한 줄 → 빌드 → 커밋.
  **자수 질감 벡터(2026-10-08, 키 `e-…`)**: `emb(d, fill, {angle, border, bw, puff})` = 채움 + 실 결 패턴(`threads`) + 안쪽 그늘(볼륨) + 새틴 테두리(굵은 선 위 밝음/어두움 교대 점선),
  `embText()` 글자, `embWrap()` 그림자. 검토용 렌더는 `preview.mjs --only k1,k2 --out <dir> --sheet <png>`(+`sheet.py`) — wappen/seed·manifest 는 안 건드림.
  승인된 것만 세트에 넣으려면 build.mjs 가 아니라 선택 렌더 → finish.py 병합이 필요(아직 없음; 전체 build.mjs 는 벡터 84개를 전부 되살리니 쓰지 말 것).
  **래스터 세트**(2026-10-07, `kind:'raster'`, 키 `p-…`, SEED_VERSION 2): 운영자가 준 자수 패치 시트(`tools/wappen-seed/raster/*.png`, 격자 5×6)를 `raster.py` 가
  질감(국소 그라데이션) 마스크 → 닫힘·구멍 메움 → 연결 성분 → 행·열 묶음 배정(길쭉하면 잘록한 줄에서 분리) → 셀별 알파로 잘라 원본 해상도 그대로 저장(numpy·PIL 만).
  시트가 투명 배경 RGBA(완전 투명 2% 이상 — 2026-10-19 낱개 라벨 때문에 20%→2%)면 질감 대신 **알파 채널을 마스크·컷아웃 알파로 그대로** 쓴다(처음 두 시트, 2026-10-07 두 번째 시트 6개 = 키 `p2-…`,
  2026-10-19 낱개 라벨 2개 = 키 `p5-…` 「CLUB FF」·「26/11/21(Sat) 5PM」 — 1×1 시트 한 장 = 한 칸, 원본이 327·468px 로 작아 유닛 테스트 래스터 최소를 90px 로 내림,
  2026-10-20 게더링 팀 셋리스트 라벨 17개 = 키 `p6-NN-…`(zip `wp_2.zip`, 원본 `raster/team-2026-10-20-NN-<곡>.png`, **분류 「게더링」** — `designs.mjs CATEGORIES` 에 추가, 태그에 TEAM 이름·아티스트·곡),
  2026-10-31 할로윈 시트(체커 배경 PNG → WebP q95, 4×5) 20개 = 키 `p7-NN-…`(호박·유령·마녀 모자·마녀 고양이·박쥐·사탕·드라큘라·프랑켄슈타인·거미줄·가마솥·묘비·캔디콘·해골·미라·빗자루·늑대인간·독약·부츠·부엉이·사탕 바구니, 태그 「할로윈」).
  시트 오른쪽 아래 반투명 「✦」 워터마크가 사탕 바구니 테두리에 걸쳐 있어 **패치 밖 부분만** 같은 위상(60px 격자, x−120)의 체커 픽셀로 덮어 지웠다(패치 위 흐릿한 흔적은 남김 —
  대칭 언블렌드 시도는 테두리를 망쳐 되돌림). 같은 날 추가분 14개 = 키 `p8-NN-…`(체커 배경 **JPG** 낱개 2장·3×3 시트·세로 1×3 — JPG 도 그대로 raster.json 에 넣으면 됨,
  세로 시트의 ✦ 워터마크도 패치 밖만 같은 위상(2×셀 간격) 픽셀로 덮음 `halloween2-tall3.webp`).
  2026-11-06 게더링 픽셀 캐릭터 7개 = 키 `p9-NN-…`(흰 스튜디오 사진 2장 `characters-2026-11-06-a/b.png`, **분류 「게더링」**, 격자가 아니라서 **`"layout":"boxes"`**(항목마다 `box:[x0,y0,x1,y1]`, 성분 중심이 드는 항목으로 배정)
  + **`"bg":"white"`**(질감 마스크 그대로, 알파만 3px 침식 — 경계가 가장자리 밖 ~4px 라 흰·그림자 테두리 제거). 용량 상한 `max_kb`(기본 160) 넘는 컷아웃은 0.88 배씩 줄여 저장(나무 캐릭터 871→674px, 두 번 축소). 총 122개, SEED_VERSION 9).
  낱개 PNG 묶음은 zip 으로 받아 scratchpad 의 빈 폴더에 풀고(`python3 -I`), 파일마다 raster.json 의 1×1 시트 한 항목으로 등록한다.
  **체커보드가 그림으로 박힌 시트**(`"bg":"checker"`, 2026-10-12 WebP 두 장 = 키 `p3-…` 6개·`p4-…` 20개)는 질감 "평균" 대신 9×9 창 **에지 픽셀 비율**(density 0.45)로
  전경을 잡아 체커 눈금이 안 잡히고, 구멍은 작고(hole_max 2500px²) 배경 같지 않은 것만 메우며(도넛 구멍·음표 사이·캔과 반짝이 사이 체커 주머니는 비움), 가장자리 10px 띠의
  "배경 같은" 픽셀(무채색·주변 체커 두 단계 밝기 범위 = 그림자 포함, 반지름 80px 창 평균±표준편차로 추정)을 **바깥에서 이어진 것만** 벗긴 뒤 알파를 1px 깎는다.
  점선 궤적처럼 채움비 15% 미만 조각은 버리고 반짝이는 큰 조각의 1% 이상이면 유지(`min_area` 는 시트별, 20개 시트는 300). `Image.fromarray` 결과엔 floodfill 이 조용히 무시되므로 `.copy()` 후 쓸 것(2026-10-12 실수).
  메타는 `raster.json`(시트·rows/cols·threshold·항목 순서 = 읽기 순). `finish.py` 가 벡터 뒤에 합쳐 manifest 를 쓰고, `finish.py --reuse wappen/seed --no-vector` 는 벡터 없이 래스터만 다시 자른다.
  시트 한 장 추가 = raster.json 에 sheets 항목 + 이미지 커밋 → `--reuse` 실행 → 관리자 [불러오기]. 유닛 테스트는 래스터를 100~1024px·≤160KB 로 따로 검사.
  **app.js 를 고치면 `wappen/index.html` 의 `app.js?v=N` 을 반드시 올릴 것**(안 올리면 폰이 예전 코드를 씀 — 2026-10-06 두 번 누락).
- **크기 체계(2026-10-06 통일)**: 글자는 `--fs-h1 1.25 / h2 1.02 / body 0.92 / sm 0.84 / xs 0.76rem` 5단계만(예외: hero 제목·탭 라벨·메달·빈 상태 아이콘·서랍 라벨).
  버튼은 `gaa-btn` md 44px = 폼 제출 `-block`·로그인만 / `-sm` 38px = 페이지 안 모든 액션 줄·모달 액션·CTA / `-xs` 32px = 리스트 행·에디터 상단바.
  아이콘은 `icon(name)`(app.js, 16px 단색 SVG·currentColor)만 — 버튼 텍스트에 이모지 금지(감정표현 5종·빈 상태 장식·로고만 예외, UI 테스트가 검사).
  상세 페이지 주 동작은 `.action-row`(sm 버튼 균등 분할 + 끝에 `icon-only` ⋯) 한 줄, 부가 동작(수정·숨기기·삭제·링크 복사·신고)은 `moreSheet()` 하단 시트.
  페이지 제목은 `.page-head`, 섹션은 `.section-title`(h2 + `.more`), 세그먼트 `.seg`(36px, `<a>`/`<button>` 공통), 인라인 `font-size` 금지.
  카드·순위·목록 썸네일(`.card-thumb`·`.rank-thumb`·`.list-row .thumb`)은 **contain + 여백**(10px/3px), 상세 미리보기 `.detail-img` 도 여백 16px(모바일 12px) — 꽉 채워 자르지 않는다(2026-10-07 요청).
  뷰 안에서 `#app` 에 거는 위임 리스너는 `onAppClick()`(render 마다 AbortController 로 해제 — 직접 `app.addEventListener` 하면 다음 화면에서도 살아남아 중복 동작).
- **라이브 갱신**: 뷰가 `setLive(fn)` 으로 "조용히 다시 그리는 함수"를 등록(서명 `sigOf()` 비교로 바뀐 때만 DOM 교체, 로딩 깜빡임 없음), `render()` 가 해제.
  `initLive()` 가 탭 복귀(visibilitychange/pageshow/focus)·25초 폴링·Supabase Realtime(`wappen_works/projects/items` postgres_changes, 발행 등록은
  `20261007_wappen_realtime.sql` 선택 실행 — 없으면 폴링만)으로 `liveKick()`. 홈엔 「방금 올라온 작품」 스트립(최신 10). 작품 화면은 반응 집계를 라이브로 갱신(내가 누르는 중엔 건너뜀).
- **헤더 맨 왼쪽 「← 돌아가기」(`.wp-back`, 2026-10-13)** = 포털 루트 `/` 링크 — 본 사이트 섹션들의 `.portal-back-btn` 과 같은 역할(와펜은 별도 페이지라 `showPortal()` 을 못 부름).
  ≤640px 는 36px 화살표만(`aria-label`·`title` 로 설명), 데스크톱은 글자까지. 편집 중 저장 안 한 변경은 기존 `beforeunload` 가 막는다. UI 테스트가 링크·터치 영역·한 줄 배치를 검사.
- 모바일(≤640px)은 헤더 메뉴 대신 **하단 탭바**(`.wp-bottom-nav`, SVG 아이콘, 편집 화면에선 숨김). 설치형(PWA, 상태바 black-translucent)·노치 대응은
  `--wp-safe-top/--wp-safe-bottom`(env(safe-area-inset-*))을 헤더·에디터·탭바·시트가 공유. `label.dropzone` 은 반드시 `display:block`(inline 이면 점선 테두리가 깨짐).
  이미지 업로드 UI 가 추가되면 같은 `.dropzone` 클래스를 쓸 것.
  **iOS 입력 포커스 자동 확대(2026-10-20 "화면이 조금씩 확대됨")**: Safari 는 글자 16px 미만 입력칸에 포커스하면 페이지를 확대하고 되돌리지 않는다 — `@media (hover:none) and (pointer:coarse)` 에서
  모든 input/select/textarea(`.wp-input`·검색창·`.ed-nudge` X/Y 칸 포함)를 16px 로. 새 입력칸을 더해도 이 규칙이 덮지만 인라인 font-size 는 쓰지 말 것. 캔버스 핀치는 `gesturestart` preventDefault 로 이미 막음.
  **에디터 서랍 타일은 고정 px 정사각(2026-10-20, 세 번 실패 끝)**: iOS Safari 실기기에서 `<button>`+aspect-ratio → `::before { padding-top:100% }` → `div`+aspect-ratio 모두 타일이 주저앉아
  그림·이름이 겹쳤다(Chromium 은 셋 다 정상이라 재현 불가, Playwright WebKit 은 다운로드 차단). 지금은 `.ed-items { --ed-tile: 72px(≤640px 64px) }` 로 열(`repeat(auto-fill, var(--ed-tile))`
  + `justify-content: space-between`)·행(`grid-auto-rows`)·타일(width/height)·그림(width/height = 타일 − 14/26px)을 전부 px 로 못 박고, 타일은 `div[role=button][tabindex=0]`(Enter/Space 는 grid keydown 이 click 으로).
  서랍 타일엔 aspect-ratio·퍼센트 높이·스페이서를 다시 쓰지 말 것. `.item-card .img` 같은 일반 div 는 aspect-ratio 그대로 괜찮음. 폰(Safari) 스크린샷으로 확인할 것.
- 테스트: `tests/wappen-api-unit.mjs`·`tests/middleware-unit.mjs`(node) · `tests/ui-wappen.js`(Playwright, 가짜 supabase/Kakao/API, `VIEWPORT=390x844 DARK=1 SHOT_DIR=` 옵션).
  운영 절차·한도·주의는 `docs/WAPPEN-RUNBOOK.md`. 마이그레이션 `supabase/migrations/20261006_wappen.sql` 은 **master 머지 전에** SQL Editor 에서 실행.
