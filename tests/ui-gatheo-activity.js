// 활동 구분 · 반기 조사(2026-12-30): 조사 시트(갈래 질문) → 응답 저장 → 운영진 배치표(응답대로 채우기·옮기기) → 확정 → 멤버 공개·칩.
// 실행: (repo 루트 서빙) python3 -m http.server 8765 & node tests/ui-gatheo-activity.js   (캡처: SHOT_DIR=<폴더> [DARK=1])
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const chk = (l, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${l}${x ? '  [' + x + ']' : ''}`); c ? pass++ : fail++; };
const PORT = process.env.PORT || 8765, SHOT = process.env.SHOT_DIR || '';
const MEMBERS = [
  ['m1', '나보컬', '보컬', '일반'], ['m2', '김기타', '기타', '일반'], ['m3', '이기타', '기타', '세션장'], ['m4', '박베이스', '베이스', '일반'], ['m5', '최키보드', '키보드', '일반'],
  ['m6', '정드럼', '드럼', '일반'], ['m7', '한드럼', '드럼', '일반'], ['m8', '오보컬', '보컬', '일반'], ['m9', '유기타', '기타', '일반'], ['m10', '운영자', '보컬', '운영 총괄'],
].map(([id, name, instruments, role]) => ({ id, name, instruments, role, status: 'approved', kakao_id: 'k-' + id }));
(async () => {
  const br = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const ctx = await br.newContext({ viewport: { width: 420, height: 900 }, timezoneId: 'Asia/Seoul', locale: 'ko-KR', deviceScaleFactor: SHOT ? 2 : 1 });
  const p = await ctx.newPage();
  const api = []; let who = 'm1';
  let term = null; const rows = {};
  const roleOf = (id) => MEMBERS.find(m => m.id === id).role;
  await p.route('**://**', async r => {
    const u = new URL(r.request().url());
    if (u.hostname !== '127.0.0.1') return r.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    if (u.pathname !== '/gatheo-api') return r.continue();
    const body = JSON.parse(r.request().postData() || '{}'); api.push(body);
    const send = (status, obj) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(obj) });
    const mgr = roleOf(who) !== '일반', sup = roleOf(who) === '운영 총괄';
    if (body.action === 'ping') return send(200, { ok: true });
    if (body.action === 'act_state') {
      if (!term) return send(200, { ok: true, term: null, mgr, sup });
      const all = Object.values(rows);
      const board = mgr ? all : (term.status === 'confirmed' ? all.filter(x => x.category).map(({ profile_id, category, session, sub }) => ({ profile_id, category, session, sub })) : []);
      return send(200, { ok: true, term, mine: rows[who] || null, board, mgr, sup });
    }
    if (body.action === 'act_term_save') { if (!sup) return send(403, { ok: false, message: '권한 없음' }); term = Object.assign({ status: 'open' }, term || {}, { id: body.id, title: body.title, closes_on: body.closes_on, teams: { regular: +body.teams.regular, beginner: +body.teams.beginner } }, body.status ? { status: body.status } : {}); return send(200, { ok: true, term }); }
    if (body.action === 'act_answer') { rows[who] = Object.assign({ profile_id: who, category: null, session: null, sub: null }, rows[who] || {}, { answer: body.answer, answered_at: 'now' }); return send(200, { ok: true }); }
    if (body.action === 'act_place') { if (!mgr) return send(403, { ok: false }); body.items.forEach(it => { rows[it.profile_id] = Object.assign({ profile_id: it.profile_id, answer: null }, rows[it.profile_id] || {}, { category: it.category, session: it.category ? it.session : null, sub: it.category === 'free' ? it.sub : null, placed_at: 'now' }); }); return send(200, { ok: true, placed: body.items.length }); }
    if (body.action === 'act_confirm') { if (!sup) return send(403, { ok: false }); term.status = body.confirmed === false ? 'closed' : 'confirmed'; return send(200, { ok: true, status: term.status }); }
    if (body.action === 'act_sub') { const x = rows[who]; if (!x || x.category !== 'free') return send(409, { ok: false, message: '자유·휴식 구분인 멤버만' }); x.sub = body.sub; return send(200, { ok: true }); }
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
    state.user = { nickname: m.name, name: m.name, kakaoId: m.kakao_id, authType: 'kakao', role: m.role }; state.myProfile = m; state.cachedMembers = MEMBERS; state.bandProfile = null;
    localStorage.setItem('gaa_session', JSON.stringify({ t: 's-' + id, e: Date.now() + 86400e3, k: m.kakao_id }));
    document.querySelectorAll('body > .container > *, #portal-page').forEach(el => el.classList.add('hidden'));
    const main = document.getElementById('main-content'); main.classList.remove('hidden');
    let box = document.getElementById('actTestBox'); if (!box) { box = document.createElement('div'); box.id = 'actTestBox'; box.style.padding = '12px'; main.prepend(box); }
    box.innerHTML = '';
  }, { id, MEMBERS, dark: !!process.env.DARK }); await p.evaluate(() => gtActLoad()); };
  const shot = async (name, sel) => { if (!SHOT) return; await p.waitForTimeout(350); const el = sel ? await p.$(sel) : null; await (el || p).screenshot({ path: `${SHOT}/${name}.png` }); };
  const admin = async () => { await p.evaluate(async () => { state.adminTab = 'activity'; await renderAdminActivitySection(document.getElementById('actTestBox')); }); };
  // renderGatheOAdmin 은 관리자 탭 컨테이너를 다시 그린다 — 테스트 상자로 돌린다
  await p.evaluate(() => { window.renderGatheOAdmin = () => { state.adminTab = 'activity'; return renderAdminActivitySection(document.getElementById('actTestBox')); }; });

  // 1. 조사가 없을 때
  await as('m1');
  chk('조사 없음: 마이 줄 없음', await p.evaluate(() => gtActRowHTML() === ''));
  await as('m10'); await admin();
  chk('조사 없음: 운영 총괄에게 [조사 열기] 폼', await p.evaluate(() => !!document.querySelector('#actTermForm') && /조사 열기/.test(document.querySelector('#actTermForm button').textContent)));
  await p.evaluate(() => { const d = new Date(Date.now() + 7 * 86400e3).toLocaleDateString('en-CA'); document.getElementById('actTermClose').value = d; document.querySelector('#actTermForm button').click(); });
  await p.waitForTimeout(500);
  chk('조사 열기 → 조사 중 칩 · 대상 10명', term && term.status === 'open' && await p.evaluate(() => /조사 중/.test(document.querySelector('#actAdmin').textContent) && document.querySelector('#actAdmin .act-tiles b').textContent === '10'));

  // 2. 멤버 응답 — 갈래 질문
  await as('m1');
  chk('마이 줄: 조사 응답하기', await p.evaluate(() => /조사 응답하기/.test(gtActRowHTML())));
  await p.evaluate(() => gtActSheet());
  const vis = () => p.evaluate(() => [...document.querySelectorAll('#gtActForm [data-if]')].filter(e => !e.hidden).map(e => e.dataset.if).join(','));
  chk('처음엔 활동 여부만', await vis() === '');
  await p.click('#gtActForm input[name=actActive][value=y]');
  chk('활동 → 비기너 소속 질문', await vis() === 'active');
  await p.click('#gtActForm input[name=actBeg][value=n]');
  chk('비기너 아님 → 세션 변경·참여 유형', await vis() === 'active,nobeg,kind');
  await p.click('#gtActSubmit');
  chk('빠진 답은 폼 안에서 안내', await p.evaluate(() => /골라주세요/.test(document.getElementById('gtActResult').textContent)));
  await shot('survey-sheet');
  await p.click('#gtActForm input[name=actChange][value=n]'); await p.click('#gtActForm input[name=actKind][value=regular]');
  api.length = 0; await p.click('#gtActSubmit'); await p.waitForTimeout(500);
  const sent = api.find(b => b.action === 'act_answer');
  chk('응답 저장(정기 희망)', sent && sent.answer.active === true && sent.answer.beginner === false && sent.answer.change === false && sent.answer.kind === 'regular');
  chk('응답 뒤: 마이 줄 「응답 완료」', await p.evaluate(() => /응답 완료/.test(gtActRowHTML()) && !document.getElementById('gtSheet')));
  // 나머지 멤버 응답(서버 상태에 직접)
  const put = (id, answer) => { rows[id] = { profile_id: id, answer, answered_at: 'now', category: null, session: null, sub: null }; };
  put('m2', { active: true, beginner: false, change: false, kind: 'free' });
  put('m4', { active: false, back: 'maybe', reason: '이직 준비' });
  put('m5', { active: true, beginner: true, graduate: false });
  put('m6', { active: true, beginner: false, change: true, want_session: '베이스', to_beginner: true, kind: 'regular' });
  put('m7', { active: true, beginner: true, graduate: true, kind: 'regular' });
  await as('m4'); await p.evaluate(() => gtActSheet());
  chk('응답 수정: 비활동 갈래(사유·복귀 의향)가 채워져 열림', await vis() === 'inactive,inactive' && await p.evaluate(() => document.getElementById('actReason').value === '이직 준비' && document.querySelector('#gtActForm input[name=actBack]:checked').value === 'maybe'));
  await p.evaluate(() => gtSheetClose());

  // 3. 확정 전: 일반 멤버에겐 배치표가 없다
  await as('m2');
  chk('확정 전: 멤버는 배치표·칩 없음', await p.evaluate(() => state.activity.board.length === 0 && gtActChip(state.cachedMembers[1]) === '' && !/확정 배치표/.test(gtActMyHTML())));

  // 4. 세션장: 배치
  await as('m3'); await admin();
  chk('세션장: 사유까지 보임 · 조사 설정/확정 버튼은 없음', await p.evaluate(() => /이직 준비/.test(document.getElementById('actTestBox').textContent) && !document.getElementById('actTermFold') && !/확정 · 멤버에게 공개/.test(document.getElementById('actTestBox').textContent)));
  chk('응답대로 채우기: 세션 변경 희망자(1명)는 빼고 5명', await p.evaluate(() => /5명/.test(document.getElementById('actFillBtn').textContent)));
  await p.click('#actFillBtn'); await p.waitForTimeout(600);
  chk('채운 결과: 정기·자유·휴식·비기너', rows.m1.category === 'regular' && rows.m1.session === '보컬' && rows.m2.category === 'free' && rows.m2.sub === 'free' && rows.m4.sub === 'rest' && rows.m5.category === 'beginner' && rows.m7.category === 'regular' && !rows.m6.category);
  chk('협의 필요 1명(세션 변경 희망)', await p.evaluate(() => /협의 필요 1명/.test(document.getElementById('actTestBox').textContent) && /세션 변경 희망 → 베이스 · 비기너 합류/.test(document.getElementById('actTestBox').textContent)));
  await p.evaluate(() => gtActMoveSheet('m6'));
  chk('옮기기 시트: 희망 세션이 기본값', await p.evaluate(() => document.getElementById('actMoveSes').value === '베이스'));
  await p.click('#actMove input[name=actMoveCat][value=beginner]'); await p.click('#actMove button.gaa-btn-primary'); await p.waitForTimeout(600);
  chk('옮기기 저장: 비기너 · 베이스', rows.m6.category === 'beginner' && rows.m6.session === '베이스');
  // 응답 없는 멤버도 배치(신규 멤버)
  await p.evaluate(() => gtActMoveSheet('m8')); await p.click('#actMove input[name=actMoveCat][value=regular]'); await p.click('#actMove button.gaa-btn-primary'); await p.waitForTimeout(600);
  chk('미응답 멤버도 배치 가능', rows.m8.category === 'regular' && rows.m8.session === '보컬' && !rows.m8.answer);
  chk('배치표: 정기 보컬 2/4 · 미응답 4명', await p.evaluate(() => { const b = document.getElementById('gtActBoard'); const cells = [...b.children]; return /2\/4/.test(cells[5].textContent) && /미응답 4명/.test(document.getElementById('actTestBox').textContent); }));
  await shot('admin-board', '#actTestBox');

  // 5. 운영 총괄: 확정 → 멤버 공개
  await as('m10'); await admin();
  await p.evaluate(() => [...document.querySelectorAll('#actAdmin .act-acts button')].find(b => /확정 · 멤버에게 공개/.test(b.textContent)).click()); await p.waitForTimeout(600);
  chk('확정', term.status === 'confirmed' && await p.evaluate(() => /확정 취소/.test(document.getElementById('actTestBox').textContent)));
  await as('m2');
  chk('확정 뒤: 멤버 목록 칩 · 마이 줄', await p.evaluate(() => /정기/.test(gtActChip(state.cachedMembers[0])) && /자유/.test(gtActChip(state.cachedMembers[1])) && /휴식/.test(gtActChip(state.cachedMembers[3])) && /자유 · 기타/.test(gtActRowHTML())));
  await p.evaluate(() => { document.getElementById('actTestBox').innerHTML = gtActMyHTML(); });
  chk('마이 › 활동 구분: 내 구분 · 배치표(내 이름 강조) · 답은 안 내려옴', await p.evaluate(() => { const t = document.getElementById('actTestBox'); return /확정 배치표/.test(t.textContent) && t.querySelector('.act-chip.me').textContent === '김기타' && !!t.querySelector('.act-chip.rest') && state.activity.board.every(r => !('answer' in r)); }));
  await shot('member-my', '#actTestBox');
  await p.evaluate(() => { window.renderMypageSubView = () => { document.getElementById('actTestBox').innerHTML = gtActMyHTML(); }; });
  await p.evaluate(() => [...document.querySelectorAll('#gtActMy .gt-att-seg button')].find(b => /휴식/.test(b.textContent)).click()); await p.waitForTimeout(600);
  chk('자유 → 휴식 직접 변경', rows.m2.sub === 'rest' && await p.evaluate(() => /휴식 · 기타/.test(gtActRowHTML())));
  await as('m1'); await p.evaluate(() => { document.getElementById('actTestBox').innerHTML = gtActMyHTML(); });
  chk('정기 멤버에겐 자유·휴식 전환 없음', await p.evaluate(() => !document.querySelector('#gtActMy .gt-att-seg') && /정기 · 보컬/.test(document.getElementById('gtActMy').textContent)));
  // 6. 가입 승인에 구분 선택
  await as('m3');
  await p.evaluate(() => { window.__upd = []; supabaseClient = { from: (t) => ({ update: (v) => ({ eq: async (c, id) => { window.__upd.push([t, v, id]); return { error: null }; } }) }) };
    window.fetchMembers = async () => state.allMembers; window.renderAdminMemberListEl = () => {}; window.render = () => {};
    state.allMembers = [{ id: 'n1', name: '새멤버', instruments: '드럼, 기타', status: 'pending' }, { id: 'n2', name: '둘멤버', instruments: '보컬', status: 'pending' }]; });
  await p.evaluate(() => approveMember('n1'));
  chk('승인 → 구분 시트(가입 세션이 기본값) · 아직 승인 전', await p.evaluate(() => !!document.getElementById('actApprove') && document.getElementById('actApproveSes').value === '드럼' && window.__upd.length === 0));
  await p.click('#actApproveBtn');
  chk('구분을 안 고르면 안내', await p.evaluate(() => /구분을 골라주세요/.test(document.getElementById('actApproveResult').textContent) && window.__upd.length === 0));
  await p.click('#actApprove input[name=actApproveCat][value=beginner]'); await p.click('#actApproveBtn'); await p.waitForTimeout(600);
  chk('승인 + 배치(비기너 · 드럼)', await p.evaluate(() => window.__upd.length === 1 && window.__upd[0][1].status === 'approved' && window.__upd[0][2] === 'n1') && rows.n1 && rows.n1.category === 'beginner' && rows.n1.session === '드럼');
  await p.evaluate(() => approveMember('n2')); await p.evaluate(() => [...document.querySelectorAll('#actApprove button')].find(b => /나중에/.test(b.textContent)).click()); await p.waitForTimeout(400);
  chk('「구분은 나중에」: 승인만', await p.evaluate(() => window.__upd.length === 2 && window.__upd[1][2] === 'n2') && !rows.n2);
  chk('넘침·오류 없음', errs.length === 0 && await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), errs.join(' | '));
  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  await br.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
