// 공연 예매 공개 존 UI 스모크 + 라우팅 회귀 테스트
// 실행: (repo 루트 서빙) python3 -m http.server 8765 & node tests/ui-shows.js
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const chk = (l, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${l}${x ? '  [' + x + ']' : ''}`); c ? pass++ : fail++; };

const EV1 = '11111111-1111-4111-8111-111111111111'; // 유료·잔여 3석
const EV2 = '22222222-2222-4222-8222-222222222222'; // 무료·여유
const EV3 = '33333333-3333-4333-8333-333333333333'; // 매진
const FUTURE = (d) => new Date(Date.now() + d * 86400e3).toISOString();
const PAST = new Date(Date.now() - 5 * 86400e3).toISOString();

(async () => {
  const br = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const p = await br.newPage({ viewport: { width: 420, height: 900 }, deviceScaleFactor: 2 });
  await p.route('**://**', async r => {
    const u = new URL(r.request().url());
    return u.hostname === '127.0.0.1' ? r.continue() : r.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
  });
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept());
  await p.goto('http://127.0.0.1:8765/index.html', { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1500);

  await p.evaluate(({ EV1, EV2, EV3, F7, F14, PAST }) => {
    document.getElementById('portalLoadingScreen')?.remove();
    document.getElementById('bgm-player')?.remove();
    applyTheme('light');
    const TABLES = {
      event_host_profiles: [
        { id: 'h1', name: '밴드 스컬', bio: '신촌에서 활동하는 5인조 밴드', sns: 'instagram.com/bandskull' },
      ],
      events: [
        { id: EV1, host_id: 'h1', host_name: '밴드 스컬', title: '한여름 밤의 락', description: '신촌 최고의 밴드\n라인업 공개', poster_url: '', venue: '게더 올 어라운드', venue_address: '서울 서대문구 신촌로 1\n2층 초록 문으로 입장', venue_lat: 37.5559, venue_lng: 126.9368, starts_at: F7, capacity: 40, price: 15000, bank_info: '토스뱅크 1002-1111-2222 김호스트', max_per_booking: 4, status: 'published', booking_questions: [{ q: '어떤 팀을 보러 오시나요?', required: true }, { q: '동행인이 있나요?', required: false }] },
        { id: EV2, host_id: 'h1', host_name: '어쿠스틱 팀', title: '무료 어쿠스틱 나잇', description: '', poster_url: '', venue: '게더 올 어라운드', starts_at: F14, capacity: 30, price: 0, bank_info: null, max_per_booking: 2, status: 'published' },
        { id: EV3, host_id: 'h2', host_name: '재즈 콜렉티브', title: '재즈의 밤 (매진)', description: '', poster_url: '', venue: '게더', starts_at: F7, capacity: 20, price: 10000, bank_info: 'x', max_per_booking: 4, status: 'published' },
        { id: '44444444-4444-4444-8444-444444444444', host_id: 'h2', host_name: '지난팀', title: '지난 공연', description: '', poster_url: '', venue: '게더', starts_at: PAST, capacity: 20, price: 0, bank_info: null, max_per_booking: 4, status: 'published' },
      ],
      wappen_projects: [ // 공연에 연결된 포스터 꾸미기 프로젝트(2026-10-20) — 상세 아래 카드
        { id: 'p1', title: '한여름 포스터', event_id: EV1, status: 'active', thumb_url: '', base_image_url: '', works_count: 3, author_name: '길동' },
      ],
      event_seats: [
        { event_id: EV1, capacity: 40, taken: 37 },
        { event_id: EV2, capacity: 30, taken: 4 },
        { event_id: EV3, capacity: 20, taken: 20 },
      ],
    };
    const mk = (t) => {
      let single = false, idFilter = null;
      const h = new Proxy(function () {}, {
        get(_, k) {
          if (k === 'then') return (res) => {
            let d = TABLES[t] || [];
            if (idFilter) d = d.filter(r => r.id === idFilter || r.event_id === idFilter);
            res({ data: single ? (d[0] ?? null) : d, error: null });
          };
          if (k === 'maybeSingle' || k === 'single') return () => { single = true; return h; };
          if (k === 'eq') return (col, val) => { idFilter = val; return h; };
          return () => h;
        },
        apply() { return h; },
      });
      return h;
    };
    supabaseClient = { from: t => mk(t), channel: () => ({ on: () => ({ subscribe: () => {} }) }), removeChannel: () => {} };
    // /event-api 목: 큐에 넣은 응답을 순서대로 반환
    window.__apiCalls = []; window.__apiQueue = [];
    const realFetch = window.fetch.bind(window);
    window.fetch = (url, opts) => {
      if (String(url) === '/event-api') {
        window.__apiCalls.push(JSON.parse(opts.body));
        const resp = window.__apiQueue.shift() || { ok: false, error: 'no-mock', message: 'no mock' };
        return Promise.resolve(new Response(JSON.stringify(resp), { status: 200 }));
      }
      return realFetch(url, opts);
    };
  }, { EV1, EV2, EV3, F7: FUTURE(7), F14: FUTURE(14), PAST });

  // ── 1. 포털 버튼 → 목록
  await p.click('button.portal-tile:has-text("공연 예매")');
  await p.waitForTimeout(400);
  let s = await p.evaluate(() => ({
    pageShown: !document.getElementById('shows-page').classList.contains('hidden'),
    others: ['portal-page', 'performance-booking-page'].filter(id => !document.getElementById(id).classList.contains('hidden')),
    cards: document.querySelectorAll('#shows-container .show-card').length,
    grid: !!document.querySelector('#showsListBody .show-grid'),
    text: document.getElementById('shows-container').textContent,
    tabs: [...document.querySelectorAll('#showsListTabs .cm-seg button')].map(b => b.textContent.trim()).join('|'),
    hash: location.hash,
    hostBtn: [...document.querySelectorAll('#shows-container button')].some(b => b.textContent.trim() === '호스트 센터'), // 알약 탭 아래 한 줄 요약의 링크
    ticketBtn: [...document.querySelectorAll('#shows-page .sec-bar button')].some(b => b.textContent.trim() === '내 티켓 조회'), // 앱 바 알약(2026-10-16)
  }));
  chk('포털 → 공연 예매: 화면 전환 + 해시', s.pageShown && s.others.length === 0 && s.hash === '#shows');
  chk('목록: 다가오는 탭 3카드 (2열 그리드)', s.cards === 3 && s.grid, `${s.cards}개`);
  chk('홍보 배너: 공연 목록 맨 위(알약 탭 앞)에 커뮤니티 띠', await p.evaluate(() => { const b = document.getElementById('secPromo-shows'); return !!b && b.nextElementSibling.id === 'showsListTabs' && b.querySelector('.t').textContent.length > 3; }));
  chk('목록: 잔여 3석/매진/무료 배지', s.text.includes('잔여 3석') && s.text.includes('매진') && s.text.includes('무료') && s.text.includes('₩15,000'));
  chk('목록: 다가오는/지난 알약 탭(수) + 앱 바 [내 티켓 조회] + 호스트 센터 링크', s.tabs === '다가오는 공연3|지난 공연1' && s.hostBtn && s.ticketBtn, s.tabs);

  // ── 1a. 지난 공연 탭 전환 ↔ 복귀
  await p.click('#showsListTabs button:has-text("지난 공연")');
  await p.waitForTimeout(150);
  s = await p.evaluate(() => ({
    cards: document.querySelectorAll('#showsListBody .show-card').length,
    text: document.getElementById('showsListBody').textContent,
    active: document.querySelector('#showsListTabs .cm-seg button.on')?.textContent.trim(),
  }));
  chk('지난 공연 탭: 1카드(지난팀) + 활성 탭 표시', s.cards === 1 && s.text.includes('지난팀') && s.active === '지난 공연1', s.active);
  await p.click('#showsListTabs button:has-text("다가오는 공연")');
  await p.waitForTimeout(150);
  s = await p.evaluate(() => document.querySelectorAll('#showsListBody .show-card').length);
  chk('다가오는 탭 복귀: 3카드', s === 3, `${s}개`);

  // ── 1b. 목록 검색: 제목/팀/장소 부분일치 + 입력 포커스 유지(본문만 재렌더)
  await p.fill('#showSearch', '재즈');
  await p.waitForTimeout(150);
  s = await p.evaluate(() => ({
    cards: document.querySelectorAll('#showsListBody .show-card').length,
    text: document.getElementById('showsListBody').textContent,
    focus: document.activeElement && document.activeElement.id,
  }));
  chk('목록 검색: "재즈" → 1건(팀·제목 일치) + 포커스 유지', s.cards === 1 && s.text.includes('재즈의 밤') && s.focus === 'showSearch', `${s.cards}개·${s.focus}`);
  await p.fill('#showSearch', 'zzz없는공연');
  await p.waitForTimeout(150);
  s = await p.evaluate(() => ({
    cards: document.querySelectorAll('#showsListBody .show-card').length,
    empty: document.getElementById('showsListBody').textContent.includes('검색 결과가 없습니다'),
  }));
  chk('목록 검색: 결과 없음 안내', s.cards === 0 && s.empty);
  await p.fill('#showSearch', '');
  await p.waitForTimeout(150);
  s = await p.evaluate(() => document.querySelectorAll('#showsListBody .show-card').length);
  chk('목록 검색: 지우면 현재 탭 전체 복원(3카드)', s === 3, `${s}개`);

  // ── 1c. 공연이 적을 때(2026-12-31): 다가오는 공연 2개 이하면 큰 카드 + 지난 공연 줄 + 호스트 안내
  s = await p.evaluate(() => { const b = document.getElementById('showsListBody'); return { strip: b.querySelectorAll('.sx-past .cm-past-it').length, cta: !!b.querySelector('.sx-host-cta button'), big: b.querySelectorAll('.sx-big').length }; });
  chk('목록(3개): 격자 그대로 + 아래에 지난 공연 줄(1) · 호스트 안내', s.big === 0 && s.strip === 1 && s.cta, JSON.stringify(s));
  s = await p.evaluate((EV3) => { window.__ev3 = _showsState.events.find(e => e.id === EV3); _showsState.events = _showsState.events.filter(e => e.id !== EV3); _renderShowsTabs(); _renderShowsListBody();
    const b = document.getElementById('showsListBody'); return { big: b.querySelectorAll('.sx-bigs.n2 .sx-big').length, grid: !!b.querySelector('.show-grid'), txt: b.textContent, sub: document.getElementById('showsSubCount').textContent,
      book: [...b.querySelectorAll('.sx-big .gaa-btn-primary')].map(x => x.textContent.trim()).join('|'), over: document.documentElement.scrollWidth > innerWidth + 1 }; }, EV3);
  chk('목록(2개): 큰 카드 2장(격자 없음) · 일시·팀·소개·가격 · [예매하기] 2개 · 요약 「다음 공연 D-7」 · 가로 넘침 없음', s.big === 2 && !s.grid && s.txt.includes('한여름 밤의 락') && s.txt.includes('밴드 스컬') && s.txt.includes('신촌 최고의 밴드') && s.txt.includes('₩15,000') && s.book === '예매하기|예매하기' && /다음 공연 D-7/.test(s.sub) && !s.over, JSON.stringify({ ...s, txt: s.txt.slice(0, 60) }));
  if (process.env.SHOT_DIR) await p.screenshot({ path: require('path').join(process.env.SHOT_DIR, 'shows-big.png'), fullPage: true });
  await p.click('#showsListBody .sx-big .gaa-btn-primary >> nth=0'); await p.waitForTimeout(700);
  s = await p.evaluate(() => ({ hash: location.hash, sheet: !!document.querySelector('#bookSheetWrap.on') || (document.getElementById('bookSheetWrap') && !document.getElementById('bookSheetWrap').classList.contains('hidden')) }));
  chk('큰 카드 [예매하기]: 상세가 열리고 예매 시트까지', /#shows\//.test(s.hash) && s.sheet, JSON.stringify(s));
  await p.evaluate(() => { closeBookingSheet(); }); await p.goBack(); await p.waitForTimeout(500);
  s = await p.evaluate(() => { _showsState.events = _showsState.events.filter(e => new Date(e.starts_at) <= new Date()); _renderShowsTabs(); _renderShowsListBody(); const b = document.getElementById('showsListBody'); return { slim: !!b.querySelector('.cm-empty.slim'), strip: b.querySelectorAll('.sx-past .cm-past-it').length, cta: !!b.querySelector('.sx-host-cta'), sub: document.getElementById('showsSubCount').textContent }; });
  chk('목록(0개·지난 공연 있음): 짧은 안내 + 지난 공연 줄 + 호스트 안내', s.slim && s.strip === 1 && s.cta && /지난 공연 1개/.test(s.sub), JSON.stringify(s));
  await p.evaluate(() => renderShowsList()); await p.waitForTimeout(500);
  s = await p.evaluate(() => document.querySelectorAll('#showsListBody .show-grid .show-card').length);
  chk('목록 다시 불러오기: 3카드 격자 복원', s === 3, `${s}개`);

  // ── 2. 상세 진입 (pushState) + 뒤로가기 복귀
  const lenBefore = await p.evaluate(() => history.length);
  await p.click(`#shows-container .show-card >> nth=0`);
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({
    hash: location.hash, title: document.getElementById('shows-container').textContent.includes('한여름 밤의 락'),
    form: !!document.getElementById('showName'), bank: document.getElementById('shows-container').textContent.includes('계좌이체 예매'),
    cta: !!document.getElementById('showBookOpenBtn'),
    sheetClosed: document.getElementById('bookSheetWrap')?.classList.contains('hidden'),
    desc: document.getElementById('shows-container').innerHTML.includes('신촌 최고의 밴드<br>라인업 공개'),
    descBox: !!document.querySelector('#shows-container .docs-card-content'),
    bio: document.getElementById('shows-container').textContent.includes('신촌에서 활동하는 5인조 밴드'),
    sns: document.querySelector('#shows-container a[href="https://instagram.com/bandskull"]')?.rel,
    mapDiv: !!document.getElementById('showMap'),
    mapLink: document.querySelector('#shows-container a[href^="https://map.kakao.com/link/map/"]')?.href || '',
    addr: document.getElementById('shows-container').textContent.includes('서울 서대문구 신촌로 1'),
  }));
  chk('상세: 해시 #shows/{id} + 예매 CTA(시트는 닫힘) + 계좌 안내 + 소개 서식', s.hash === '#shows/' + EV1 && s.title && s.form && s.bank && s.desc && s.descBox && s.cta && s.sheetClosed);
  chk('상세: 팀 소개 + SNS 링크(https 보정·noopener)', s.bio && s.sns === 'noopener');
  chk('상세: 지도 영역 + 카카오맵 링크 + 주소', s.mapDiv && s.mapLink.includes('37.5559') && s.addr, s.mapLink.slice(0, 60));
  { // 상세 다듬기(2026-12-31)
    const d = await p.evaluate(() => { const c = document.getElementById('shows-container'), bar = document.getElementById('showSticky'), q = sel => c.querySelector(sel);
      const keys = [...c.querySelectorAll('.cm-rows .k')].map(x => x.textContent.trim());
      return { keys, place: !!q('.cm-place'), hostCard: !!q('.sx-host'), acts: [...c.querySelectorAll('.sx-map-acts .gaa-btn')].map(x => x.textContent.trim()).join('|'),
        bar: bar ? bar.querySelector('small').textContent : '', gap: bar ? Math.round(innerHeight - bar.getBoundingClientRect().bottom) : -1,
        small: [...c.querySelectorAll('a, button')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.height < 28; }).length }; });
    chk('상세: 주최 팀 카드가 있으면 「주최」 줄 없음 · 장소 줄이 있으면 제목 아래 장소 생략 · 지도 버튼 2개 · 작은 버튼 없음', d.hostCard && !d.keys.includes('주최') && d.keys.includes('장소') && !d.place && d.acts === '카카오맵에서 보기|주소 복사' && d.small === 0, JSON.stringify(d));
    chk('상세: 예매 바가 화면 바닥에 붙고(틈 0) D-day·잔여석 표시', d.gap === 0 && /D-\d+ · 잔여 3석/.test(d.bar), JSON.stringify({ gap: d.gap, bar: d.bar }));
    const t = await p.evaluate(() => { const ev = _showsState.event; const el = document.getElementById('showDesc'); const old = el.innerHTML;
      el.innerHTML = '<h1>한 줄</h1><h2>공연 안내</h2><p>a</p><h2>공연팀</h2><p>b</p><h2>관람 안내</h2><p>c</p>'; _sxDescToc();
      const toc = [...document.querySelectorAll('#showDescToc button')].map(b => b.textContent).join('|');
      sxPosterOpen('/img/shows/2024-05-18-we-are-gatheo.webp'); const open = !!document.querySelector('#sxPosterBox img') && document.body.classList.contains('sx-lb-open');
      document.getElementById('sxPosterBox').click(); const closed = !document.getElementById('sxPosterBox') && !document.body.classList.contains('sx-lb-open');
      el.innerHTML = old; document.getElementById('showDescToc').hidden = true; return { toc, open, closed }; });
    const g = await p.evaluate(() => { const c = document.getElementById('shows-container'), st = c.querySelector('.sx-stage'), po = c.querySelector('.sx-poster'), w = c.querySelector('.sx-when b');
      return { top: !c.querySelector('.cm-top'), back: !!c.querySelector('.sx-stage-top .sx-glass'), poster: Math.round(po.getBoundingClientRect().height), when: w ? w.textContent : '', emoji: /🎤|🔗/.test(c.textContent), over: document.documentElement.scrollWidth > innerWidth + 1,
        h2: parseFloat(getComputedStyle(c.querySelector('.cm-lower .cm-sec > h2')).fontSize), dh: c.querySelector('.cm-desc h2') ? parseFloat(getComputedStyle(c.querySelector('.cm-desc h2')).fontSize) : 0 }; });
    const tm = await p.evaluate(async (EV1) => {
      const one = { n: document.querySelectorAll('#shows-container .sx-team').length, h: (document.querySelector('#showTeamsSec h2') || {}).textContent, tag: !!document.querySelector('.sx-team.main .sx-team-tag'), sns: (document.querySelector('.sx-team-sns') || {}).textContent };
      const o = supabaseClient.from.bind(supabaseClient), orig = supabaseClient.from;
      supabaseClient.from = (t) => t === 'event_co_hosts_public' ? { select: () => ({ eq: async () => ({ data: [
        { event_id: EV1, host_id: 'h2', name: '코드 퍼플', logo_url: null, bio: '보라색 사운드의 4인조', sns: 'https://instagram.com/code.purple' },
        { event_id: EV1, host_id: 'h3', name: '이름만 팀', logo_url: null } ], error: null }) }) } : o(t);
      await renderShowDetail(EV1); supabaseClient.from = orig;
      const c = document.getElementById('shows-container'), rows = [...c.querySelectorAll('.sx-team')];
      const r = { one, n: rows.length, h: c.querySelector('#showTeamsSec h2').textContent.replace(/\s+/g, ' ').trim(), names: rows.map(x => x.querySelector('b').textContent).join('|'), tags: c.querySelectorAll('.sx-team-tag').length,
        bio2: /보라색 사운드/.test(rows[1].textContent), sns2: (rows[1].querySelector('.sx-team-sns') || {}).textContent, href2: (rows[1].querySelector('.sx-team-sns') || {}).href, bare: !rows[2].querySelector('p') && !rows[2].querySelector('a'),
        host: [...c.querySelectorAll('.cm-rows .k')].some(k => k.textContent === '주최'), over: document.documentElement.scrollWidth > innerWidth + 1 };
      await renderShowDetail(EV1); return r;
    }, EV1);
    chk('상세 참여 팀: 주최 팀만이면 「주최 팀」 카드 · 공동 팀이 있으면 「참여 팀 3」 — 팀마다 이름·소개·SNS(@계정), 주최 표식은 한 팀만, 소개 없는 팀은 이름만',
      tm.one.n === 1 && tm.one.h === '주최 팀' && tm.one.tag && tm.one.sns === '@bandskull' && tm.n === 3 && tm.h === '참여 팀 3' && tm.names === '밴드 스컬|코드 퍼플|이름만 팀' && tm.tags === 1 && tm.bio2 && tm.sns2 === '@code.purple' && tm.href2 === 'https://instagram.com/code.purple' && tm.bare && !tm.host && !tm.over, JSON.stringify(tm));
    chk('상세 디자인: 버튼은 포스터 위에(윗줄 없음) · 포스터는 화면 절반 이하 · 큰 일시 줄(오전/오후) · 이모지 아이콘 없음 · 구역 제목이 소개 속 제목보다 큼 · 가로 넘침 없음',
      g.top && g.back && g.poster > 0 && g.poster < 420 && /\d+월 \d+일 \(.\) (오전|오후) \d+/.test(g.when) && !g.emoji && !g.over && (!g.dh || g.h2 > g.dh), JSON.stringify(g));
    chk('상세: 소개의 큰 제목 3개 이상이면 바로가기 알약 · 포스터 크게 보기 열고 닫기', t.toc === '공연 안내|공연팀|관람 안내' && t.open && t.closed, JSON.stringify(t));
  }
  s = await p.evaluate(() => document.getElementById('shows-container').textContent.includes('2층 초록 문으로 입장'));
  chk('상세: 장소 상세설명 둘째 줄 표시', s === true);
  await p.waitForTimeout(300);
  s = await p.evaluate(() => { const el = document.getElementById('showPosterProjects'); const a = el?.querySelector('a.sx-wp-card'); return { shown: !!el && !el.hidden, href: a?.getAttribute('href'), text: el?.textContent || '' }; });
  chk('상세: 연결된 포스터 꾸미기 프로젝트 카드 → /wappen/#/project/<id>', s.shown && s.href === '/wappen/#/project/p1' && s.text.includes('한여름 포스터') && s.text.includes('작품 3개'), JSON.stringify(s));
  // 공유 버튼 — 경로형 /show/<id> 를 복사(navigator.share 없음 → 클립보드 폴백), 카톡 미리보기용 OG 는 서버 함수가 넣는다
  s = await p.evaluate(async (EV1) => {
    const btn = document.getElementById('showShareBtn');
    let copied = null;
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { copied = t; } }, configurable: true });
    btn.click();
    await new Promise(r => setTimeout(r, 120));
    const toast = document.body.textContent.includes('공연 링크가 복사되었습니다');
    return { has: !!btn && btn.classList.contains('sx-glass') && /공유/.test(btn.textContent), copied, toast };
  }, EV1);
  chk('상세: [공유] 버튼 → /show/<id> 링크 복사 + 토스트', s.has && s.copied === `${new URL(p.url()).origin}/show/${EV1}` && s.toast, JSON.stringify(s));
  await p.goBack();
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ hash: location.hash, list: document.querySelectorAll('#shows-container .show-card').length }));
  chk('뒤로가기: 목록 복귀(pushState 확인)', s.hash === '#shows' && s.list === 3, s.hash);

  // ── 3. 예매 폼 검증 → 성공(유료 → 입금 안내) — [예매하기] CTA로 바텀시트 열고 작성
  await p.evaluate((EV1) => showShowsSection([EV1]), EV1);
  await p.waitForTimeout(200);
  await p.click('#showBookOpenBtn');
  await p.waitForTimeout(150);
  s = await p.evaluate(() => ({
    open: !document.getElementById('bookSheetWrap').classList.contains('hidden'),
    q1: document.getElementById('bookSheetWrap').textContent.includes('어떤 팀을 보러 오시나요? *'),
    q2: document.getElementById('bookSheetWrap').textContent.includes('동행인이 있나요?'),
    inputs: !!document.getElementById('showAnswer-0') && !!document.getElementById('showAnswer-1'),
  }));
  chk('예매하기 CTA → 바텀시트 + 질문 2개(필수 * 표시)', s.open && s.q1 && s.q2 && s.inputs);
  await p.fill('#showAnswer-0', '밴드 스컬이요');
  await p.fill('#showName', '홍길동');
  await p.fill('#showPhone', '010-1234-5678');
  await p.selectOption('#showQty', '2');
  await p.click('#showBookBtn');
  s = await p.evaluate(() => ({ err: document.getElementById('showsBookResult').textContent, calls: window.__apiCalls.length }));
  chk('동의 없이 제출: 인라인 오류 + API 미호출', s.err.includes('개인정보') && s.calls === 0, s.err);
  await p.evaluate((EV1) => {
    window.__apiQueue.push({ ok: true,
      ticket: { id: 't1', event_id: EV1, code: 'AB3XKP', buyer_name: '홍길동', buyer_phone: '01012345678', qty: 2, status: 'pending_payment', checked_in_at: null },
      event: { id: EV1, title: '한여름 밤의 락', host_name: '밴드 스컬', venue: '게더 올 어라운드', starts_at: new Date(Date.now() + 7 * 86400e3).toISOString(), price: 15000, bank_info: '토스뱅크 1002-1111-2222 김호스트' },
      seats: [{ code: 'AB3XKP', seat_no: 1, checked_in_at: null }, { code: 'ZZ9PQR', seat_no: 2, checked_in_at: null }] });
  }, EV1);
  await p.check('#showPrivacyAgree');
  await p.fill('#showAnswer-0', '');
  await p.click('#showBookBtn');
  s = await p.evaluate(() => ({ err: document.getElementById('showsBookResult').textContent, calls: window.__apiCalls.length }));
  chk('필수 질문: 답변 없이 제출 → 인라인 오류 + API 미호출', s.err.includes('답변') && s.calls === 0, s.err);
  await p.fill('#showAnswer-0', '밴드 스컬이요');
  await p.click('#showBookBtn');
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({
    hash: location.hash,
    call: window.__apiCalls[0],
    text: document.getElementById('shows-container').textContent,
    qrs: document.querySelectorAll('#shows-container [id^="ticketQrSlot-"] svg').length,
  }));
  chk('예매 성공: book 호출 payload (+문답 배열)', s.call && s.call.action === 'book' && s.call.event_id === EV1 && s.call.qty === 2
    && s.call.phone === '010-1234-5678' && Array.isArray(s.call.answers)
    && s.call.answers[0].q === '어떤 팀을 보러 오시나요?' && s.call.answers[0].a === '밴드 스컬이요' && s.call.answers[1].a === '',
    JSON.stringify(s.call && s.call.answers));
  chk('티켓 화면: 코드+입금 안내+금액(2매 30,000)', s.hash === '#shows/ticket/AB3XKP' && s.text.includes('AB3XKP') && s.text.includes('입금 안내') && s.text.includes('₩30,000') && s.text.includes('입금 확인 중'));
  chk('티켓 화면: 매수별 QR 2장(좌석 코드 2개 + 전달 안내)', s.qrs === 2 && s.text.includes('ZZ9PQR')
    && s.text.includes('티켓 1') && s.text.includes('한 장씩 전달'), `${s.qrs}개 QR`);
  chk('티켓 화면: 입금자명 안내', s.text.includes('예매자 이름(홍길동)'));

  // ── 3c. 티켓 1장 부분 취소 — 2장 중 2번만 취소
  await p.evaluate(() => {
    window.__apiQueue.push({ ok: true, whole: false,
      ticket: { id: 't1', code: 'AB3XKP', buyer_name: '홍길동', buyer_phone: '01012345678', qty: 1, status: 'pending_payment', checked_in_at: null },
      seats: [{ code: 'AB3XKP', seat_no: 1, checked_in_at: null, cancelled_at: null }, { code: 'ZZ9PQR', seat_no: 2, checked_in_at: null, cancelled_at: 'x' }] });
  });
  s = await p.evaluate(() => document.querySelectorAll('#shows-container button').length && [...document.querySelectorAll('#shows-container button')].filter(b => b.textContent.trim() === '이 티켓만 취소').length);
  chk('티켓 화면: 좌석별 [이 티켓만 취소] 버튼 2개', s === 2, `${s}개`);
  await p.click('#shows-container button:has-text("이 티켓만 취소") >> nth=1');
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({
    call: window.__apiCalls.filter(c => c.action === 'cancel_seat').pop(),
    text: document.getElementById('shows-container').textContent,
    qrs: document.querySelectorAll('#shows-container [id^="ticketQrSlot-"] svg').length,
    amount: document.getElementById('shows-container').textContent.includes('₩15,000'),
  }));
  chk('부분 취소: cancel_seat(그 좌석 코드+전화) → 취소됨 표시 + QR 1장 + 금액 1매분', s.call && s.call.code === 'ZZ9PQR'
    && s.call.phone === '01012345678' && s.text.includes('취소됨') && s.qrs === 1 && s.amount, s.call && s.call.code);

  // ── 4. 예매 취소
  await p.evaluate(() => { window.__apiQueue.push({ ok: true, ticket: { status: 'cancelled', cancelled_at: 'x', cancelled_by: 'buyer' } }); });
  await p.click('button:has-text("예매 취소")');
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({
    call: window.__apiCalls.filter(c => c.action === 'cancel').pop(),
    chip: document.getElementById('shows-container').textContent.includes('취소됨'),
    noCancelBtn: ![...document.querySelectorAll('#shows-container button')].some(b => b.textContent.includes('예매 취소')),
  }));
  chk('취소: cancel 호출(code+phone) + 칩 갱신 + 버튼 제거', s.call && s.call.action === 'cancel' && s.call.code === 'AB3XKP' && s.call.phone === '01012345678' && s.chip && s.noCancelBtn);

  // ── 4b. 티켓 양도(링크 방식, 2026-10-20): 확정 예매 2장 → [양도] → 링크 → [링크 취소] / 받는 사람 #shows/claim/<토큰> → 새 티켓 / 원 예매자 화면의 양도 완료 블록
  const TOKEN = 'ABCDEFGHJKMNPQRSTUVWXYZ2';
  const F7ISO = new Date(Date.now() + 7 * 86400e3).toISOString();
  await p.evaluate(({ EV1, F7ISO }) => {
    window.__apiQueue.push({ ok: true,
      ticket: { id: 't1', event_id: EV1, code: 'AB3XKP', buyer_name: '홍길동', buyer_phone: '01012345678', qty: 2, status: 'confirmed', checked_in_at: null },
      event: { id: EV1, title: '한여름 밤의 락', host_name: '밴드 스컬', venue: '게더 올 어라운드', starts_at: F7ISO, price: 15000, bank_info: 'x' },
      seats: [{ code: 'AB3XKP', seat_no: 1, checked_in_at: null, cancelled_at: null }, { code: 'ZZ9PQR', seat_no: 2, checked_in_at: null, cancelled_at: null }], transfers: [] });
    showShowsSection(['find']);
  }, { EV1, F7ISO });
  await p.fill('#findCode', 'AB3XKP'); await p.fill('#findPhone', '010-1234-5678'); await p.click('#shows-container button:has-text("조회하기")'); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ btns: [...document.querySelectorAll('#shows-container button')].filter(b => b.textContent.trim() === '양도').length, hash: location.hash }));
  chk('확정 예매 티켓 화면: 좌석마다 [양도] 버튼', s.btns === 2 && s.hash === '#shows/ticket/AB3XKP', JSON.stringify(s));
  await p.evaluate((TOKEN) => { const x = new Date(Date.now() + 48 * 3600e3).toISOString(); window.__apiQueue.push({ ok: true, token: TOKEN, expires_at: x, seat_no: 2, transfers: [{ seat_code: 'ZZ9PQR', seat_no: 2, status: 'pending', expires_at: x }] }); }, TOKEN);
  await p.click('#shows-container button:has-text("양도") >> nth=1'); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ sheet: !!document.getElementById('gtSheet'), title: document.querySelector('#gtSheet h3')?.textContent, rules: document.getElementById('transferSheetBody')?.textContent.includes('48시간') }));
  chk('[양도] → 양도 시트(규칙 안내 + [양도 링크 만들기])', s.sheet && s.title === '티켓 양도' && s.rules, JSON.stringify(s));
  await p.click('#transferMakeBtn'); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({
    call: window.__apiCalls.filter(c => c.action === 'create_transfer').pop(), url: document.getElementById('transferUrl')?.textContent,
    pend: document.getElementById('shows-container').textContent.includes('양도 대기 중'),
    cancelBtn: [...document.querySelectorAll('#shows-container button')].some(b => b.textContent.trim() === '링크 취소'),
    tBtns: [...document.querySelectorAll('#shows-container button')].filter(b => b.textContent.trim() === '양도').length,
  }));
  chk('링크 만들기: create_transfer(code·phone·seat_code) → 경로형 /shows/claim/<토큰> 링크(# 없음, 2026-11-05) + 뒤 화면 「양도 대기 중」·[링크 취소], 그 좌석 [양도] 숨김', s.call && s.call.code === 'AB3XKP' && s.call.phone === '01012345678'
    && s.call.seat_code === 'ZZ9PQR' && s.url === `${new URL(p.url()).origin}/shows/claim/${TOKEN}` && s.pend && s.cancelBtn && s.tBtns === 1, JSON.stringify(s));
  await p.evaluate(() => gtSheetClose());
  await p.evaluate(() => { window.__apiQueue.push({ ok: true, transfers: [] }); });
  await p.click('#shows-container button:has-text("링크 취소")'); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ call: window.__apiCalls.filter(c => c.action === 'cancel_transfer').pop(), pend: document.getElementById('shows-container').textContent.includes('양도 대기 중'),
    tBtns: [...document.querySelectorAll('#shows-container button')].filter(b => b.textContent.trim() === '양도').length }));
  chk('[링크 취소] → cancel_transfer → 대기 표시 사라지고 [양도] 복귀', s.call && s.call.seat_code === 'ZZ9PQR' && !s.pend && s.tBtns === 2, JSON.stringify(s));
  // 받는 사람 화면
  await p.evaluate(({ TOKEN, F7ISO }) => {
    window.__apiQueue.push({ ok: true, status: 'pending', event: { id: 'e', title: '한여름 밤의 락', venue: '게더 올 어라운드', starts_at: F7ISO, price: 15000 }, from_name: '홍*동', seat_no: 2, expires_at: new Date(Date.now() + 40 * 3600e3).toISOString() });
    showShowsSection(['claim', TOKEN]);
  }, { TOKEN, F7ISO });
  await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ hash: location.hash, text: document.getElementById('shows-container').textContent, form: !!document.getElementById('claimName') && !!document.getElementById('claimPhone') && !!document.getElementById('claimPrivacyAgree'),
    call: window.__apiCalls.filter(c => c.action === 'transfer_info').pop() }));
  chk('양도받기 화면: #shows/claim/<토큰> → transfer_info, 가려진 이름·공연·티켓 번호 + 이름·연락처·동의 폼', s.hash === '#shows/claim/' + TOKEN && s.call && s.call.token === TOKEN
    && s.text.includes('홍*동') && s.text.includes('티켓 2') && s.text.includes('한여름 밤의 락') && s.form, s.text.slice(0, 80));
  await p.click('#claimBtn'); await p.waitForTimeout(100);
  s = await p.evaluate(() => ({ err: document.getElementById('claimResult').textContent, calls: window.__apiCalls.filter(c => c.action === 'claim_transfer').length }));
  chk('빈 폼 제출: 인라인 오류 + API 미호출', s.err.includes('이름') && s.calls === 0, s.err);
  await p.fill('#claimName', '이영희'); await p.fill('#claimPhone', '010-9999-8888'); await p.check('#claimPrivacyAgree');
  await p.evaluate((F7ISO) => { window.__apiQueue.push({ ok: true,
    ticket: { id: 't9', code: 'NEWCQD', buyer_name: '이영희', buyer_phone: '01099998888', qty: 1, status: 'confirmed', checked_in_at: null, transferred_from: 't1', transferred_from_name: '홍길동' },
    event: { id: 'e', title: '한여름 밤의 락', host_name: '밴드 스컬', venue: '게더 올 어라운드', starts_at: F7ISO, price: 15000, bank_info: 'x' },
    seats: [{ code: 'NEWCQD', seat_no: 1, checked_in_at: null, cancelled_at: null, transferred_from_name: '홍길동' }], transfers: [] }); }, F7ISO);
  await p.click('#claimBtn'); await p.waitForTimeout(300);
  s = await p.evaluate(() => ({ hash: location.hash, call: window.__apiCalls.filter(c => c.action === 'claim_transfer').pop(), text: document.getElementById('shows-container').textContent,
    noCancel: ![...document.querySelectorAll('#shows-container button')].some(b => /예매 취소|이 티켓만 취소/.test(b.textContent)), qrs: document.querySelectorAll('#shows-container [id^="ticketQrSlot-"] svg').length,
    tBtns: [...document.querySelectorAll('#shows-container button')].filter(b => b.textContent.trim() === '양도').length }));
  chk('[양도받기] → claim_transfer(token·name·phone) → 새 티켓 화면(NEWCQD, 양도받은 표식, 취소 버튼 없음, QR 1장, 다시 양도는 가능)', s.call && s.call.token === TOKEN && s.call.name === '이영희'
    && s.call.phone === '010-9999-8888' && s.hash === '#shows/ticket/NEWCQD' && s.text.includes('NEWCQD') && s.text.includes('홍길동님에게서 양도받은') && s.noCancel && s.qrs === 1 && s.tBtns === 1,
    JSON.stringify({ hash: s.hash, noCancel: s.noCancel, qrs: s.qrs, tBtns: s.tBtns }));
  // 원 예매자 화면: 양도 완료 좌석
  await p.evaluate((EV1) => {
    _showsState.ticket = { id: 't1', event_id: EV1, code: 'AB3XKP', buyer_name: '홍길동', buyer_phone: '01012345678', qty: 1, status: 'confirmed', checked_in_at: null,
      seats: [{ code: 'AB3XKP', seat_no: 1, checked_in_at: null, cancelled_at: null }], transfers: [{ seat_code: 'ZZ9PQR', seat_no: 2, status: 'claimed', to_name: '이*희', claimed_at: new Date().toISOString() }] };
    renderTicketView();
  }, EV1);
  s = await p.evaluate(() => ({ text: document.getElementById('shows-container').textContent, qrs: document.querySelectorAll('#shows-container [id^="ticketQrSlot-"] svg').length }));
  chk('원 예매자 화면: 양도 완료 좌석은 「양도 완료 → 이*희」 블록(QR 없음), 남은 1장만 QR', s.text.includes('양도 완료 → 이*희') && s.qrs === 1, `${s.qrs}개 QR`);
  s = await p.evaluate((TOKEN) => { const t = (h) => { history.replaceState(null, '', h); return _pageFromHash(); }; const a = t('#shows/claim/' + TOKEN.toLowerCase()); const b = t('#shows/claim/short'); t('#shows'); return { a, b }; }, TOKEN);
  chk('라우트 파서: #shows/claim/<토큰> 인식(대문자 정규화), 형식 틀리면 shows', s.a === 'shows/claim/' + TOKEN && s.b === 'shows', JSON.stringify(s));

  // ── 5. 티켓 새로고침 진입(메모리 없음) → 코드 프리필 조회 폼
  await p.evaluate(() => { _showsState.ticket = null; _routeToPage('shows/ticket/QQ7MNP'); });
  await p.waitForTimeout(200);
  s = await p.evaluate(() => ({
    find: !!document.getElementById('findCode'),
    prefill: document.getElementById('findCode')?.value,
  }));
  chk('티켓 딥링크(메모리 없음): 조회 폼 + 코드 프리필', s.find && s.prefill === 'QQ7MNP');

  // ── 6. _pageFromHash 파라미터 검증
  s = await p.evaluate((EV1) => {
    const t = (h) => { history.replaceState(null, '', h); return _pageFromHash(); };
    const out = {
      valid: t('#shows/' + EV1), badId: t('#shows/abc'), find: t('#shows/find'),
      ticket: t('#shows/ticket/ab3xkp'), badTicket: t('#shows/ticket/AB1'),
      checkin: t('#host/checkin/XYZ234'), badCheckin: t('#host/checkin/lol'),
      hostEv: t('#host/event/' + EV1), gatheo: t('#gatheo/board'), comm: t('#community/test'),
    };
    history.replaceState(null, '', '#shows');
    return out;
  }, EV1);
  chk('_pageFromHash: shows/{uuid} 통과', s.valid === 'shows/' + EV1);
  chk('_pageFromHash: 불량 id/코드 절단', s.badId === 'shows' && s.badTicket === 'shows' && s.badCheckin === 'host');
  chk('_pageFromHash: ticket 코드 대문자 정규화', s.ticket === 'shows/ticket/AB3XKP');
  chk('_pageFromHash: find/checkin/event 통과', s.find === 'shows/find' && s.checkin === 'host/checkin/XYZ234' && s.hostEv === 'host/event/' + EV1);
  chk('_pageFromHash: 기존 라우트 회귀 없음', s.gatheo === 'gatheo/board' && s.comm === 'community/test');

  // ── 6b. 예매 오픈 일시 — 오픈 전에는 예매 불가
  s = await p.evaluate(() => _seatInfo({ id: 'x', status: 'published',
    starts_at: new Date(Date.now() + 7 * 86400e3).toISOString(),
    sales_open_at: new Date(Date.now() + 3600e3).toISOString() }));
  chk('예매 오픈 전: 오픈 예정 라벨 + bookable=false', s.label === '오픈 예정' && !s.bookable && !!s.opensAt);

  // ── 7. _pushNav replace/push 정책
  s = await p.evaluate(() => {
    const out = {};
    history.replaceState({ page: 'gatheo' }, '', '#gatheo');
    const len1 = history.length;
    _pushNav('gatheo/reservation');            // 섹션→기본탭: replace
    out.gatheoReplace = history.length === len1 && history.state.page === 'gatheo/reservation';
    history.replaceState({ page: 'shows' }, '', '#shows');
    const len2 = history.length;
    _pushNav('shows/11111111-1111-4111-8111-111111111111'); // 목록→상세: push
    out.showsPush = history.length === (len2 < 50 ? len2 + 1 : len2) && history.state.page.startsWith('shows/');
    return out;
  });
  chk('_pushNav: gatheo 섹션→탭 replace 유지', s.gatheoReplace);
  chk('_pushNav: shows 목록→상세 push', s.showsPush);

  // ── 8. 기존 공개 섹션 회귀 (perf) + 호스트 자리표시
  s = await p.evaluate(() => {
    _routeToPage('perf');
    const perfOk = !document.getElementById('performance-booking-page').classList.contains('hidden')
      && document.getElementById('shows-page').classList.contains('hidden');
    _routeToPage('host');
    const hostOk = !document.getElementById('host-page').classList.contains('hidden')
      && document.getElementById('host-container').textContent.includes('카카오로 시작하기');
    return { perfOk, hostOk };
  });
  chk('회귀: #perf 정상 + 화면 누수 없음', s.perfOk);
  chk('호스트 센터: 비로그인 → 로그인 화면', s.hostOk);

  // ── 9. 무료 공연 상세: 계좌 안내 없음 + 매수 상한(max_per_booking=2)
  await p.evaluate((EV2) => showShowsSection([EV2]), EV2);
  await p.waitForTimeout(200);
  s = await p.evaluate(() => ({
    noBank: !document.getElementById('shows-container').textContent.includes('계좌이체 예매'),
    qtyMax: document.querySelectorAll('#showQty option').length,
  }));
  chk('무료 공연: 계좌 안내 없음 + 매수 2매 상한', s.noBank && s.qtyMax === 2, `${s.qtyMax}옵션`);

  // ── 10. 매진 공연: 폼 없음
  await p.evaluate((EV3) => showShowsSection([EV3]), EV3);
  await p.waitForTimeout(200);
  s = await p.evaluate(() => ({
    noForm: !document.getElementById('showName'),
    label: document.getElementById('shows-container').textContent.includes('매진'),
  }));
  chk('매진 공연: 예매 폼 없음', s.noForm && s.label);

  // ── 10a. 지난 공연 상세: 잔여석 칸은 「매진」이 아니라 「공연 종료」
  await p.evaluate(() => showShowsSection(['44444444-4444-4444-8444-444444444444']));
  await p.waitForTimeout(200);
  s = await p.evaluate(() => {
    const cell = [...document.querySelectorAll('.cm-stats > div')].find(d => d.querySelector('small')?.textContent === '잔여석');
    return cell ? cell.querySelector('b').textContent.trim() : null;
  });
  chk('지난 공연 상세: 잔여석 「공연 종료」', s === '공연 종료', s);

  // ── 티켓 종류 · 초대/할인 코드 · 예매 마감 시각 · 캘린더(2026-12-31)
  {
    const EVT = '99999999-9999-4999-8999-999999999999';
    const shot = async (name) => { if (process.env.SHOT_DIR) await p.screenshot({ path: require('path').join(process.env.SHOT_DIR, name), fullPage: false }); };
    await p.evaluate(async (EVT) => {
      gtSheetClose && gtSheetClose();
      await renderShowsList();
      const day = 86400e3, iso = (ms) => new Date(Date.now() + ms).toISOString();
      const ev = { id: EVT, host_id: 'h1', host_name: '밴드 스컬', title: '겨울 연합 공연', description: '<p>소개</p>', poster_url: '', venue: '클럽 테스트', venue_address: '마포구 어딘가 1',
        starts_at: iso(10 * day), capacity: 50, price: 10000, bank_info: '토스 1', max_per_booking: 4, status: 'published', sales_close_at: iso(2 * day),
        ticket_types: [{ id: 'early1', name: '얼리버드', price: 10000, limit: 2, until: null }, { id: 'gen001', name: '일반', price: 15000, limit: null, until: iso(2 * day) }, { id: 'old001', name: '사전 특가', price: 5000, limit: null, until: iso(-day) }] };
      _showsState.events = _showsState.events.filter(e => e.id !== EVT).concat([ev]);
      _showsState.seats[EVT] = { event_id: EVT, capacity: 50, taken: 12 };
      _fetchTypeSeats = async () => { _showsState.typeSeats = _showsState.typeSeats || {}; _showsState.typeSeats[EVT] = { early1: 2, gen001: 10 }; };
      await _fetchTypeSeats();
      _showsState.listTab = 'upcoming'; _showsState.q = ''; _renderShowsTabs(); _renderShowsListBody();
    }, EVT);
    let t = await p.evaluate((EVT) => { const card = [...document.querySelectorAll('#showsListBody .show-card')].find(c => c.textContent.includes('겨울 연합 공연')); return { txt: card ? card.textContent.replace(/\s+/g, ' ') : '' }; }, EVT);
    chk('목록 카드: 살 수 있는 종류 기준 가격(₩15,000) + 예매 마감 3일 안이면 「마감 임박」', t.txt.includes('₩15,000') && !t.txt.includes('₩5,000') && t.txt.includes('마감 임박'), t.txt.slice(0, 120));
    await p.evaluate((EVT) => renderShowDetail(EVT), EVT); await p.waitForTimeout(500);
    t = await p.evaluate(() => { const rows = [...document.querySelectorAll('#showTypeList .sx-type')].map(r => r.textContent.replace(/\s+/g, ' ').trim());
      const cell = [...document.querySelectorAll('.cm-stats > div')].find(d => d.querySelector('small')?.textContent === '예매 마감');
      return { rows, off: document.querySelectorAll('#showTypeList .sx-type.off').length, close: cell ? cell.querySelector('b').textContent : '', cal: !!document.getElementById('showCalBtn'), over: document.documentElement.scrollWidth > innerWidth + 1 }; });
    chk('상세: 티켓 종류 표(매진·판매 종료 흐림) + 예매 마감 시각 + [캘린더에 추가]', t.rows.length === 3 && t.rows[0].includes('얼리버드') && t.rows[0].includes('매진') && t.rows[1].includes('까지') && t.rows[2].includes('판매 종료') && t.off === 2 && /\d+\/\d+\(.\) \d\d:\d\d/.test(t.close) && t.cal && !t.over, JSON.stringify(t));
    await shot('show-types-detail.png');
    await p.evaluate(() => openBookingSheet()); await p.waitForTimeout(350);
    t = await p.evaluate(() => { const rs = [...document.querySelectorAll('input[name="showType"]')]; return { n: rs.length, checked: rs.find(r => r.checked)?.value, dis: rs.filter(r => r.disabled).map(r => r.value).join(','), total: document.getElementById('showTotal').textContent.replace(/\s+/g, ' ') }; });
    chk('예매 시트: 종류 3개 중 살 수 있는 첫 종류(일반)가 골라지고 매진·종료는 비활성 · 합계 ₩15,000', t.n === 3 && t.checked === 'gen001' && t.dis === 'early1,old001' && t.total.includes('₩15,000'), JSON.stringify(t));
    await p.selectOption('#showQty', '2');
    await p.evaluate(() => { document.getElementById('showPromoBox').open = true; document.getElementById('showPromo').value = 'half50'; window.__apiQueue.length = 0; window.__apiQueue.push({ ok: true, promo: { code: 'HALF50', kind: 'percent', value: 50, label: '50% 할인', remaining: 3 } }); });
    await p.click('#showPromoBtn'); await p.waitForTimeout(300);
    t = await p.evaluate(() => ({ total: document.getElementById('showTotal').textContent.replace(/\s+/g, ' '), res: document.getElementById('showPromoResult').textContent, ok: document.getElementById('showPromoResult').classList.contains('ok'), sent: window.__apiCalls[window.__apiCalls.length - 1] }));
    chk('코드 적용: 서버 확인 → 「적용됨 · 50% 할인」 · 합계 ₩15,000(2매 × ₩7,500, 정가 표시)', t.ok && t.res.includes('50% 할인') && t.total.includes('₩15,000') && t.total.includes('2매 × ₩7,500') && t.total.includes('정가 ₩15,000') && t.sent.action === 'promo_check' && t.sent.code === 'HALF50', JSON.stringify(t));
    await p.evaluate(() => { const b = document.querySelector('#bookSheetWrap .cm-sheet-body'); if (b) b.scrollTop = 0; }); await shot('show-types-sheet-top.png');
    await p.evaluate(() => { const b = document.querySelector('#bookSheetWrap .cm-sheet-body'); if (b) b.scrollTop = 9999; }); await shot('show-types-sheet.png');
    await p.evaluate(() => { document.getElementById('showName').value = '김관객'; document.getElementById('showPhone').value = '01055556666'; document.getElementById('showPrivacyAgree').checked = true; document.getElementById('showPromo').value = 'OTHER1'; });
    await p.click('#showBookBtn'); await p.waitForTimeout(200);
    t = await p.evaluate(() => document.getElementById('showsBookResult').textContent);
    chk('코드를 고쳐 적고 [적용]을 안 누르면 예매 전에 막음', t.includes('[적용]'), t);
    await p.evaluate((EVT) => { document.getElementById('showPromo').value = 'HALF50';
      window.__apiQueue.push({ ok: true, ticket: { id: 't9', code: 'TYPE22', buyer_name: '김관객', buyer_phone: '01055556666', qty: 2, status: 'pending_payment', type_id: 'gen001', type_name: '일반', unit_price: 7500, promo_code: 'HALF50' },
        event: { id: EVT, title: '겨울 연합 공연', host_name: '밴드 스컬', venue: '클럽 테스트', starts_at: _showsState.event.starts_at, price: 10000, bank_info: '토스 1', status: 'published' }, seats: [{ code: 'TYPE22', seat_no: 1 }, { code: 'TYPE33', seat_no: 2 }] }); }, EVT);
    await p.click('#showBookBtn'); await p.waitForTimeout(500);
    t = await p.evaluate(() => ({ sent: window.__apiCalls[window.__apiCalls.length - 1], sum: (document.getElementById('ticketSummary') || {}).textContent || '', body: document.getElementById('shows-container').textContent.replace(/\s+/g, ' '), cal: !!document.getElementById('ticketCalBtn') }));
    chk('예매: 종류·코드를 서버로 보냄 + 티켓에 「일반 2매 · ₩15,000 · 코드 HALF50 적용」 + 입금 금액 ₩15,000(예매 당시 가격)', t.sent.action === 'book' && t.sent.type_id === 'gen001' && t.sent.promo === 'HALF50' && t.sent.qty === 2
      && t.sum.includes('일반 2매') && t.sum.includes('₩15,000') && t.sum.includes('코드 HALF50') && t.body.includes('입금 금액: ₩15,000') && t.cal, JSON.stringify({ sent: t.sent, sum: t.sum }));
    await p.click('#ticketCalBtn'); await p.waitForTimeout(300);
    t = await p.evaluate((EVT) => { const g = document.getElementById('showCalGoogle'); const ics = showCalIcsText(_showsState.tEvent); return { g: g ? g.href : '', ics, box: !!document.getElementById('showCalIcs') }; }, EVT);
    const cal = await p.evaluate(() => { const b = [...document.querySelectorAll('#showCalBox .gaa-btn')].map(x => x.textContent.trim()); return { b, first: document.querySelector('#showCalBox .gaa-btn').id }; });
    chk('캘린더 시트: 버튼은 [캘린더에 등록] 하나(구글 버튼·「파일 받기」 문구 없음)', cal.b.length === 1 && cal.b[0] === '캘린더에 등록' && cal.first === 'showCalIcs', JSON.stringify(cal));
    const exs = await p.evaluate(() => {
      const tpl = evDescTemplateHTML({ startsAt: new Date(Date.now() + 86400000 * 70).toISOString(), venue: '클럽AOR', addr: '', price: 10000 });
      const real = '<h1>3/13(토) A.O.R</h1><p>봄의 문턱에서 만나는 네 팀의 록 공연.</p><p>신촌 밴드들이 한자리에 모입니다.</p><hr><h2>공연 안내</h2><ul><li>일시 : 3월 13일</li><li>장소 : 클럽AOR</li><li>티켓 : 예매 1.0 / 현매 1.5</li><li>입장 : 공연 30분 전부터</li></ul>';
      const noIntro = '<h1>3/13(토) A.O.R</h1><p>어떤 공연인지 두세 줄로 소개해 주세요. (공연의 콘셉트, 이런 분께 추천해요 등)</p><hr><h2>공연 안내</h2><ul><li>일시 : 3월 13일</li><li>장소 : 클럽AOR</li><li>티켓 : 예매 1.0 / 현매 1.5</li><li>입장 : 공연 30분 전부터</li></ul>';
      return { tpl: _sxExcerptParts({ title: 'X', description: tpl }), real: _sxExcerptParts({ title: '3/13(토) A.O.R', description: real }), no: _sxExcerptParts({ title: '3/13(토) A.O.R', description: noIntro }), plain: _sxExcerptParts({ title: 'T', description: '신촌 최고의 밴드\n라인업 공개' }), html: _sxExcerptHTML({ title: '3/13(토) A.O.R', description: noIntro }) };
    });
    const tms = await p.evaluate(() => {
      const tpl = evDescTemplateHTML({ startsAt: new Date(Date.now() + 86400000 * 70).toISOString(), venue: '클럽AOR', addr: '', price: 10000 });
      const a = '<h1>문구</h1><p>소개 문단</p><hr><h2>공연팀</h2><h3>코드 퍼플</h3><ul><li>멤버 : …</li></ul><h3>새벽 두 시</h3><hr><h2>SET LIST</h2><h3>코드 퍼플 · 18:00 ~ 18:40</h3><ol><li>곡</li></ol>';
      const b = '<h1>긴 문구</h1><h4>[ 공연팀 ]</h4><p>글</p><h1>SET LIST</h1><h4>GatheO(게더링) [17:00 - 17:40]</h4><h4>크립톤(KRYPTON) [18:40 - 19:20]</h4><h1>다음</h1><h4>아님</h4>';
      const many = '<h2>팀 소개</h2>' + ['가','나','다','라','마','바','사','아'].map(n => '<h3>' + n + '</h3>').join('');
      _showsState.coTeams = { c1: [{ event_id: 'c1', name: '공동 팀' }] };
      return { tpl: _sxDescTeams({ description: tpl }), a: _sxDescTeams({ description: a }), b: _sxDescTeams({ description: b }), html: _sxExcerptHTML({ title: 'T', description: a }), many: _sxExcerptHTML({ title: 'T', description: many }),
        co: _sxCardTeams({ id: 'c1', host_name: '주최 팀', description: '<p>소개만</p>' }), none: _sxExcerptHTML({ id: 'zz', title: 'T', description: '<p>소개만 있는 글</p>' }) };
    });
    chk('큰 카드 참여팀: 「공연팀」 묶음의 팀 이름 → 없으면 SET LIST 의 팀(시간 떼고) → 없으면 주최+공동 팀 · 기본 틀의 「팀 이름」은 제외 · 6팀 넘으면 「외 N팀」 · 팀이 없으면 소개 문단',
      tms.tpl.length === 0 && tms.a.join('|') === '코드 퍼플|새벽 두 시' && tms.b.join('|') === 'GatheO(게더링)|크립톤(KRYPTON)' && tms.html.includes('sx-big-teams') && tms.html.includes('참여팀') && !tms.html.includes('소개 문단')
      && tms.many.includes('외 2팀') && tms.co.join('|') === '주최 팀|공동 팀' && tms.none.includes('sx-big-ex'), JSON.stringify(tms));
    chk('큰 카드 소개: 제목·「공연 안내」 목록을 섞지 않고 소개 문단만 · 문단이 없으면 티켓·입장 줄(일시·장소 제외) · 기본 틀 예시 문구는 안 보임',
      exs.real.text === '봄의 문턱에서 만나는 네 팀의 록 공연. 신촌 밴드들이 한자리에 모입니다.' && !exs.no.text && JSON.stringify(exs.no.facts) === JSON.stringify([['티켓', '예매 1.0 / 현매 1.5'], ['입장', '공연 30분 전부터']])
      && exs.html.includes('sx-big-facts') && !/어떤 공연인지|OOO|00:00/.test(JSON.stringify(exs.tpl)) && exs.plain.text === '신촌 최고의 밴드 라인업 공개', JSON.stringify(exs));
    chk('캘린더에 등록: 일정 파일(시작·끝 2시간·제목·주소)', !t.g && t.box
      && /BEGIN:VEVENT/.test(t.ics) && /DTSTART:\d{8}T\d{6}Z/.test(t.ics) && /SUMMARY:겨울 연합 공연/.test(t.ics) && t.ics.includes('/show/' + EVT) && t.ics.endsWith('END:VCALENDAR\r\n'), t.ics.slice(0, 160));
    await shot('show-cal-sheet.png');
    await p.evaluate(() => gtSheetClose());
    t = await p.evaluate((EVT) => { const ev = _showsState.events.find(e => e.id === EVT); const a = _seatInfo({ ...ev, sales_close_at: new Date(Date.now() - 1000).toISOString() });
      _showsState.typeSeats[EVT] = { early1: 2, gen001: 0 }; const b = _seatInfo({ ...ev, sales_close_at: null, ticket_types: ev.ticket_types.slice(0, 1) }); const c = _seatInfo({ ...ev, sales_close_at: null, ticket_types: ev.ticket_types.slice(2) });
      return { a: a.label + '/' + a.bookable, b: b.label + '/' + b.bookable, c: c.label + '/' + c.bookable }; }, EVT);
    chk('상태: 마감 시각이 지나면 「예매 마감」 · 종류가 전부 매진이면 「매진」 · 전부 판매 종료면 「예매 마감」', t.a === '예매 마감/false' && t.b === '매진/false' && t.c === '예매 마감/false', JSON.stringify(t));
  }

  { const g = await p.evaluate(() => { const ev = (window.dataLayer || []).filter(a => a && a[0] === 'event'); return { names: [...new Set(ev.map(a => a[1]))], params: JSON.stringify(ev.map(a => a[2])) }; });
    chk('애널리틱스: 공연 흐름 단계(show_view → show_book_open → show_book_submit) 기록, 예매번호·연락처 없음', ['show_view', 'show_book_open', 'show_book_submit'].every(n => g.names.includes(n)) && !/010-?\d{4}/.test(g.params), g.names.join(',')); }
  chk('pageerror 없음', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  await br.close();
  process.exit(fail ? 1 : 0);
})();
