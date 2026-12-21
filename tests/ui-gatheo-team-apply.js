// 게더링 일정표 「팀으로 신청」(2026-11-03) UI 스모크 — 내 팀 시트·팀원 일괄 신청/취소·합산
// 외부인 테스트(ui-gatheo-guests.js)와 같은 가짜 supabase 하네스
// 실행: (repo 루트 서빙) python3 -m http.server 8765 & NODE_PATH=<scratchpad>/node_modules node tests/ui-gatheo-team-apply.js
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const chk = (l, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${l}${x ? '  [' + x + ']' : ''}`); c ? pass++ : fail++; };
const PORT = process.env.PORT || 8765;
const ME = 'a0000000-0000-4000-8000-000000000001', OTHER = 'b0000000-0000-4000-8000-000000000002', THIRD = 'c0000000-0000-4000-8000-000000000003', OUTSIDER = 'd0000000-0000-4000-8000-000000000004';
const DATE = '2026-11-20', KEY = 'slot|1부|19:00';
const TABLES = {
  profiles: [
    { id: ME, kakao_id: 'k-me', name: '홍길동', status: 'approved', role: '일반', instruments: '기타', created_at: '2026-01-01T00:00:00Z' },
    { id: OTHER, kakao_id: 'k-other', name: '김영희', status: 'approved', role: '일반', instruments: '보컬', created_at: '2026-01-01T00:00:00Z' },
    { id: THIRD, kakao_id: 'k-third', name: '박철수', status: 'approved', role: '일반', instruments: '드럼', created_at: '2026-01-01T00:00:00Z' },
    { id: OUTSIDER, kakao_id: 'k-out', name: '이외부', status: 'approved', role: '일반', instruments: '베이스', created_at: '2026-01-01T00:00:00Z' },
  ],
  teams: [
    { id: 't1', name: '록 1팀', members: [{ session: '기타', memberId: ME, leader: true }, { session: '보컬', memberId: OTHER }, { session: '드럼', memberId: THIRD }], created_at: '2026-10-01T00:00:00Z' },
    { id: 't2', name: '지난 팀', end_date: '2026-10-01', members: [{ session: '기타', memberId: ME }], created_at: '2026-09-01T00:00:00Z' },
    { id: 't3', name: '남의 팀', members: [{ session: '베이스', memberId: OUTSIDER }], created_at: '2026-10-01T00:00:00Z' },
  ],
  schedules: [{ id: 's1', date: DATE, group_name: '1부', start_time: '19:00', end_time: '20:00', team_name: '', members: [], songs: [], note: '', allow_guests: true }],
  schedule_attendees: [
    { id: 'a1', schedule_date: DATE, profile_id: ME, group_name: KEY },
  ],
  schedule_guests: [{ id: 'g1', schedule_date: DATE, slot_key: KEY, host_profile_id: OTHER, guest_count: 2, guest_names: '친구A, 친구B' }],
};
const FAKE_SB = `
(function () {
  const T = ${JSON.stringify(TABLES)};
  window.__sbCalls = [];
  function builder(table) {
    const st = { table, op: 'select', filters: [], payload: null, single: false };
    const b = {};
    const chain = (k, f) => { b[k] = (...a) => { f(...a); return b; }; };
    chain('select', () => {}); chain('insert', (row) => { st.op = 'insert'; st.payload = row; }); chain('update', (row) => { st.op = 'update'; st.payload = row; });
    chain('delete', () => { st.op = 'delete'; }); chain('upsert', (row) => { st.op = 'insert'; st.payload = row; });
    chain('eq', (c, v) => st.filters.push(r => r[c] === v)); chain('neq', (c, v) => st.filters.push(r => r[c] !== v));
    chain('in', (c, vs) => st.filters.push(r => vs.includes(r[c]))); chain('is', (c, v) => st.filters.push(r => r[c] == v));
    chain('not', () => {}); chain('lt', () => {}); chain('gte', () => {}); chain('lte', () => {}); chain('gt', () => {});
    chain('order', () => {}); chain('limit', () => {}); chain('range', () => {}); chain('maybeSingle', () => { st.single = true; }); chain('single', () => { st.single = true; });
    b.then = (res, rej) => {
      const rows = (T[table] || (T[table] = []));
      const hit = rows.filter(r => st.filters.every(f => f(r)));
      window.__sbCalls.push({ table, op: st.op, payload: st.payload, n: hit.length });
      let data = null, error = null;
      if (st.op === 'select') data = st.single ? (hit[0] || null) : hit;
      else if (st.op === 'insert') { const mk = (pl) => Object.assign({ id: 'new-' + Math.random().toString(36).slice(2, 8), created_at: new Date().toISOString() }, pl); const added = (Array.isArray(st.payload) ? st.payload : [st.payload]).map(mk); added.forEach(r => rows.push(r)); data = st.single ? added[0] : added; }
      else if (st.op === 'update') { hit.forEach(r => Object.assign(r, st.payload)); data = hit; }
      else if (st.op === 'delete') { hit.forEach(r => rows.splice(rows.indexOf(r), 1)); data = hit; }
      return Promise.resolve({ data, error }).then(res, rej);
    };
    return b;
  }
  window.__fakeSb = { from: builder,
    auth: { signOut: async () => ({}), getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => {} };
})();`;

(async () => {
  const br = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const ctx = await br.newContext({ viewport: { width: 420, height: 950 }, timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date('2026-11-03T10:00:00+09:00'));
  await p.route('**://**', async r => { const u = new URL(r.request().url()); return u.hostname === '127.0.0.1' ? r.continue() : r.fulfill({ status: 200, contentType: 'application/javascript', body: '' }); });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => d.accept());
  await p.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1200);
  await p.addScriptTag({ content: FAKE_SB });
  await p.evaluate(() => {
    document.getElementById('portalLoadingScreen')?.remove(); document.getElementById('bgm-player')?.remove(); applyTheme('light');
    supabaseClient = window.__fakeSb;
    state.user = { nickname: '홍길동', kakaoId: 'k-me', authType: 'kakao', role: '일반' };
    loginUI('홍길동');
  });
  await p.waitForTimeout(900);
  await p.evaluate(() => setMemberTab('schedule'));
  await p.waitForTimeout(1200);
  const slotBtnText = () => p.evaluate(() => (document.querySelector('[id^="schedDay-"] .status-badge') || {}).textContent || '');

  chk('슬롯 줄에 [👥 팀] 버튼(내 진행 중 팀 있음)', await p.evaluate(() => { const b = document.querySelector('.gt-team-btn'); return !!b && /팀/.test(b.textContent); }));
  let t = await slotBtnText();
  chk('처음: 멤버 1 + 외부 2 = 3명', /3명/.test(t), t);

  await p.evaluate(() => document.querySelector('.gt-team-btn').click());
  await p.waitForTimeout(300);
  chk('시트: 내 진행 중 팀만(록 1팀) — 지난 팀·남의 팀 제외', await p.evaluate(() => { const c = [...document.querySelectorAll('#gtSheet .gt-team-apply')]; return c.length === 1 && /록 1팀/.test(c[0].textContent) && !/지난 팀|남의 팀/.test(document.getElementById('gtSheet').textContent); }));
  chk('팀 카드: 1/3명 신청됨, 👑 팀장 먼저, 내 칩 ✓, [팀 전체 신청 (+2명)] + [팀 전체 취소]', await p.evaluate(() => { const c = document.querySelector('#gtSheet .gt-team-apply'); const chips = [...c.querySelectorAll('.gt-att-chip')]; return /1\/3명/.test(c.textContent) && chips[0].textContent.includes('👑') && chips[0].textContent.includes('홍길동 ✓') && /\+2명/.test(c.querySelector('.gaa-btn-primary').textContent) && !!c.querySelector('.gaa-btn-danger'); }));

  // 팀 전체 신청
  await p.evaluate(() => document.querySelector('#gtSheet .gt-team-apply .gaa-btn-primary').click());
  await p.waitForTimeout(900);
  const ins = await p.evaluate(() => window.__sbCalls.find(c => c.table === 'schedule_attendees' && c.op === 'insert'));
  chk('schedule_attendees 에 미신청 팀원 2명만 insert(슬롯 키 동일)', !!ins && Array.isArray(ins.payload) && ins.payload.length === 2 && ins.payload.every(r => r.group_name === KEY && r.schedule_date === DATE) && ins.payload.map(r => r.profile_id).sort().join() === [OTHER, THIRD].sort().join(), JSON.stringify(ins && ins.payload));
  chk('시트 닫힘', await p.evaluate(() => !document.getElementById('gtSheet')));
  t = await slotBtnText();
  chk('슬롯 수 멤버 3 + 외부 2 = 5명', /5명/.test(t), t);
  await p.evaluate(() => document.querySelector('[id^="schedDay-"] .status-badge').click());
  chk('명단 팀장별: 「👑 홍길동 · 록 1팀 3」', await p.evaluate(() => { gtAttMode('leader'); const h = [...document.querySelectorAll('.gt-att-h')].map(x => x.textContent).join(' | '); return /홍길동/.test(h) && /록 1팀/.test(h) && /3/.test(h); }));

  // 다시 열면 모두 신청됨
  await p.evaluate(() => document.querySelector('.gt-team-btn').click());
  await p.waitForTimeout(300);
  chk('재진입: 3/3명 · [모두 신청됨] 비활성', await p.evaluate(() => { const c = document.querySelector('#gtSheet .gt-team-apply'); const b = c.querySelector('.gaa-btn-primary'); return /3\/3명/.test(c.textContent) && b.disabled && /모두 신청됨/.test(b.textContent); }));
  // 팀 전체 취소
  await p.evaluate(() => document.querySelector('#gtSheet .gt-team-apply .gaa-btn-danger').click());
  await p.waitForTimeout(900);
  chk('schedule_attendees delete — 팀원 3명 행', await p.evaluate(() => { const d = window.__sbCalls.find(c => c.table === 'schedule_attendees' && c.op === 'delete'); return !!d && d.n === 3; }));
  t = await slotBtnText();
  chk('취소 후 외부 2명만(2명)', /2명/.test(t) && !/5명/.test(t), t);

  // 신청 기간 밖: 신청 비활성, 취소는 가능
  await p.evaluate(() => { state.schedules.forEach(x => { x.signup_close = '2026-11-01T00:00:00+09:00'; }); renderMemberPanel(); });
  await p.waitForTimeout(900);
  await p.evaluate(() => document.querySelector('.gt-team-btn').click());
  await p.waitForTimeout(300);
  chk('마감 뒤: 안내문 + [팀 전체 신청] 비활성', await p.evaluate(() => /취소만 할 수 있어요/.test(document.getElementById('gtSheet').textContent) && document.querySelector('#gtSheet .gt-team-apply .gaa-btn-primary').disabled));
  await p.evaluate(() => gtSheetClose());

  // 팀 없는 멤버 → 버튼 없음
  await p.evaluate(() => { state.teams = state.teams.filter(x => x.id !== 't1'); renderMemberPanel(); });
  await p.waitForTimeout(900);
  chk('진행 중 팀이 없으면 [팀] 버튼 없음', await p.evaluate(() => !document.querySelector('.gt-team-btn')));

  // 용병(2026-12-08): 팀 구성 폼에서 멤버가 아닌 사람을 이름으로 추가
  await p.evaluate(() => setMemberTab('teams'));
  await p.waitForTimeout(700);
  await p.evaluate(() => editTeam('t3'));
  await p.waitForTimeout(400);
  await p.evaluate(() => addTeamSlot());
  const gi = await p.evaluate(() => document.querySelectorAll('#teamSlots .team-slot-row').length - 1);
  const row = p.locator('#teamSlots .team-slot-row').nth(gi);
  await row.locator('.slot-session-input').selectOption('기타');
  // 세션은 고르기 · 멤버는 세션별 묶음 + 이름순 · 숨김 멤버 제외(2026-12-22)
  {
    const r = await p.evaluate((i) => {
      const row = document.querySelectorAll('#teamSlots .team-slot-row')[i];
      const ses = row.querySelector('.slot-session-input'), mem = row.querySelector('.slot-member-select');
      const groups = [...mem.querySelectorAll('optgroup')].map(g => ({ label: g.label.replace(/ \(\d+\)$/, ''), names: [...g.children].map(o => o.textContent.replace(/ \(.*$/, '')) }));
      const hid = { ...state.cachedMembers[0], id: 'hid-x', name: '숨김테스트', hidden: true };
      state.cachedMembers.push(hid); renderTeamSlots();
      const shown = [...document.querySelectorAll('#teamSlots .slot-member-select')[i].options].some(o => o.value === 'hid-x');
      state.cachedMembers.pop(); renderTeamSlots();
      return { tag: ses.tagName, opts: [...ses.options].map(o => o.value).join(','), first: groups[0] && groups[0].label,
        sorted: groups.every(g => g.names.join('|') === [...g.names].sort((a, b) => a.localeCompare(b, 'ko')).join('|')), n: groups.length, shown };
    }, gi);
    chk('세션은 선택 칸(보컬·기타·베이스·키보드·드럼)', r.tag === 'SELECT' && r.opts === ',보컬,기타,베이스,키보드,드럼', r.opts);
    chk('멤버는 세션별 묶음 · 고른 세션 먼저 · 이름순', r.n >= 1 && r.first === '기타' && r.sorted, JSON.stringify(r));
    chk('숨김 멤버는 선택지에 없음', r.shown === false);
    const g2 = await p.evaluate(() => { const el = document.createElement('div'); el.innerHTML = '<select>' + _memberGroupsHTML(state.cachedMembers, m => `<option value="M:${m.id}">${m.name}</option>`) + '</select>';
      const gs = [...el.querySelectorAll('optgroup')]; return gs.length >= 1 && gs.every(g => /^(보컬|기타|베이스|키보드|드럼|그 외) \(\d+\)$/.test(g.label)) && el.querySelectorAll('option').length === state.cachedMembers.length; });
    chk('예약 참여 멤버 선택지도 세션별 묶음(공용 부품)', g2);
  }
  chk('멤버 셀렉트에 「용병」 선택지', await row.locator('.slot-member-select option[value="__guest"]').count() === 1);
  await row.locator('.slot-member-select').selectOption('__guest');
  chk('용병을 고르면 이름 입력칸', await p.locator('#teamSlots .team-slot-row').nth(gi).locator('.slot-guest-input').count() === 1);
  await p.evaluate(() => saveTeam()); await p.waitForTimeout(300);
  chk('이름 없이 저장하면 막힘', await p.evaluate(() => !!document.getElementById('teamSlots')));
  await p.locator('#teamSlots .team-slot-row').nth(gi).locator('.slot-guest-input').fill('최용병');
  await p.evaluate(() => saveTeam()); await p.waitForTimeout(900);
  const saved = await p.evaluate(() => (window.__sbCalls.filter(c => c.table === 'teams' && c.op === 'update').pop() || {}).payload);
  const gs = saved && (saved.members || []).find(m => m.guest);
  chk('저장: guest 슬롯(memberId 없음 · 이름)', !!gs && gs.memberId === null && gs.memberName === '최용병' && gs.session === '기타', JSON.stringify(gs));
  chk('기존 멤버 슬롯은 그대로', !!saved && saved.members.some(m => m.memberId === 'd0000000-0000-4000-8000-000000000004' && !m.guest));
  const chip = await p.evaluate(() => (document.querySelector('#team-t3 .team-slot.guest') || {}).textContent || '');
  chk('팀 카드에 용병 칩', /최용병/.test(chip) && /용병/.test(chip), chip);
  chk('용병은 팀 신청 대상(멤버 id)에 없음', await p.evaluate(() => _teamMemberIds(state.teams.find(t => t.id === 't3')).length === 1));
  await p.evaluate(() => editTeam('t3')); await p.waitForTimeout(300);
  chk('다시 열면 용병 이름 유지', await p.evaluate(() => (document.querySelector('#teamSlots .slot-guest-input') || {}).value === '최용병'));

  // 용병 → 일정표 팀 신청 때 내 외부인 줄에 자동 반영 / 예약 「기타」 칸 자동 작성
  await p.evaluate(() => { hideTeamForm(); state.teams.push({ id: 't9', name: '용병 팀', members: [{ session: '기타', memberId: _gtMe().id, leader: true }, { session: '드럼', memberId: null, memberName: '최용병', guest: true }, { session: '건반', memberId: null, memberName: '한용병', guest: true }], created_at: '2026-11-01T00:00:00Z' }); state.schedules.forEach(x => { x.capacity = null; x.team_capacity = null; x.signup_close = null; }); });
  const K = 'slot|1부|19:00';
  const before = await p.evaluate(([d, k]) => ({ att: (((state.scheduleSlotAttendees || {})[d] || {})[k] || []).length, g: _guestTotal(_slotGuests(d, k)) }), [DATE, K]);
  await p.evaluate(() => setMemberTab('schedule')); await p.waitForTimeout(600);
  await p.evaluate(([d]) => gtTeamApplySheet(d, '1부', '19:00'), [DATE]); await p.waitForTimeout(300);
  chk('시트: 용병 안내 줄', /용병 2명\(최용병, 한용병\)은 외부인으로 함께 신청/.test(await p.evaluate(() => (document.querySelector('.gt-team-apply[data-team="t9"]') || {}).textContent || '')));
  await p.evaluate(([d, k]) => gtTeamApply(d, k, 't9'), [DATE, K]); await p.waitForTimeout(700);
  const after = await p.evaluate(([d, k]) => ({ att: (((state.scheduleSlotAttendees || {})[d] || {})[k] || []).length, g: _guestTotal(_slotGuests(d, k)), mine: (_slotGuests(d, k).find(x => x.host_profile_id === _gtMe().id) || {}).guest_names }), [DATE, K]);
  chk('팀 신청: 멤버 +1 · 외부 +2(내 줄에 이름)', after.att === before.att + 1 && after.g === before.g + 2 && /최용병, 한용병/.test(after.mine || ''), JSON.stringify([before, after]));
  await p.evaluate(([d, k]) => gtTeamApply(d, k, 't9'), [DATE, K]); await p.waitForTimeout(400);
  chk('다시 눌러도 중복 안 됨', await p.evaluate(([d, k]) => _guestTotal(_slotGuests(d, k)), [DATE, K]) === after.g);
  await p.evaluate(([d, k]) => gtTeamCancel(d, k, 't9'), [DATE, K]); await p.waitForTimeout(700);
  chk('팀 전체 취소: 용병도 빠짐', await p.evaluate(([d, k]) => _guestTotal(_slotGuests(d, k)), [DATE, K]) === before.g);
  await p.evaluate(() => { state.schedules.forEach(x => { x.allow_guests = false; }); });
  await p.evaluate(([d, k]) => gtTeamApply(d, k, 't9'), [DATE, K]); await p.waitForTimeout(700);
  chk('외부인 안 받는 날: 멤버만 신청', await p.evaluate(([d, k]) => _guestTotal(_slotGuests(d, k)), [DATE, K]) === before.g && await p.evaluate(([d, k]) => (((state.scheduleSlotAttendees || {})[d] || {})[k] || []).includes(_gtMe().id), [DATE, K]));
  await p.evaluate(() => { state.participantIds = []; const s = document.getElementById('participantSelect'); const o = document.createElement('option'); o.value = 'T:t9'; s.appendChild(o); s.value = 'T:t9'; addParticipantFromSelect(); });
  await p.waitForTimeout(200);
  const etc = await p.evaluate(() => ({ v: document.getElementById('participantEtcInput').value, c: document.getElementById('participantCountInput').value, se: state.participantEtc, sc: state.participantCount }));
  chk('예약: 팀을 고르면 기타 칸·비등록 인원 자동', etc.v === '최용병, 한용병' && etc.c === '2' && etc.se === etc.v && etc.sc === 2, JSON.stringify(etc));

  chk('pageerror 없음', errs.length === 0, errs.join(' | ').slice(0, 200));
  await br.close();
  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  process.exit(fail ? 1 : 0);
})();
