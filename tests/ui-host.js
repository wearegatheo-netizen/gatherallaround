// 호스트 센터 UI 스모크: 로그인→등록→공연 등록→대시보드→명단→체크인 딥링크 + 티켓 QR
// 실행: (repo 루트 서빙) python3 -m http.server 8765 & node tests/ui-host.js
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const chk = (l, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${l}${x ? '  [' + x + ']' : ''}`); c ? pass++ : fail++; };

const EV_ID = '11111111-1111-4111-8111-111111111111';
const TK_ID = '22222222-2222-4222-8222-222222222222';
const FUTURE = new Date(Date.now() + 7 * 86400e3).toISOString();

(async () => {
  const br = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const p = await br.newPage({ viewport: { width: 420, height: 950 }, deviceScaleFactor: 2 });
  await p.route('**://**', async r => {
    const u = new URL(r.request().url());
    return u.hostname === '127.0.0.1' ? r.continue() : r.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
  });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept());
  await p.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1500);

  await p.evaluate(() => {
    document.getElementById('portalLoadingScreen')?.remove();
    document.getElementById('bgm-player')?.remove();
    applyTheme('light');
    supabaseClient = { from: () => ({}), channel: () => ({}), removeChannel: () => {} };
    // Kakao SDK 스텁 — 토큰 없음 → 로그인 → 토큰 발급
    window.__kakaoToken = null;
    window.Kakao = {
      isInitialized: () => true, init: () => {},
      Auth: {
        getAccessToken: () => window.__kakaoToken,
        login: ({ success }) => { window.__kakaoToken = 'tok-123'; success(); },
        logout: () => {},
      },
      API: { request: ({ success }) => success({ id: 777, kakao_account: { profile: { nickname: '카카오닉' } } }) },
      Share: { sendDefault: (o) => { window.__shared = o; } },
    };
    // 카카오 지도 SDK 스텁 (장소 검색용)
    window.kakao = { maps: {
      load: (cb) => cb(),
      services: {
        Status: { OK: 'OK' },
        Places: function () { this.keywordSearch = (q, cb) => cb([
          { place_name: '홍대 클럽 FF', road_address_name: '서울 마포구 와우산로 12', address_name: '', y: '37.5511', x: '126.9203' },
          { place_name: '게더 올 어라운드', road_address_name: '서울 서대문구 신촌로 1', address_name: '', y: '37.5559', x: '126.9368' },
        ], 'OK'); },
      },
      Map: function () {}, LatLng: function () {}, Marker: function () {},
    } };
    // /event-api 목
    window.__apiCalls = []; window.__apiQueue = [];
    const realFetch = window.fetch.bind(window);
    window.fetch = (url, opts) => {
      if (String(url) === '/event-api') {
        window.__apiCalls.push(JSON.parse(opts.body));
        if (JSON.parse(opts.body).action === 'list_promos') return Promise.resolve(new Response(JSON.stringify({ ok: true, promos: window.__promos || [] }), { status: 200 })); // 예매자 관리 진입 때의 코드 목록 — 큐를 쓰지 않는다
        const resp = window.__apiQueue.shift() || { ok: false, error: 'no-mock', message: 'no mock: ' + JSON.parse(opts.body).action };
        return Promise.resolve(new Response(JSON.stringify(resp), { status: 200 }));
      }
      if (String(url) === '/wappen-api') { // 포스터 꾸미기 작품 목록(my_content) 목
        window.__wpCalls = window.__wpCalls || []; window.__wpCalls.push(JSON.parse(opts.body));
        const resp = window.__wpResp || { ok: false, error: 'auth' };
        return Promise.resolve(new Response(JSON.stringify(resp.body || resp), { status: resp.status || 200 }));
      }
      return realFetch(url, opts);
    };
  });

  // ── 1. 비로그인 진입 → 로그인 화면 (서버 호출 없음)
  await p.evaluate(() => showHostSection());
  await p.waitForTimeout(200);
  let s = await p.evaluate(() => ({
    shown: !document.getElementById('host-page').classList.contains('hidden'),
    login: document.getElementById('host-container').textContent.includes('카카오로 시작하기'),
    calls: window.__apiCalls.length, hash: location.hash,
  }));
  chk('비로그인: 로그인 화면 + API 미호출', s.shown && s.login && s.calls === 0 && s.hash === '#host');

  // ── 2. 카카오 로그인 → 팀 없음 → 팀 등록 강제 → 팀 생성
  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, teams: [], is_admin: false });   // host_me
  });
  await p.click('button:has-text("카카오로 시작하기")');
  await p.waitForTimeout(250);
  s = await p.evaluate(() => ({
    me: window.__apiCalls[0],
    regForm: !!document.getElementById('hostName'),
    teamFields: !!document.getElementById('hostBio') && !!document.getElementById('hostSns'),
    noLegacy: !document.getElementById('hostPhone') && !document.getElementById('hostBank'),
    nickPrefill: document.getElementById('hostName')?.value,
    forced: document.getElementById('host-container').textContent.includes('먼저 팀을 만들어야'),
  }));
  chk('로그인 → host_me → 팀 없으면 팀 등록 강제', s.me && s.me.action === 'host_me' && s.regForm && s.forced);
  chk('등록 폼: 팀 중심(소개·SNS) + 연락처·계좌 필드 없음', s.teamFields && s.noLegacy);
  chk('팀 이름에 카카오 닉네임 자동 적용', s.nickPrefill === '카카오닉', s.nickPrefill);

  await p.fill('#hostName', '밴드 스컬');
  await p.fill('#hostBio', '신촌 5인조 밴드');
  await p.fill('#hostSns', 'instagram.com/bandskull');
  await p.evaluate(() => {
    const TEAM = { id: 'h1', kakao_id: '777', name: '밴드 스컬', bio: '신촌 5인조 밴드', sns: 'instagram.com/bandskull', bank_info: '토스뱅크 1002-1111-2222 김호스트', my_role: 'owner' };
    window.__apiQueue.push({ ok: true, team: TEAM });                                  // create_team
    window.__apiQueue.push({ ok: true, teams: [TEAM], is_admin: false });               // host_me (재로드)
    window.__apiQueue.push({ ok: true, is_admin: false, events: [] });                  // my_events
  });
  await p.click('button:has-text("팀 만들고 시작하기")');
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({
    reg: window.__apiCalls[1],
    myev: window.__apiCalls.find(c => c.action === 'my_events'),
    dash: document.getElementById('host-container').textContent,
    sel: !!document.querySelector('#host-container select'),
    tabs: [...document.querySelectorAll('#host-container .cm-seg button')].map(b => b.textContent.trim()).join(','),
  }));
  chk('팀 생성(create_team payload) → 대시보드', s.reg.action === 'create_team' && s.reg.name === '밴드 스컬'
    && s.reg.bio === '신촌 5인조 밴드' && s.reg.sns === 'instagram.com/bandskull' && s.dash.includes('등록한 공연이 없습니다'));
  chk('대시보드: my_events 팀 스코프 + select + 탭 + 새 공연 등록 옆 초대 코드 입력', s.myev.host_id === 'h1'
    && s.sel && s.dash.includes('밴드 스컬') && s.dash.includes('+ 새 공연 등록') && s.dash.includes('초대 코드 입력')
    && s.tabs === '공연 관리,팀 관리', s.tabs);

  // ── 3. 새 공연 등록 폼 → 장소 검색·콤마 가격·분리 계좌·서식 소개 → payload 검증
  await p.click('button:has-text("+ 새 공연 등록")');
  await p.waitForTimeout(150);
  // ── 3a. 포스터 꾸미기 작품 가져오기: 와펜 세션 없음 → 로그인 안내 / 세션 있음 → 작품 격자 → 선택 → poster_url
  await p.evaluate(() => { try { localStorage.removeItem('wappen_session'); } catch (_) {} });
  await p.click('#evPosterPickBtn');
  await p.waitForTimeout(100);
  s = await p.evaluate(() => ({ modal: !!document.getElementById('wpPosterModal'), txt: document.getElementById('wpPosterModal')?.textContent || '',
    link: document.querySelector('#wpPosterModal a[href="/wappen/"]')?.getAttribute('target'), calls: (window.__wpCalls || []).length }));
  chk('포스터 피커: 와펜 세션 없음 → 로그인 안내 + [포스터 꾸미기 열기] 새 탭, API 미호출', s.modal && s.txt.includes('로그인되어 있지 않습니다') && s.link === '_blank' && s.calls === 0, s.txt.slice(0, 60));
  await p.click('#wpPosterModal .gaa-btn-ghost');
  await p.evaluate(() => {
    try { localStorage.setItem('wappen_session', 'wp-sess-1'); } catch (_) {}
    window.__wpResp = { ok: true, projects: [], requests: [], works: [
      { id: 'w1', title: '겨울 공연 포스터', preview_url: 'https://sb.test/storage/v1/object/public/wappen/previews/u1/w1.jpg', wappen_projects: { title: '12월 기획' } },
      { id: 'w2', title: '미리보기 없음', preview_url: '' },
    ] };
  });
  await p.click('#evPosterPickBtn');
  await p.waitForTimeout(150);
  s = await p.evaluate(() => ({ call: (window.__wpCalls || [])[0], n: document.querySelectorAll('#wpPosterModal .wp-pick').length,
    first: [...document.querySelectorAll('#wpPosterModal .wp-pick span, #wpPosterModal .wp-pick small')].map(e => e.textContent.trim()).join(' | ') }));
  chk('포스터 피커: my_content 를 저장된 와펜 세션으로 호출, 미리보기 있는 작품만 격자(제목·프로젝트)', s.call && s.call.action === 'my_content' && s.call.session === 'wp-sess-1'
    && s.n === 1 && s.first === '겨울 공연 포스터 | 12월 기획', JSON.stringify(s));
  await p.click('#wpPosterModal .wp-pick');
  await p.waitForTimeout(100);
  s = await p.evaluate(() => ({ url: _hostState.posterUrl, st: document.getElementById('evPosterStatus').textContent, prev: document.querySelector('#evPosterPreview img')?.getAttribute('src'),
    closed: !document.getElementById('wpPosterModal') }));
  chk('작품 선택 → posterUrl = 미리보기 URL, 상태 문구·미리보기 표시, 모달 닫힘', s.url.endsWith('/wappen/previews/u1/w1.jpg') && s.st.includes('겨울 공연 포스터') && s.prev === s.url && s.closed, JSON.stringify(s));
  await p.fill('#evTitle', '한여름 밤의 락');
  await p.fill('#evStartsAt', '2099-12-24T19:30');
  await p.fill('#evSalesOpen', '2099-12-20T12:00');
  await p.fill('#evCapacity', '50');
  await p.check('input[name="evPriceType"][value="paid"]');
  await p.fill('#evPrice', '15000');
  s = await p.evaluate(() => ({
    priceFmt: document.getElementById('evPrice').value,
    bankSel: document.getElementById('evBankSel').value,
    bankAcct: document.getElementById('evBankAcct').value,
    bankHolder: document.getElementById('evBankHolder').value,
    rte: !!document.getElementById('evDescRte') && document.getElementById('evDescRte').isContentEditable,
  }));
  chk('가격 입력: 콤마 자동 표기', s.priceFmt === '15,000', s.priceFmt);
  chk('계좌 분리 프리필(호스트 기본값 파싱)', s.bankSel === '토스뱅크' && s.bankAcct === '1002-1111-2222' && s.bankHolder === '김호스트',
    `${s.bankSel}|${s.bankAcct}|${s.bankHolder}`);
  chk('공연 소개: 서식 에디터(contenteditable)', s.rte);

  // 장소 검색 → 선택
  await p.fill('#evVenue', '홍대 클럽');
  await p.click('button:has-text("🔍 검색")');
  await p.waitForTimeout(200);
  s = await p.evaluate(() => document.getElementById('evVenueResults').textContent);
  chk('장소 검색: 결과 목록 + 직접 입력 선택지', s.includes('홍대 클럽 FF') && s.includes('와우산로') && s.includes('그대로 사용'));
  await p.click('#evVenueResults div >> nth=0');
  s = await p.evaluate(() => ({
    v: document.getElementById('evVenue').value,
    detail: document.getElementById('evVenueDetail').value,
    note: document.getElementById('evVenueAddr').textContent,
  }));
  chk('장소 선택: 입력값·상세설명(주소) 자동 채움 + 지도 안내', s.v === '홍대 클럽 FF' && s.detail.includes('와우산로') && s.note.includes('지도로 표시'));

  // 직접 입력으로 전환 — 이름 수정(좌표 무효화) + 상세설명 자유 작성(여러 줄)
  await p.fill('#evVenue', '홍대 클럽 FF 지하');
  await p.fill('#evVenueDetail', '서울 마포구 와우산로 12 B1\n간판 없음 — 초록 문으로 들어오세요');

  // 소개 필수 — 비운 채 저장 시도 → 인라인 오류 + API 미호출
  await p.click('#evSaveBtn');
  await p.waitForTimeout(100);
  s = await p.evaluate(() => ({
    err: document.getElementById('evFormResult').textContent,
    noCall: !window.__apiCalls.some(c => c.action === 'create_event'),
  }));
  chk('공연 소개 필수: 비어 있으면 저장 차단', s.err.includes('소개') && s.noCall, s.err);

  // 예매자 질문 2개 추가(첫 번째 필수) + 소개 서식 입력 후 저장
  await p.click('button:has-text("+ 질문 추가")');
  await p.fill('.ev-q-row >> nth=0 >> .ev-q-text', '어떤 팀을 보러 오시나요?');
  await p.check('.ev-q-row >> nth=0 >> .ev-q-req');
  await p.click('button:has-text("+ 질문 추가")');
  await p.fill('.ev-q-row >> nth=1 >> .ev-q-text', '동행인이 있나요?');
  { // 공연 소개 기본 틀(2026-12-31)
    const t = await p.evaluate(() => { const el = document.getElementById('evDescRte'); const before = el.innerHTML; el.innerHTML = '';
      const set = (id, v) => { const x = document.getElementById(id); if (x) x.value = v; }; const keep = ['evStartsAt', 'evVenue', 'evPrice'].map(id => [id, document.getElementById(id)?.value]);
      set('evStartsAt', '2099-12-24T19:30'); set('evVenue', '클럽 테스트'); set('evPrice', '15000');
      evDescTemplate(); const txt = el.textContent, heads = [...el.querySelectorAll('h2')].map(h => h.textContent).join('|'), subs = [...el.querySelectorAll('h3')].map(h => h.textContent).join('|'), clean = rteValue('evDescRte'), h1 = el.querySelectorAll('h1').length, hr = el.querySelectorAll('hr').length;
      keep.forEach(([id, v]) => set(id, v || '')); el.innerHTML = before; return { btn: !!document.getElementById('evDescTplBtn'), txt, heads, subs, h1, hr, hrKept: /<hr/.test(clean) && /<h1>/.test(clean) && /<ol>/.test(clean), cleanOk: /<h3>/.test(clean) && /<li>/.test(clean) }; });
    chk('공연 소개 [기본 틀 넣기]: 공연 안내·공연팀·SET LIST·관람 안내 + 폼의 일시·장소·가격 채움 + 저장 살균 뒤에도 제목·목록 유지', t.btn && t.heads === '공연 안내|공연팀|SET LIST|관람 안내' && t.h1 === 1 && t.hr === 4 && t.hrKept && t.subs.includes('예매 · 입장') && t.subs.includes('오시는 길 · 주차') && t.txt.includes('2099년 12월 24일') && t.txt.includes('19시 30분') && t.txt.includes('클럽 테스트') && t.txt.includes('15,000원') && t.txt.includes('키보드 OOO') && t.txt.includes('QR 코드') && t.txt.includes('안내된 계좌로 입금') && t.txt.includes('공영주차장') && t.txt.includes('「클럽 테스트」') && t.cleanOk, JSON.stringify({ heads: t.heads, c: t.cleanOk, h1: t.h1, hr: t.hr, k: t.hrKept, subs: t.subs, x: t.txt.slice(0, 120) }));
  }
  // 티켓 종류 · 예매 마감 시각(2026-12-31)
  await p.click('#evTypeAddBtn'); await p.click('#evTypeAddBtn');
  await p.fill('.ev-type-row >> nth=0 >> .ev-type-name', '얼리버드'); await p.fill('.ev-type-row >> nth=0 >> .ev-type-price', '10000'); await p.fill('.ev-type-row >> nth=0 >> .ev-type-limit', '20');
  await p.fill('.ev-type-row >> nth=1 >> .ev-type-name', '일반'); await p.fill('.ev-type-row >> nth=1 >> .ev-type-price', '15000');
  await p.fill('#evSalesClose', '2099-12-23T23:59');
  await p.evaluate(() => {
    document.getElementById('evDescRte').innerHTML = '<h2>라인업</h2><p>밴드A · 밴드B</p>';
    window.__apiQueue.push({ ok: true, event: { id: '11111111-1111-4111-8111-111111111111' } });  // create_event
    window.__apiQueue.push({ ok: true, is_admin: false, events: [
      { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락', venue: '홍대 클럽 FF',
        starts_at: new Date('2099-12-24T19:30').toISOString(), capacity: 50, price: 15000, bank_info: '토스뱅크 1002-1111-2222 김호스트', max_per_booking: 4,
        status: 'published', stats: { taken: 5, pending: 3, confirmed: 2, checked_in: 0 } },
    ] }); // my_events (재렌더)
  });
  await p.click('#evSaveBtn');
  await p.waitForTimeout(250);
  s = await p.evaluate(() => {
    const call = window.__apiCalls.find(c => c.action === 'create_event');
    return { call, dash: document.getElementById('host-container').textContent,
      poster: /width:56px/.test(document.querySelector('#host-container .host-card').innerHTML) };
  });
  const e3 = s.call && s.call.event;
  chk('공연 등록 payload(제목·ISO일시·정원·콤마 가격 파싱)', e3 && e3.title === '한여름 밤의 락'
    && e3.starts_at === new Date('2099-12-24T19:30').toISOString() && e3.capacity === 50 && e3.price === 15000,
    JSON.stringify(e3).slice(0, 120));
  chk('payload: 팀 host_id 포함', s.call && s.call.host_id === 'h1');
  chk('payload: 티켓 종류 2개(이름·가격·수량) + 예매 마감 시각', e3 && Array.isArray(e3.ticket_types) && e3.ticket_types.length === 2 && e3.ticket_types[0].name === '얼리버드' && e3.ticket_types[0].price === 10000 && e3.ticket_types[0].limit === 20
    && e3.ticket_types[1].limit === null && e3.sales_close_at === new Date('2099-12-23T23:59').toISOString(), JSON.stringify(e3 && { t: e3.ticket_types, c: e3.sales_close_at }));
  chk('payload: 포스터 꾸미기 작품 URL 이 poster_url 로', e3 && e3.poster_url === 'https://sb.test/storage/v1/object/public/wappen/previews/u1/w1.jpg', e3 && e3.poster_url);
  chk('payload: 계좌 합성(은행 계좌 예금주)', e3 && e3.bank_info === '토스뱅크 1002-1111-2222 김호스트', e3 && e3.bank_info);
  chk('payload: 직접 입력 장소(좌표 없음) + 상세설명(여러 줄)', e3 && e3.venue === '홍대 클럽 FF 지하' && e3.venue_lat === null
    && e3.venue_lng === null && e3.venue_address === '서울 마포구 와우산로 12 B1\n간판 없음 — 초록 문으로 들어오세요',
    e3 && `${e3.venue}|${e3.venue_address}`);
  chk('payload: 소개가 서식(HTML)으로 저장', e3 && e3.description.includes('<h2>라인업</h2>') && e3.description.includes('밴드A'));
  chk('payload: 질문 배열(2개, 첫 번째 필수)', e3 && Array.isArray(e3.booking_questions) && e3.booking_questions.length === 2
    && e3.booking_questions[0].q === '어떤 팀을 보러 오시나요?' && e3.booking_questions[0].required === true
    && e3.booking_questions[1].required === false, JSON.stringify(e3 && e3.booking_questions));
  chk('payload: 예매 오픈 일시(ISO)', e3 && e3.sales_open_at === new Date('2099-12-20T12:00').toISOString(), e3 && e3.sales_open_at);
  chk('대시보드: 공연 카드 + 집계 + 포스터 썸네일(폴백)', s.dash.includes('한여름 밤의 락') && s.dash.includes('예매 5/50석') && s.dash.includes('입금대기 3') && s.poster);

  // ── 3b. 카드 버튼 순서·이름 + 공연 삭제
  s = await p.evaluate(() => [...document.querySelectorAll('#host-container .host-card button')].map(b => b.textContent.trim()).join(','));
  chk('카드 버튼: 바로가기·마감(오픈)·예매자 관리·수정·삭제 순', s === '바로가기,홍보 QR,마감,예매자 관리,수정,삭제', s);
  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true });                                                    // delete_event (confirm 자동 수락)
    window.__apiQueue.push({ ok: true, is_admin: false, events: [
      { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락', venue: '홍대 클럽 FF',
        starts_at: new Date('2099-12-24T19:30').toISOString(), capacity: 50, price: 15000, bank_info: '토스뱅크 1002-1111-2222 김호스트', max_per_booking: 4,
        status: 'published', stats: { taken: 5, pending: 3, confirmed: 2, checked_in: 0 } },
    ] }); // my_events 재렌더 (다음 테스트가 이 공연을 계속 사용)
  });
  await p.click('button:has-text("삭제")');
  await p.waitForTimeout(300);
  s = await p.evaluate(() => window.__apiCalls.filter(c => c.action === 'delete_event').pop());
  chk('삭제 버튼: delete_event 호출(공연 id)', s && s.event_id === '11111111-1111-4111-8111-111111111111');

  // ── 4. 예매자 명단: 상태별 버튼 + 입금 확인
  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, event: { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락', capacity: 50 }, tickets: [
      { id: 't-pend', event_id: '11111111-1111-4111-8111-111111111111', code: 'AAA222', buyer_name: '김대기', buyer_phone: '01011112222', qty: 2, status: 'pending_payment', checked_in_at: null },
      { id: 't-conf', event_id: '11111111-1111-4111-8111-111111111111', code: 'BBB333', buyer_name: '이확정', buyer_phone: '01033334444', qty: 1, status: 'confirmed', checked_in_at: null },
      { id: 't-in', event_id: '11111111-1111-4111-8111-111111111111', code: 'CCC444', buyer_name: '박입장', buyer_phone: '01055556666', qty: 1, status: 'confirmed', checked_in_at: new Date().toISOString() },
      { id: 't-cxl', event_id: '11111111-1111-4111-8111-111111111111', code: 'DDD555', buyer_name: '최취소', buyer_phone: '01077778888', qty: 1, status: 'cancelled', checked_in_at: null },
    ] });
  });
  await p.click('button:has-text("예매자 관리")');
  await p.waitForTimeout(250);
  s = await p.evaluate(() => {
    const txt = document.getElementById('host-container').textContent;
    const btnsOf = (name) => { const card = [...document.querySelectorAll('#host-container .host-card')].find(el => el.textContent.includes(name));
      return [...card.querySelectorAll('button')].map(b => b.textContent.trim()); };
    return { hash: location.hash, sum: txt.includes('예매 4/50석') && txt.includes('입금대기 2') && txt.includes('입장 1'),
      pend: btnsOf('김대기'), conf: btnsOf('이확정'), inn: btnsOf('박입장'), cxl: btnsOf('최취소') };
  });
  chk('명단: 해시 + 집계(취소 제외 4석)', s.hash === '#host/event/' + EV_ID && s.sum);
  chk('명단: 상태별 버튼 구성', JSON.stringify(s.pend) === JSON.stringify(['입금 확인', '취소'])
    && JSON.stringify(s.conf) === JSON.stringify(['체크인', '확정 취소', '취소'])
    && JSON.stringify(s.inn) === JSON.stringify(['입장 취소']) && s.cxl.length === 0,
    `${s.pend}|${s.conf}|${s.inn}|${s.cxl}`);

  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, ticket: { id: 't-pend', status: 'confirmed' } });  // confirm_payment
    window.__apiQueue.push({ ok: true, event: { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락', capacity: 50 }, tickets: [
      { id: 't-pend', event_id: '11111111-1111-4111-8111-111111111111', code: 'AAA222', buyer_name: '김대기', buyer_phone: '01011112222', qty: 2, status: 'confirmed', checked_in_at: null },
    ] }); // attendees 재조회
  });
  await p.click('button:has-text("입금 확인")');
  await p.waitForTimeout(250);
  s = await p.evaluate(() => ({
    confirmCall: window.__apiCalls.find(c => c.action === 'confirm_payment'),
    refetched: window.__apiCalls.filter(c => c.action === 'attendees').length === 2,
    chip: document.getElementById('host-container').textContent.includes('확정'),
  }));
  chk('입금 확인: confirm_payment + 재조회 렌더', s.confirmCall && s.confirmCall.ticket_id === 't-pend' && s.refetched && s.chip);

  // ── 5. 검색 필터
  await p.evaluate(() => {
    _hostState.attendees = [
      { id: 'a', code: 'AAA222', buyer_name: '김대기', buyer_phone: '01011112222', qty: 1, status: 'confirmed', checked_in_at: null },
      { id: 'b', code: 'ZZZ999', buyer_name: '박다른', buyer_phone: '01099998888', qty: 1, status: 'confirmed', checked_in_at: null },
    ];
    _hostState.attQuery = 'ZZZ';
    _renderAttendeeList();
  });
  s = await p.evaluate(() => document.querySelectorAll('#host-container .host-card').length);
  chk('명단 검색: 예매번호 필터', s === 1);

  // ── 5b. 매수>1 예매: 티켓(좌석)별 입장 토글 — QR 1장 = 1명
  await p.evaluate(() => {
    _hostState.attEvent = { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락', capacity: 50, host_name: '밴드 스컬' };
    _hostState.attCoTeams = []; _hostState.attIsHostTeam = true; _hostState.attQuery = '';
    _hostState.curEventId = '11111111-1111-4111-8111-111111111111';
    _hostState.attendees = [
      { id: 't-multi', code: 'AB3XKP', buyer_name: '멀티예매', buyer_phone: '01011113333', qty: 2, status: 'confirmed', checked_in_at: 'x',
        seats: [{ code: 'AB3XKP', seat_no: 1, checked_in_at: 'x' }, { code: 'ZZ9PQR', seat_no: 2, checked_in_at: null }] },
    ];
    _renderAttendeeList();
  });
  s = await p.evaluate(() => ({
    txt: document.getElementById('host-container').textContent,
    xBtns: document.querySelectorAll('#host-container button[title="이 티켓만 취소"]').length,
  }));
  chk('명단: 부분 입장 칩(입장 1/2) + 티켓별 토글 + 미입장 좌석 부분취소 ✕', s.txt.includes('입장 1/2')
    && s.txt.includes('티켓별') && s.xBtns === 1, `✕ ${s.xBtns}개`);
  s = s.txt;
  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, ticket: { buyer_name: '멀티예매', qty: 2, seat_no: 2, seats_checked: 2, seats_total: 2 } }); // checkin(좌석2)
    window.__apiQueue.push({ ok: true, event: { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락', capacity: 50 }, tickets: [], co_teams: [], is_host_team: true }); // 재조회
  });
  await p.click('button[title="체크인"]');
  await p.waitForTimeout(250);
  s = await p.evaluate(() => window.__apiCalls.filter(c => c.action === 'checkin').pop());
  chk('좌석 토글: 미입장 좌석 클릭 → checkin(그 좌석 코드)', s && s.code === 'ZZ9PQR', s && s.code);
  await p.evaluate(() => {
    _hostState.attendees = [
      { id: 't-multi', code: 'AB3XKP', buyer_name: '멀티예매', buyer_phone: '01011113333', qty: 2, status: 'confirmed', checked_in_at: 'x',
        seats: [{ code: 'AB3XKP', seat_no: 1, checked_in_at: 'x' }, { code: 'ZZ9PQR', seat_no: 2, checked_in_at: null }] },
    ];
    _renderAttendeeList();
    window.__apiQueue.push({ ok: true }); // uncheckin (confirm은 dialog 자동 수락)
    window.__apiQueue.push({ ok: true, event: { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락', capacity: 50 }, tickets: [], co_teams: [], is_host_team: true }); // 재조회
  });
  await p.click('button[title="입장 취소"]');
  await p.waitForTimeout(250);
  s = await p.evaluate(() => window.__apiCalls.filter(c => c.action === 'uncheckin').pop());
  chk('좌석 토글: 입장 좌석(✓) 클릭 → uncheckin(그 좌석 코드)', s && s.code === 'AB3XKP', s && s.code);
  await p.evaluate(() => {
    _hostState.attendees = [
      { id: 't-multi', code: 'AB3XKP', buyer_name: '멀티예매', buyer_phone: '01011113333', qty: 2, status: 'confirmed', checked_in_at: 'x',
        seats: [{ code: 'AB3XKP', seat_no: 1, checked_in_at: 'x' }, { code: 'ZZ9PQR', seat_no: 2, checked_in_at: null }] },
    ];
    _renderAttendeeList();
    window.__apiQueue.push({ ok: true, whole: false, ticket: { id: 't-multi', qty: 1 } }); // host_cancel_seat (confirm 자동 수락)
    window.__apiQueue.push({ ok: true, event: { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락', capacity: 50 }, tickets: [], co_teams: [], is_host_team: true }); // 재조회
  });
  await p.click('button[title="이 티켓만 취소"]');
  await p.waitForTimeout(250);
  s = await p.evaluate(() => window.__apiCalls.filter(c => c.action === 'host_cancel_seat').pop());
  chk('좌석 부분취소: ✕ 클릭 → host_cancel_seat(미입장 좌석 코드) — 1명 입장 후에도', s && s.code === 'ZZ9PQR', s && s.code);

  // ── 6. QR 체크인 딥링크 (로그인 상태) — 성공(좌석 단위)/미확인/중복
  await p.evaluate(() => { window.__apiQueue.push({ ok: true, ticket: { id: 't1', code: 'QQ7MNP', buyer_name: '홍관객', qty: 2,
    seat_no: 1, seats_checked: 1, seats_total: 2, event_id: '11111111-1111-4111-8111-111111111111', event_title: '한여름 밤의 락', checked_in_at: 'now' } }); });
  await p.evaluate(() => _routeToPage('host/checkin/QQ7MNP'));
  await p.waitForTimeout(250);
  s = await p.evaluate(() => ({
    call: window.__apiCalls.filter(c => c.action === 'checkin').pop(),
    txt: document.getElementById('host-container').textContent,
  }));
  chk('QR 딥링크: checkin 호출 + 좌석 단위 성공 패널(N번 티켓·입장 현황)', s.call && s.call.code === 'QQ7MNP'
    && s.txt.includes('입장 확인') && s.txt.includes('홍관객 · 1번 티켓') && s.txt.includes('이 예매 입장 1/2'), s.txt.slice(0, 80));
  chk('성공 패널: 명단/대시보드 버튼', s.txt.includes('예매자 명단') && s.txt.includes('대시보드'));

  await p.evaluate(() => { window.__apiQueue.push({ ok: false, error: 'not_confirmed', message: '입금 확인이 안 된 티켓입니다.', ticket: { id: 't2', code: 'RR8PQS', buyer_name: '미입금', qty: 1, event_id: '11111111-1111-4111-8111-111111111111', event_title: 'x' } }); });
  await p.evaluate(() => hostDoCheckin('RR8PQS'));
  await p.waitForTimeout(200);
  s = await p.evaluate(() => document.getElementById('host-container').textContent);
  chk('미확인 티켓: 경고 패널 + [입금 확인 후 바로 체크인]', s.includes('입금 미확인 티켓') && s.includes('입금 확인 후 바로 체크인'));

  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, ticket: { id: 't2', status: 'confirmed' } });   // confirm_payment
    window.__apiQueue.push({ ok: true, ticket: { id: 't2', code: 'RR8PQS', buyer_name: '미입금', qty: 1, event_id: '11111111-1111-4111-8111-111111111111', event_title: 'x', checked_in_at: 'now' } }); // checkin 재시도
  });
  await p.click('button:has-text("입금 확인 후 바로 체크인")');
  await p.waitForTimeout(250);
  s = await p.evaluate(() => ({
    seq: window.__apiCalls.slice(-2).map(c => c.action).join(','),
    ok: document.getElementById('host-container').textContent.includes('입장 확인'),
  }));
  chk('연속 처리: confirm_payment→checkin → 성공 패널', s.seq === 'confirm_payment,checkin' && s.ok, s.seq);

  // ── 7. 비로그인 QR 딥링크 → 로그인 유도 + 로그인 후 자동 체크인
  await p.evaluate(() => {
    window.__kakaoToken = null; _hostState.token = null;
    _routeToPage('host/checkin/TT2WXY');
  });
  await p.waitForTimeout(200);
  s = await p.evaluate(() => document.getElementById('host-container').textContent);
  chk('비로그인 딥링크: 체크인용 로그인 안내', s.includes('체크인을 하려면 호스트 로그인이 필요합니다'));
  await p.evaluate(() => {
    // 보류 체크인은 host_me를 건너뛰고 곧장 checkin (문 앞 왕복 절약)
    window.__apiQueue.push({ ok: true, ticket: { id: 't3', code: 'TT2WXY', buyer_name: '늦은관객', qty: 1, event_id: '11111111-1111-4111-8111-111111111111', event_title: 'x', checked_in_at: 'now' } }); // checkin
  });
  await p.click('button:has-text("카카오로 시작하기")');
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({
    last: window.__apiCalls.slice(-1)[0],
    ok: document.getElementById('host-container').textContent.includes('늦은관객'),
  }));
  chk('로그인 후 보류 체크인 자동 이어감', s.last.action === 'checkin' && s.last.code === 'TT2WXY' && s.ok);

  // ── 7b. 팀 관리 탭: 멤버 목록 + 초대 코드 생성
  await p.evaluate(() => {
    window.__kakaoToken = 'tok-123'; _hostState.token = 'tok-123';
    _hostState.teams = [{ id: 'h1', name: '밴드 스컬', bio: '소개', my_role: 'owner' }];
    _hostState.curTeamId = 'h1'; _hostState.isAdmin = false;
    window.__apiQueue.push({ ok: true, members: [
      { kakao_id: '777', name: '카카오닉', role: 'owner' },
      { kakao_id: '888', name: '기타리스트', role: 'member' },
    ], my_role: 'owner', my_kakao_id: '777' });
    renderTeamManage('h1');
  });
  await p.waitForTimeout(200);
  s = await p.evaluate(() => ({
    txt: document.getElementById('host-container').textContent,
    activeTab: document.querySelector('#host-container .cm-seg button.on')?.textContent.trim(),
  }));
  chk('팀 관리 탭: 멤버 목록 + 역할 배지 (초대 코드 입력은 공연 관리 탭으로 이동)', s.activeTab === '팀 관리'
    && s.txt.includes('카카오닉') && s.txt.includes('팀 소유자') && s.txt.includes('기타리스트')
    && s.txt.includes('공동호스트') && s.txt.includes('내보내기') && !s.txt.includes('초대 코드 입력'), s.activeTab);
  s = s.txt;
  await p.evaluate(() => { window.__shared = null;
    window.__apiQueue.push({ ok: true, token: 'HJ3KMP', expires_at: new Date(Date.now() + 7 * 86400e3).toISOString() }); });
  await p.click('button:has-text("공동호스트 초대 코드 만들기")');
  await p.waitForTimeout(200);
  s = await p.evaluate(() => ({ box: document.getElementById('inviteLinkBox').textContent,
    call: window.__apiCalls.filter(c => c.action === 'create_invite').pop(), shared: window.__shared }));
  chk('초대: create_invite → 6자리 코드 박스(즉시 공유 없음)', s.call && s.call.host_id === 'h1'
    && s.box.includes('HJ3KMP') && s.box.includes('초대 코드 입력') && !s.shared, s.box.slice(0, 40));
  await p.click('#inviteLinkBox-share');
  await p.waitForTimeout(150);
  s = await p.evaluate(() => window.__shared);
  chk('초대: [카카오톡 공유] → ?hostjoin= 코드 링크(해시 잘림 회피)', s && s.link.webUrl.includes('?hostjoin=HJ3KMP')
    && String(s.text).includes('HJ3KMP'), s && s.link.webUrl);

  // ── 7c. 초대 수락 딥링크 → 새 팀 합류 → 팀 관리 탭 랜딩
  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, team: { id: 'h2', name: '어쿠스틱 팀' } });      // accept_invite
    window.__apiQueue.push({ ok: true, teams: [
      { id: 'h1', name: '밴드 스컬', my_role: 'owner' },
      { id: 'h2', name: '어쿠스틱 팀', my_role: 'member' }], is_admin: false });         // host_me
    window.__apiQueue.push({ ok: true, members: [
      { kakao_id: '999', name: '팀장', role: 'owner' },
      { kakao_id: '777', name: '카카오닉', role: 'member' }], my_role: 'member', my_kakao_id: '777' }); // list_members (팀 탭)
    _routeToPage('host/join/CDEFGH');
  });
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({
    acc: window.__apiCalls.filter(c => c.action === 'accept_invite').pop(),
    mem: window.__apiCalls.filter(c => c.action === 'list_members').pop(),
    dash: document.getElementById('host-container').textContent,
    selVal: (document.querySelector('#host-container select') || {}).value,
  }));
  chk('초대 수락: accept_invite → 팀 탭 랜딩(합류 팀 선택 + 멤버 표시)', s.acc && s.acc.token === 'CDEFGH'
    && s.mem.host_id === 'h2' && s.selVal === 'h2' && s.dash.includes('어쿠스틱 팀') && s.dash.includes('밴드 스컬')
    && s.dash.includes('팀장') && s.dash.includes('공동호스트'), s.selVal);

  // ── 7c2. 공연 관리팀(연합) — 명단 화면 관리팀 행 + 팀 초대 공유
  await p.evaluate(() => {
    _hostState.attEvent = { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락', capacity: 50, host_name: '밴드 스컬' };
    _hostState.attendees = [];
    _hostState.attCoTeams = [{ id: 'h9', name: '재즈 콜렉티브', logo_url: null }];
    _hostState.attIsHostTeam = true;
    _hostState.curEventId = '11111111-1111-4111-8111-111111111111';
    _renderAttendeeList();
  });
  s = await p.evaluate(() => document.getElementById('host-container').textContent);
  chk('명단: 관리팀 행(주최+공동팀 ✕)과 [+ 팀 초대]', s.includes('주최 · 밴드 스컬') && s.includes('재즈 콜렉티브') && s.includes('✕') && s.includes('+ 팀 초대'));
  await p.evaluate(() => { window.__shared = null;
    window.__apiQueue.push({ ok: true, token: 'AA23BB', expires_at: new Date(Date.now() + 7 * 86400e3).toISOString(), event: { id: '11111111-1111-4111-8111-111111111111', title: '한여름 밤의 락' } }); });
  await p.click('button:has-text("+ 팀 초대")');
  await p.waitForTimeout(200);
  s = await p.evaluate(() => ({ box: document.getElementById('coInviteBox').textContent,
    call: window.__apiCalls.filter(c => c.action === 'create_event_invite').pop(), shared: window.__shared }));
  chk('팀 초대: create_event_invite → 코드 박스(즉시 공유 없음)', s.call && s.call.event_id === '11111111-1111-4111-8111-111111111111'
    && s.box.includes('AA23BB') && !s.shared, s.box.slice(0, 40));
  await p.click('#coInviteBox-share');
  await p.waitForTimeout(150);
  s = await p.evaluate(() => window.__shared);
  chk('팀 초대: [카카오톡 공유] → ?eventjoin= 코드 링크', s && s.link.webUrl.includes('?eventjoin=AA23BB'), s && s.link.webUrl);

  // ── 7c3. 공연 관리팀 초대 수락 — 팀 선택 → 팀 단위 합류
  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, teams: [{ id: 'h1', name: '밴드 스컬', my_role: 'owner' }], is_admin: false }); // host_me
    window.__apiQueue.push({ ok: true, event: { id: 'e9', title: '연합공연', starts_at: new Date(Date.now() + 5 * 86400e3).toISOString(), host_name: '주최팀B' } }); // event_invite_info
    _routeToPage('host/eventjoin/BB7XYZ');
  });
  await p.waitForTimeout(350);
  s = await p.evaluate(() => ({
    txt: document.getElementById('host-container').textContent,
    sel: !!document.getElementById('ejTeamSel'),
  }));
  chk('팀 초대 수락 화면: 공연 정보 + 팀 선택 셀렉트', s.sel && s.txt.includes('연합공연') && s.txt.includes('주최팀B') && s.txt.includes('어느 팀으로'), s.txt.slice(0, 80));
  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, event: { id: 'e9', title: '연합공연' } });   // accept_event_invite
    window.__apiQueue.push({ ok: true, teams: [{ id: 'h1', name: '밴드 스컬', my_role: 'owner' }], is_admin: false }); // host_me
    window.__apiQueue.push({ ok: true, is_admin: false, events: [] });               // my_events
  });
  await p.click('button:has-text("이 팀으로 공연 관리에 참여하기")');
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ acc: window.__apiCalls.filter(c => c.action === 'accept_event_invite').pop() }));
  chk('팀 초대 수락: accept_event_invite(token+host_id)', s.acc && s.acc.token === 'BB7XYZ' && s.acc.host_id === 'h1');

  // ── 7c4. 초대 코드 직접 입력 — 형식 검증 → lookup_invite → 팀 합류
  await p.evaluate(() => renderInviteCodeEntry());
  await p.fill('#inviteCodeInput', 'AB1');
  await p.click('button:has-text("확인")');
  await p.waitForTimeout(100);
  s = await p.evaluate(() => ({
    err: document.getElementById('inviteCodeResult').textContent,
    noCall: !window.__apiCalls.some(c => c.action === 'lookup_invite'),
  }));
  chk('코드 입력: 형식 오류 인라인 표시 + API 미호출', s.err.includes('6자리') && s.noCall, s.err);
  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, type: 'team', team: { id: 'h3', name: '코드팀' } });   // lookup_invite
    window.__apiQueue.push({ ok: true, team: { id: 'h3', name: '코드팀' } });                  // accept_invite (confirm은 dialog 자동 수락)
    window.__apiQueue.push({ ok: true, teams: [
      { id: 'h1', name: '밴드 스컬', my_role: 'owner' },
      { id: 'h3', name: '코드팀', my_role: 'member' }], is_admin: false });                     // host_me
    window.__apiQueue.push({ ok: true, members: [
      { kakao_id: '777', name: '카카오닉', role: 'member' }], my_role: 'member', my_kakao_id: '777' }); // list_members (팀 탭 랜딩)
  });
  await p.fill('#inviteCodeInput', 'gh3kmp');   // 소문자 입력 → 대문자 정규화 확인
  await p.click('button:has-text("확인")');
  await p.waitForTimeout(350);
  s = await p.evaluate(() => ({
    lk: window.__apiCalls.filter(c => c.action === 'lookup_invite').pop(),
    acc: window.__apiCalls.filter(c => c.action === 'accept_invite').pop(),
    dash: document.getElementById('host-container').textContent,
  }));
  chk('코드 입력: lookup_invite(대문자 정규화) → 팀 합류 → 팀 탭', s.lk && s.lk.token === 'GH3KMP'
    && s.acc && s.acc.token === 'GH3KMP' && s.dash.includes('코드팀'));

  // ── 7d. 예매자 명단 CSV 다운로드 — 티켓 1장 = 1행, 질문별 칸 분리
  s = await p.evaluate(async () => {
    HTMLAnchorElement.prototype.click = function () { window.__dl = { href: this.href, name: this.download }; };
    window.__csvBlob = null;
    URL.createObjectURL = (b) => { window.__csvBlob = b; return 'blob:mock'; };
    _hostState.attEvent = { title: '한여름 밤의 락', capacity: 50, booking_questions: [{ q: '어떤 팀?', required: true }] };
    _hostState.attendees = [
      { buyer_name: '홍길동', buyer_phone: '01012345678', qty: 2, code: 'AB3XKP', status: 'confirmed', checked_in_at: 'x', created_at: new Date().toISOString(),
        answer: JSON.stringify([{ q: '어떤 팀?', a: '스컬' }]),
        seats: [{ code: 'AB3XKP', seat_no: 1, checked_in_at: new Date().toISOString() }, { code: 'ZZ9PQR', seat_no: 2, checked_in_at: null }] },
      { buyer_name: '김"인용', buyer_phone: '01099998888', qty: 1, code: 'CC7MNP', status: 'pending_payment', checked_in_at: null, created_at: new Date().toISOString(),
        answer: '옛날 평문 답변' },
    ];
    downloadAttendeesCSV();
    const text = window.__csvBlob ? await window.__csvBlob.text() : '';
    return { name: window.__dl && window.__dl.name, text,
      type: window.__csvBlob && window.__csvBlob.type,
      trs: (text.match(/<tr/g) || []).length };
  });
  chk('엑셀: .xls(ms-excel) + 제목·요약·헤더 스타일', s.name && s.name.startsWith('예매자_한여름 밤의 락')
    && s.name.endsWith('.xls') && String(s.type).includes('ms-excel') && s.text.includes('예매자 명단')
    && s.text.includes('예매 3/50석') && s.text.includes('background:#1F2937'), s.name);
  chk('엑셀: 전화 하이픈 + 따옴표 이스케이프 + 상태 한글', s.text.includes('010-1234-5678')
    && s.text.includes('김&quot;인용') && s.text.includes('입금대기'));
  chk('엑셀: 티켓 1장 = 1행(제목3+헤더1+데이터3) + 좌석별 상태 색', s.trs === 7 && s.text.includes('ZZ9PQR')
    && s.text.includes('입장 완료') && s.text.includes('background:#DBEAFE'), `${s.trs}tr`);
  chk('엑셀: 질문별 칸 + 기타 답변(구형 평문)', s.text.includes('어떤 팀?') && s.text.includes('스컬')
    && s.text.includes('기타 답변') && s.text.includes('옛날 평문 답변'));

  // ── 7e. QR 이미지 저장 (PNG dataURL)
  s = await p.evaluate(() => {
    window.__dl = null;
    downloadTicketQR('AB3XKP');
    return window.__dl;
  });
  chk('QR 저장: PNG dataURL + 파일명', s && s.href.startsWith('data:image/png') && s.name === 'ticket-AB3XKP.png');

  // ── 8. 티켓 화면 QR 렌더 (vendor 라이브러리 실로드)
  s = await p.evaluate(() => {
    _showsState.ticket = { code: 'AB3XKP', buyer_name: '홍길동', buyer_phone: '01012345678', qty: 1, status: 'confirmed', checked_in_at: null };
    _showsState.tEvent = { title: '공연', host_name: 'x', venue: '게더', starts_at: new Date(Date.now() + 86400e3).toISOString(), price: 0 };
    showShowsSection(); // 화면 전환용
    document.getElementById('shows-container').innerHTML = '<div id="ticketQrSlot"></div>';
    renderTicketQR(document.getElementById('ticketQrSlot'), 'AB3XKP');
    const svg = document.querySelector('#ticketQrSlot .qr-frame svg');
    return { hasSvg: !!svg, lib: typeof qrcode !== 'undefined' };
  });
  chk('QR: vendor 라이브러리 로드 + SVG 생성', s.lib && s.hasSvg);

  // ── 9. ?hostjoin= 쿼리 진입(카카오톡 공유 경유) — 포털이 아니라 호스트 존으로
  const p2 = await br.newPage({ viewport: { width: 420, height: 900 } });
  await p2.route('**://**', async r => {
    const u = new URL(r.request().url());
    return u.hostname === '127.0.0.1' ? r.continue() : r.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
  });
  await p2.goto('http://127.0.0.1:8765/index.html?hostjoin=efghjk', { waitUntil: 'domcontentloaded' }); // 소문자 → 대문자 정규화
  await p2.waitForTimeout(1800);
  s = await p2.evaluate(() => ({
    hostShown: !document.getElementById('host-page').classList.contains('hidden'),
    portalHidden: document.getElementById('portal-page').classList.contains('hidden'),
    notice: document.getElementById('host-container').textContent.includes('초대를 받았습니다'),
    cleanUrl: !location.search,
    loadingGone: !document.getElementById('portalLoadingScreen'),
  }));
  chk('?hostjoin 진입: 포털 대신 호스트 존 + 초대 안내 + URL 정리 + 로딩 해제',
    s.hostShown && s.portalHidden && s.notice && s.cleanUrl && s.loadingGone, JSON.stringify(s));
  await p2.close();

  { // 홍보용 QR · 초대/할인 코드 관리(2026-12-31)
    const EID = '11111111-1111-4111-8111-111111111111';
    let t = await p.evaluate((EID) => { _hostState.events = [{ id: EID, title: '한여름 밤의 락', status: 'published' }]; hostShowQr(EID);
      const b = document.getElementById('hostShowQrBox'); return { svg: !!(b && b.querySelector('svg')), url: (document.getElementById('hostShowQrUrl') || {}).textContent || '', txt: b ? b.textContent : '' }; }, EID);
    chk('홍보용 QR: 공연 페이지 주소(/show/<id>) QR + 이미지 저장·주소 복사', t.svg && t.url.endsWith('/show/' + EID) && t.txt.includes('이미지 저장') && t.txt.includes('주소 복사') && t.txt.includes('티켓 QR 과는 다른'), JSON.stringify(t).slice(0, 200));
    if (process.env.SHOT_DIR) await p.screenshot({ path: require('path').join(process.env.SHOT_DIR, 'host-show-qr.png') });
    t = await p.evaluate((EID) => { gtSheetClose();
      _hostState.curEventId = EID; _hostState.attEvent = { id: EID, title: '한여름 밤의 락', capacity: 50, price: 15000, host_name: '밴드 스컬' };
      _hostState.attendees = [{ id: 't1', code: 'ABCDEF', buyer_name: '김관객', buyer_phone: '01011112222', qty: 2, status: 'confirmed', type_name: '일반', unit_price: 7500, promo_code: 'HALF50', seats: [], created_at: new Date().toISOString() }];
      _hostState.promos = [{ id: 'p1', code: 'HALF50', kind: 'percent', value: 50, label: '50% 할인', used: 2, max_uses: 5 }]; _hostState.promoNotReady = false; _hostState.promoOpen = true;
      _renderAttendeeList();
      const box = document.getElementById('hostPromoBox'), card = document.querySelector('#host-container .host-card');
      return { box: box ? box.textContent.replace(/\s+/g, ' ') : '', card: card ? card.textContent.replace(/\s+/g, ' ') : '' }; }, EID);
    chk('예매자 관리: 예매 줄에 종류·코드·금액(2매 · ₩15,000) + 코드 상자(HALF50 · 50% 할인 · 2매 사용 / 5매)', t.card.includes('일반') && t.card.includes('코드 HALF50') && t.card.includes('₩15,000')
      && t.box.includes('HALF50') && t.box.includes('50% 할인') && t.box.includes('2매 사용 / 5매') && t.box.includes('코드 만들기'), JSON.stringify(t).slice(0, 300));
    await p.evaluate(async (EID) => { const set = (id, v) => { document.getElementById(id).value = v; }; set('promoKind', 'percent'); set('promoValue', '30'); set('promoCode', 'friend30'); set('promoMax', '10');
      window.__apiQueue.length = 0; window.__apiQueue.push({ ok: true, promo: { id: 'p2', code: 'FRIEND30', kind: 'percent', value: 30, label: '30% 할인', used: 0, max_uses: 10 } });
      await hostPromoCreate(EID); }, EID);
    await p.waitForTimeout(200);
    t = await p.evaluate(() => ({ sent: window.__apiCalls.filter(c => c.action === 'create_promo').pop(), rows: document.querySelectorAll('#hostPromoList .host-promo-row').length, open: document.getElementById('hostPromoBox').open }));
    chk('코드 만들기: 방식·값·코드·매수를 보내고 목록에 한 줄 추가(상자는 열린 채)', t.sent && t.sent.kind === 'percent' && t.sent.value === 30 && t.sent.code === 'friend30' && String(t.sent.max_uses) === '10' && t.rows === 2 && t.open, JSON.stringify(t));
    if (process.env.SHOT_DIR) { await p.evaluate(() => document.getElementById('hostPromoBox').scrollIntoView()); await p.screenshot({ path: require('path').join(process.env.SHOT_DIR, 'host-promo.png') }); }
  }
  chk('pageerror 없음', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  await br.close();
  process.exit(fail ? 1 : 0);
})();
