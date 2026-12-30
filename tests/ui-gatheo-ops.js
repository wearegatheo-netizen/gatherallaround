// 운영 도구 3종(2026-12-30): 행사 신청 · 팀 배정 도우미 · 당일 시간표 — 운영진이 만들고 멤버가 신청/지망/확인하는 흐름.
// 실행: (repo 루트 서빙) python3 -m http.server 8765 & node tests/ui-gatheo-ops.js   (캡처: SHOT_DIR=<폴더> [DARK=1])
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const chk = (l, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${l}${x ? '  [' + x + ']' : ''}`); c ? pass++ : fail++; };
const PORT = process.env.PORT || 8765, SHOT = process.env.SHOT_DIR || '';
const MEMBERS = [
  ['m1', '나보컬', '보컬', '일반'], ['m2', '김기타', '기타', '일반'], ['m3', '이기타', '기타', '세션장'], ['m4', '박베이스', '베이스', '일반'], ['m5', '최키보드', '키보드', '일반'],
  ['m6', '정드럼', '드럼', '일반'], ['m7', '한드럼', '드럼', '일반'], ['m8', '오보컬', '보컬', '일반'], ['m9', '유베이스', '베이스', '일반'],
].map(([id, name, instruments, role]) => ({ id, name, instruments, role, status: 'approved', kakao_id: 'k-' + id }));
const day = (n) => new Date(Date.now() + n * 86400e3).toLocaleDateString('en-CA', { timeZone: 'Asia/Seoul' });
(async () => {
  const br = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const ctx = await br.newContext({ viewport: { width: 420, height: 900 }, timezoneId: 'Asia/Seoul', locale: 'ko-KR', deviceScaleFactor: SHOT ? 2 : 1 });
  const p = await ctx.newPage();
  const api = []; let who = 'm1', seq = 0;
  const events = [], apps = []; let draft = null, dm = []; const sheets = [], lates = []; const teams = [];
  const roleOf = (id) => MEMBERS.find(m => m.id === id).role;
  await p.route('**://**', async r => {
    const u = new URL(r.request().url());
    if (u.hostname !== '127.0.0.1') return r.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    if (u.pathname !== '/gatheo-api') return r.continue();
    const b = JSON.parse(r.request().postData() || '{}'); api.push(b);
    const send = (status, obj) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(obj) });
    const mgr = roleOf(who) !== '일반'; const a = b.action;
    if (a === 'ping') return send(200, { ok: true });
    if (a === 'act_state') return send(200, { ok: true, term: null });
    if (a === 'member_push') return send(200, { ok: true, sent: 0 });
    if (a === 'mev_list') { const counts = {}, mine = {}; apps.forEach(x => { counts[x.event_id] = (counts[x.event_id] || 0) + 1; if (x.profile_id === who) mine[x.event_id] = x; }); return send(200, { ok: true, events, counts, mine, apps: mgr ? apps : undefined, mgr }); }
    if (a === 'mev_save') { if (!mgr) return send(403, { ok: false, message: '권한 없음' }); const row = { title: b.title, event_date: b.event_date || null, time_text: b.time_text, place: b.place, fee: +b.fee || 0, deadline: b.deadline || null, capacity: +b.capacity || null, descr: b.descr, form_fields: b.form_fields || [], status: b.status || 'open' };
      if (b.id) Object.assign(events.find(e => e.id === b.id), row); else events.unshift({ id: 'ev' + (++seq), ...row }); return send(200, { ok: true }); }
    if (a === 'mev_apply') { const e = events.find(x => x.id === b.id); if (e.status !== 'open') return send(409, { ok: false, message: '신청이 마감됐습니다.' }); const cur = apps.find(x => x.event_id === b.id && x.profile_id === who); if (cur) cur.form_data = b.form_data; else apps.push({ event_id: b.id, profile_id: who, form_data: b.form_data, paid_at: null, created_at: new Date().toISOString() }); return send(200, { ok: true }); }
    if (a === 'mev_cancel') { const i = apps.findIndex(x => x.event_id === b.id && x.profile_id === who); if (i >= 0) apps.splice(i, 1); return send(200, { ok: true }); }
    if (a === 'mev_paid') { if (!mgr) return send(403, { ok: false }); apps.find(x => x.event_id === b.id && x.profile_id === b.profile_id).paid_at = b.paid === false ? null : 'now'; return send(200, { ok: true }); }
    if (a === 'tdr_state') { if (!draft) return send(200, { ok: true, draft: null, mgr }); const me = dm.find(m => m.profile_id === who) || null; const show = mgr || !draft.hide_vocal || draft.status === 'done';
      return send(200, { ok: true, draft, mgr, leads: dm.filter(m => m.is_lead).sort((x, y) => x.no - y.no).map(m => ({ no: m.no, genre: m.genre, artists: m.artists, profile_id: show || m.profile_id === who ? m.profile_id : undefined })),
        mine: me ? { ...me, team_no: draft.status === 'done' || mgr ? me.team_no : undefined } : null, teams: draft.status === 'done' ? dm.filter(m => m.is_lead || m.team_no).map(m => ({ profile_id: m.profile_id, session: m.session, team_no: m.is_lead ? m.no : m.team_no, is_lead: m.is_lead })) : undefined, members: mgr ? dm : undefined }); }
    if (a === 'tdr_save') { if (!mgr) return send(403, { ok: false }); draft = { id: 'dr1', title: b.title, deadline: b.deadline || null, hide_vocal: b.hide_vocal !== false, status: 'leads' }; let n = 0; dm = b.roster.map(x => ({ profile_id: x.profile_id, session: x.session, is_lead: x.session === '보컬', no: x.session === '보컬' ? ++n : null, genre: '', artists: '', picks: [], team_no: null })); return send(200, { ok: true, draft }); }
    if (a === 'tdr_lead') { const me = dm.find(m => m.profile_id === who); if (!me || !me.is_lead) return send(403, { ok: false, message: '보컬만' }); me.genre = b.genre; me.artists = b.artists; return send(200, { ok: true }); }
    if (a === 'tdr_pick') { const me = dm.find(m => m.profile_id === who); if (!me || me.is_lead || draft.status !== 'picks') return send(409, { ok: false, message: '지망 선택 기간이 아닙니다.' }); me.picks = b.picks; return send(200, { ok: true }); }
    if (a === 'tdr_status') { if (!mgr) return send(403, { ok: false }); draft.status = b.status; return send(200, { ok: true }); }
    if (a === 'tdr_assign') { if (!mgr) return send(403, { ok: false }); b.items.forEach(it => { dm.find(m => m.profile_id === it.profile_id).team_no = it.team_no; }); return send(200, { ok: true, assigned: b.items.length }); }
    if (a === 'tdr_leader') { if (!mgr) return send(403, { ok: false }); draft.leaders = { ...(draft.leaders || {}) }; if (b.profile_id) draft.leaders[b.team_no] = b.profile_id; else delete draft.leaders[b.team_no]; return send(200, { ok: true, leaders: draft.leaders }); }
    if (a === 'tdr_finish') { if (!mgr) return send(403, { ok: false }); draft.status = 'done'; dm.filter(m => m.is_lead).forEach(l => teams.push(l.no)); return send(200, { ok: true, teams_created: teams.length }); }
    if (a === 'tdr_delete') { draft = null; dm = []; return send(200, { ok: true }); }
    if (a === 'rs_list') return send(200, { ok: true, mgr, sheets: mgr ? sheets : sheets.filter(s => s.status === 'published'), lates: mgr ? lates : lates.filter(l => l.profile_id === who) });
    if (a === 'rs_save') { if (!mgr) return send(403, { ok: false }); const old = b.id ? sheets.find(s => s.id === b.id) : null; let changed = 0; const rows = b.rows.map((x, i) => { const o = old && old.rows.find(y => y.id === x.id); const row = { id: x.id || 'r' + (++seq), t: x.t, e: x.e || '', kind: x.kind, label: x.label || '', team_id: x.team_id || '', note: x.note || '' }; if (old && old.status === 'published' && (!o || o.t !== row.t || o.label !== row.label)) { row.ch = new Date().toISOString(); changed++; } else if (o && o.ch) row.ch = o.ch; return row; }).sort((x, y) => x.t.localeCompare(y.t));
      const row = { title: b.title, event_date: b.event_date, place: b.place, note: b.note, rows, status: b.status, updated_at: new Date().toISOString() }; const first = b.status === 'published' && (!old || old.status !== 'published');
      if (old) Object.assign(old, row); else sheets.unshift({ id: 'rs' + (++seq), ...row }); return send(200, { ok: true, changed, first_publish: first }); }
    if (a === 'rs_late') { lates.push({ sheet_id: b.id, profile_id: who, eta: b.eta, note: b.note }); return send(200, { ok: true }); }
    if (a === 'rs_late_clear') { const i = lates.findIndex(l => l.sheet_id === b.id && l.profile_id === who); if (i >= 0) lates.splice(i, 1); return send(200, { ok: true }); }
    return send(200, { data: [], error: null });
  });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1200);
  const as = async (id) => { who = id; await p.evaluate(({ id, MEMBERS, dark }) => {
    document.getElementById('portalLoadingScreen')?.remove(); gtSheetClose();
    if (dark) document.body.classList.add('dark');
    _gwDown = false; window.Kakao = { isInitialized: () => true, Auth: { getAccessToken: () => null } };
    const m = MEMBERS.find(x => x.id === id);
    state.user = { nickname: m.name, name: m.name, kakaoId: m.kakao_id, authType: 'kakao', role: m.role }; state.myProfile = m; state.cachedMembers = MEMBERS; state.bandProfile = null; state.teams = []; state.activity = null;
    state.opsEdit = null; state.mypageSub = null;
    localStorage.setItem('gaa_session', JSON.stringify({ t: 's-' + id, e: Date.now() + 86400e3, k: m.kakao_id }));
    document.querySelectorAll('body > .container > *, #portal-page').forEach(el => el.classList.add('hidden'));
    const main = document.getElementById('main-content'); main.classList.remove('hidden');
    let box = document.getElementById('opsTestBox'); if (!box) { box = document.createElement('div'); box.id = 'opsTestBox'; box.style.padding = '12px'; main.prepend(box); }
    box.innerHTML = '';
  }, { id, MEMBERS, dark: !!process.env.DARK }); await p.evaluate(() => gtOpsLoad()); };
  const shot = async (name) => { if (!SHOT) return; await p.waitForTimeout(300); const el = await p.$('#gtSheet .cm-sheet') || await p.$('#opsTestBox'); await el.screenshot({ path: `${SHOT}/${name}.png` }); };
  const admin = (tab) => p.evaluate(async (tab) => { state.adminTab = 'opsm'; state.opsAdminTab = tab; await renderAdminOpsmSection(document.getElementById('opsTestBox')); }, tab);
  const view = (fn) => p.evaluate(async (fn) => { await gtOpsLoad(); document.getElementById('opsTestBox').innerHTML = window[fn](); }, fn);
  const T = (sel) => p.evaluate((sel) => (document.querySelector(sel) || {}).textContent || '', sel);
  const w = (ms = 450) => p.waitForTimeout(ms);

  // ── 1. 행사 신청 ──
  await as('m1');
  chk('아무것도 없을 때: 홈 카드·마이 줄 없음', await p.evaluate(() => gtOpsHomeHTML() === '' && gtOpsRowsHTML() === ''));
  await as('m3'); await admin('ev');
  chk('운영: 탭 3개 + [새 행사]', await p.evaluate(() => document.querySelectorAll('#opsAdmin .ops-seg button').length === 3 && !!document.getElementById('evNewBtn')));
  await p.click('#evNewBtn');
  await p.fill('#evTitle', '2027 겨울 MT'); await p.fill('#evDate', day(20)); await p.fill('#evTime', '14:00 집합'); await p.fill('#evPlace', '가평'); await p.fill('#evFee', '30000'); await p.fill('#evDeadline', day(10));
  await p.click('#evForm >> text=+ 질문'); await p.fill('#evQList .ops-q:nth-child(1) input[type=text]', '차량 지원');
  await p.selectOption('#evQList .ops-q:nth-child(1) select', 'select'); await p.fill('#evQList .ops-q:nth-child(1) input.wide', '가능, 불가');
  await p.check('#evQList .ops-q:nth-child(1) input[type=checkbox]');
  await p.click('#evForm >> text=+ 질문'); await p.fill('#evQList .ops-q:nth-child(2) input[type=text]', '못 먹는 음식');
  await shot('ev-admin-form');
  await p.click('#evSaveBtn'); await w();
  chk('행사 저장(질문 2개) + 푸시 요청', events.length === 1 && events[0].fee === 30000 && events[0].form_fields.length === 2 && events[0].form_fields[0].options.length === 2 && api.some(x => x.action === 'member_push' && x.kind === 'event'));
  await as('m1');
  chk('멤버 홈 카드 「신청 받는 중」 + 마이 줄', await p.evaluate(() => /신청 받는 중/.test(gtOpsHomeHTML()) && /겨울 MT/.test(gtOpsHomeHTML()) && /행사 신청/.test(gtOpsRowsHTML())));
  await view('gtEvListHTML');
  chk('행사 카드: 일시·참가비·마감', /30,000원/.test(await T('#gtEvList')) && /가평/.test(await T('#gtEvList')));
  await shot('ev-member-list');
  await p.click('#gtEvList >> text=신청하기');
  await p.click('#gtEvSubmit');
  chk('필수 질문 비우면 안내', /차량 지원/.test(await T('#gtEvResult')) && !apps.length);
  await p.selectOption('#evF0', '가능'); await p.fill('#evF1', '오이');
  await shot('ev-member-sheet');
  await p.click('#gtEvSubmit'); await w();
  chk('신청 저장', apps.length === 1 && apps[0].form_data['차량 지원'] === '가능' && apps[0].form_data['못 먹는 음식'] === '오이');
  await view('gtEvListHTML');
  chk('신청 뒤: 신청함 · 입금 확인 전 · [신청 취소]', /신청함/.test(await T('#gtEvList')) && /입금 확인 전/.test(await T('#gtEvList')) && /신청 취소/.test(await T('#gtEvList')));
  await as('m3'); await admin('ev');
  await p.click('#opsAdmin .ops-item >> text=신청자 1');
  chk('운영: 신청자·답·미신청 8명', /나보컬/.test(await T('#evApps')) && /차량 지원: 가능/.test(await T('#evApps')) && /미신청 8명/.test(await T('#evApps')));
  await p.click('#evApps .ops-app button'); await w();
  chk('입금 확인 → 합계', apps[0].paid_at === 'now' && /입금 확인 1명 · 합계 30,000원/.test(await T('#evApps')));
  await shot('ev-admin-apps');
  await as('m1'); await view('gtEvListHTML');
  chk('멤버에게 「입금 확인됨」', /입금 확인됨/.test(await T('#gtEvList')));
  await as('m3'); await admin('ev'); await p.click('#opsAdmin .ops-item >> text=신청 마감'); await w();
  await as('m2'); await view('gtEvListHTML');
  chk('마감 뒤: 신청 버튼 없음', events[0].status === 'closed' && /신청 마감/.test(await T('#gtEvList')) && !(await p.$('#gtEvList .gaa-btn')));

  // ── 2. 팀 배정 ──
  await as('m3'); await admin('draft');
  await p.click('#drNewBtn');
  chk('새 배정: 대상 멤버를 세션별로(보컬 2)', await p.evaluate(() => document.querySelectorAll('#drRoster .ops-pill').length === 9 && /보컬 2/.test(document.querySelector('#drRoster .ops-ros').textContent)));
  await p.click('#drRoster >> text=유베이스');
  await p.fill('#drTitle', '상반기 1차 정기합주'); await p.fill('#drDeadline', day(5));
  await shot('dr-admin-new');
  await p.click('#drStartBtn'); await w();
  chk('시작: 뺀 멤버 제외 8명 · 보컬 카드 단계', draft && draft.status === 'leads' && dm.length === 8 && draft.hide_vocal === true && /1\. 보컬 카드 작성/.test(await T('#drAdmin .ops-steps .on')));
  await as('m1'); await view('gtDraftHTML');
  chk('보컬: 카드 작성 폼 + 홈 「할 일」', !!(await p.$('#drGenre')) && await p.evaluate(() => /보컬 카드를 작성/.test(gtOpsHomeHTML())));
  await p.fill('#drGenre', '모던 록'); await p.fill('#drArtists', '실리카겔'); await p.click('#drLeadBtn'); await w();
  await as('m8'); await view('gtDraftHTML'); await p.fill('#drGenre', '시티팝'); await p.fill('#drArtists', '유키카'); await p.click('#drLeadBtn'); await w();
  chk('보컬 카드 2장 저장', dm.filter(m => m.is_lead && m.genre).length === 2);
  await as('m2'); await view('gtDraftHTML');
  chk('세션 멤버: 카드 단계에선 지망 칸 없음', !(await p.$('#drPick0')) && /보컬들이 카드를 작성/.test(await T('#gtDraft')));
  await as('m3'); await admin('draft'); await p.click('#drNextBtn'); await w();
  chk('지망 받기 시작 + 푸시 요청', draft.status === 'picks' && api.some(x => x.action === 'member_push' && x.kind === 'draft'));
  await as('m2'); await view('gtDraftHTML');
  chk('세션 멤버: 카드에 보컬 이름이 없다(번호·장르만)', /1번/.test(await T('#gtDraft .ops-vcards')) && /모던 록/.test(await T('#gtDraft .ops-vcards')) && !/나보컬|오보컬/.test(await T('#gtDraft')));
  await p.click('#drPickBtn'); chk('1지망 없이 제출 → 안내', /1지망/.test(await T('#drResult')));
  await p.selectOption('#drPick0', '1'); await p.selectOption('#drPick1', '1'); await p.click('#drPickBtn');
  chk('같은 카드 두 번 → 안내', /두 번/.test(await T('#drResult')));
  await p.selectOption('#drPick1', '2');
  await shot('dr-member-pick');
  await p.click('#drPickBtn'); await w();
  chk('지망 저장', JSON.stringify(dm.find(m => m.profile_id === 'm2').picks) === '[1,2]');
  // 나머지 멤버 지망(서버 상태로 바로)
  const setP = (id, pk) => { dm.find(m => m.profile_id === id).picks = pk; };
  setP('m3', [1, 2]); setP('m4', [2]); setP('m5', [1]); setP('m6', [1, 2]); setP('m7', [1, 2]);
  await as('m3'); await admin('draft');
  chk('운영: 지망 제출 6/6', /지망 제출 6\/6/.test(await T('#drAdmin')));
  await p.click('#drNextBtn'); await w();
  chk('배정 단계: 미배정 6명', draft.status === 'assign' && /미배정 6명/.test(await T('#drLeft')));
  await p.click('#drAutoBtn'); await w();
  const tn = (id) => dm.find(m => m.profile_id === id).team_no;
  chk('자동 배정: 1지망 우선 · 자리가 차면 2지망(드럼 둘이 갈림) · 기타는 팀당 2명', tn('m2') === 1 && tn('m3') === 1 && tn('m4') === 2 && tn('m5') === 1 && [tn('m6'), tn('m7')].sort().join() === '1,2', JSON.stringify(dm.map(m => [m.profile_id, m.team_no])));
  chk('빈 자리 표시', /빈 자리: 베이스/.test(await T('#drAdmin')) && /미배정 0명/.test(await T('#drLeft')));
  await p.selectOption('#drAdmin select[data-team="1"]', 'm3'); await w();
  chk('팀장 지정: 고른 사람에게 👑 · 선택 유지', draft.leaders && draft.leaders[1] === 'm3' && await p.evaluate(() => { const t = document.querySelector('#drAdmin select[data-team="1"]'); return t.value === 'm3' && [...t.closest('.ops-team').querySelectorAll('.ops-pill')].filter(x => /👑/.test(x.textContent)).length === 1 && /👑/.test([...t.closest('.ops-team').querySelectorAll('.ops-pill')].find(x => x.title !== undefined && /👑/.test(x.textContent)).textContent); }));
  await shot('dr-admin-assign');
  await p.click('#drAdmin .ops-team >> text=김기타');
  await p.selectOption('#drMoveSel', '2'); await p.click('#drMoveBtn'); await w();
  chk('이름 눌러 팀 옮기기', tn('m2') === 2);
  await p.click('#drFinishBtn'); await w();
  chk('확정 → 팀 2개 등록', draft.status === 'done' && teams.length === 2);
  await as('m2'); await view('gtDraftHTML');
  chk('세션장(이기타)에게 👑 — 보컬에는 없음', /👑 기타 이기타/.test(await T('#gtDraft')) && !/👑 보컬/.test(await T('#gtDraft')));
  chk('멤버: 결과에 보컬 이름 공개 + 내 팀 강조', /오보컬/.test(await T('#gtDraft')) && /김기타/.test(await T('#gtDraft .ops-team.mine')));
  await shot('dr-member-done');

  // ── 3. 당일 시간표 ──
  await as('m3'); await p.evaluate(() => { state.teams = [{ id: 't1', name: '팀 나보컬', members: [{ session: '보컬', memberId: 'm1', leader: true }] }]; }); await admin('sheet');
  await p.click('#rsNewBtn');
  await p.fill('#rsTitle', '3월 정기공연'); await p.fill('#rsDate', day(3)); await p.fill('#rsPlace', '클럽 FF'); await p.fill('#rsNote', '악기·셋리스트 챙기기');
  await p.fill('#rsRows .ops-q:nth-child(1) input[type=time]', '13:00');
  await p.click('#rsAddRow');
  await p.fill('#rsRows .ops-q:nth-child(2) input[type=time]', '14:00'); await p.selectOption('#rsRows .ops-q:nth-child(2) select:nth-of-type(2)', 't1');
  await p.evaluate(() => { state.teams.push({ id: 't2', name: '팀 오보컬', songs: [{ title: '곡A' }, { title: '곡B' }], members: [{ session: '보컬', memberId: 'm8' }] }); });
  await p.click('#rsFromTeams');
  chk('팀 목록에서 가져오기: 없는 팀만 공연 줄로 · 연습곡은 메모', await p.evaluate(() => { const r = state.opsRsRows; return r.length === 4 && r[2].team_id === 't1' && r[3].team_id === 't2' && r[3].kind === 'show' && r[3].note === '곡A, 곡B'; }));
  await p.evaluate(() => { state.opsRsRows.splice(2, 2); document.getElementById('rsRows').innerHTML = _rsEditRowsHTML(); });
  await shot('rs-admin-form');
  await p.click('#rsPubBtn'); await w();
  chk('시간표 공개 저장(2줄) + 푸시 요청', sheets.length === 1 && sheets[0].status === 'published' && sheets[0].rows.length === 2 && sheets[0].rows[1].team_id === 't1' && api.some(x => x.action === 'member_push' && x.kind === 'sheet' && x.changed === false));
  await as('m1'); await p.evaluate(() => { state.teams = [{ id: 't1', name: '팀 나보컬', members: [{ session: '보컬', memberId: 'm1', leader: true }] }]; });
  chk('멤버 홈 카드 D-3', await p.evaluate(() => /D-3/.test(gtOpsHomeHTML()) && /3월 정기공연/.test(gtOpsHomeHTML())));
  await view('gtRunSheetHTML');
  chk('시간표: 시각순 · 내 팀 줄 「내 순서」', await p.evaluate(() => { const r = [...document.querySelectorAll('#gtRunSheet .ops-rs-row')]; return r.length === 2 && /13:00/.test(r[0].textContent) && r[1].classList.contains('mine') && /내 순서/.test(r[1].textContent) && !/변경/.test(r[1].textContent); }));
  await p.click('#gtLateBtn'); await p.click('#lateBtn');
  chk('늦어요: 시간 없으면 안내', /도착 시간/.test(await T('#lateResult')));
  await p.fill('#lateEta', '14:20'); await p.click('#lateBtn'); await w();
  chk('지각 알림 저장', lates.length === 1 && lates[0].eta === '14:20');
  await view('gtRunSheetHTML');
  chk('보낸 뒤: 「지각 알림 보냄」 + 취소', /지각 알림 보냄 · 14:20/.test(await T('#gtRunSheet')));
  await as('m3'); await p.evaluate(() => { state.teams = [{ id: 't1', name: '팀 나보컬', members: [{ session: '보컬', memberId: 'm1', leader: true }] }]; }); await admin('sheet');
  chk('운영: 지각 알림 목록', /나보컬 · 14:20/.test(await T('#opsAdmin .ops-lates')));
  await p.click('#opsAdmin .ops-item >> text=수정');
  await p.fill('#rsRows .ops-q:nth-child(2) input[type=time]', '14:30'); await p.click('#rsPubBtn'); await w();
  chk('공개 뒤 수정 → 「바뀌었어요」 푸시 요청', api.some(x => x.action === 'member_push' && x.kind === 'sheet' && x.changed === true));
  await as('m1'); await p.evaluate(() => { state.teams = [{ id: 't1', name: '팀 나보컬', members: [{ session: '보컬', memberId: 'm1', leader: true }] }]; }); await view('gtRunSheetHTML');
  chk('멤버: 바뀐 줄에 「변경」', await p.evaluate(() => { const r = [...document.querySelectorAll('#gtRunSheet .ops-rs-row')]; return /14:30/.test(r[1].textContent) && /변경/.test(r[1].textContent) && !/변경/.test(r[0].textContent); }));
  await shot('rs-member');
  await as('m2');
  chk('일반 멤버는 운영 화면 못 봄', await p.evaluate(async () => { state.adminTab = 'opsm'; const b = document.getElementById('opsTestBox'); await renderAdminOpsmSection(b); return /세션장 이상/.test(b.textContent); }));
  chk('페이지 오류 없음', errs.length === 0, errs.join(' | '));
  console.log(`\n결과: ${pass + fail}개 중 ${pass} 통과`);
  await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
