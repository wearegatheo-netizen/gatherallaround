// 커뮤니티 신청자 명단은 서버 경유(2026-11-10): 공개 화면에 이름·연락처가 내려오지 않는지, 신청·신청 조회·모임장 명단이 /community-admin app_* 로 가는지.
// 실행: (repo 루트 서빙) python3 -m http.server 8765 & NODE_PATH=<scratchpad>/node_modules node tests/ui-community-apps.js
const { chromium } = require('playwright');
let pass = 0, fail = 0;
const chk = (l, c, x = '') => { console.log(`${c ? '✅' : '❌'} ${l}${x ? '  [' + x + ']' : ''}`); c ? pass++ : fail++; };
const PORT = process.env.PORT || 8765;
const CM = 'c1111111-1111-4111-8111-111111111111';
const MEETING = { id: CM, title: '주말 합주 클래스', meeting_date: '2026-11-21', meeting_time: '14:00 ~ 17:00', location: '합주실', organizer_name: '김모임', organizer_phone: '010-1234-5678', organizer_email: 'a@b.kr', fee: '무료', capacity: 12, description: '설명', is_closed: false, status: 'active', created_at: '2026-11-01T00:00:00Z',
  form_fields: [{ label: '세션', type: 'select', required: true, options: ['기타', '드럼'], limits: { 드럼: 1 } }] };
const MEETING2 = { id: 'c2222222-2222-4222-8222-222222222222', title: '제목이 아주 길어서 두 줄로 넘어가는 초겨울 어쿠스틱 잼 세션 모임', meeting_date: '2026-11-28', meeting_time: '19:00 ~ 22:00', location: '', organizer_name: '이모임', fee: '10,000원', capacity: 0, description: '<p>잼 세션 <strong>안내</strong></p>' };
const MEETING3 = { id: 'c3333333-3333-4333-8333-333333333333', title: '기타 소모임 상시 모집', meeting_date: null, meeting_time: null, location: '합주실', organizer_name: '박모임', fee: '무료', capacity: 20 };
const FULL = [{ id: 'a1111111-1111-4111-8111-111111111111', meeting_id: CM, applicant_name: '박비밀', applicant_phone: '010-7777-8888', status: 'pending', form_data: { 세션: '드럼' }, created_at: '2026-11-05T00:00:00Z' }];
const FAKE_SB = `(function(){ window.__sbCalls=[]; const T=window.__T={community_meetings:[${JSON.stringify(MEETING)},${JSON.stringify(MEETING2)},${JSON.stringify(MEETING3)}]};
 function builder(table){ const st={op:'select'}; const b={}; ['select','eq','neq','in','is','not','lt','gte','lte','gt','order','limit','range','maybeSingle','single'].forEach(k=>{b[k]=()=>b;}); ['insert','update','delete','upsert'].forEach(k=>{b[k]=(v)=>{(window.__sbRows=window.__sbRows||[]).push({t:table,k,v});st.op=k;return b;};});
  b.then=(res,rej)=>{ window.__sbCalls.push(table+':'+st.op); return Promise.resolve({data: st.op==='select'?(T[table]||[]):null,error:null}).then(res,rej); }; return b; }
 window.__fakeSb={from:builder,rpc:async(fn,args)=>{ (window.__rpc=window.__rpc||[]).push({fn,args}); if(fn==='community_update_meeting'&&args.p_patch.open_ended){ const m=T.community_meetings.find(x=>x.id===args.p_id); if(m){m.meeting_date=null;m.meeting_time=null;} } return {data:null,error:null}; },functions:{invoke:async(fn,o)=>({data:{ok: fn==='verify-meeting-password' && o.body.password==='right'},error:null})},
  auth:{signOut:async()=>({}),getSession:async()=>({data:{session:null}}),getUser:async()=>({data:{user:null}}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},channel:()=>({on(){return this;},subscribe(){return this;}}),removeChannel:()=>{}}; })();`;

(async () => {
  const br = await chromium.launch({ executablePath: process.env.PW_CHROMIUM || undefined });
  const ctx = await br.newContext({ viewport: { width: 420, height: 900 }, timezoneId: 'Asia/Seoul', locale: 'ko-KR' });
  const p = await ctx.newPage(); await p.clock.setFixedTime(new Date('2026-11-09T10:00:00+09:00'));
  const api = []; let mode = 'ok';
  await p.route('**://**', async r => {
    const u = new URL(r.request().url());
    if (u.hostname !== '127.0.0.1' || u.pathname.startsWith('/vendor/supabase')) return r.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
    if (u.pathname === '/send-email') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' });
    if (u.pathname !== '/community-admin') return r.continue();
    if (mode === '501') return r.fulfill({ status: 501, body: 'no' });
    const b = JSON.parse(r.request().postData() || '{}'); api.push(b);
    const send = (status, obj) => r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(obj) });
    if (b.action === 'app_counts') return send(200, { ok: true, counts: { [CM]: 1 } });
    if (b.action === 'app_public') return send(200, { ok: true, rows: [{ status: 'pending', form_data: { 세션: '드럼' } }] });
    if (b.action === 'app_apply') return b.phone.replace(/\D/g, '') === '01077778888' ? send(409, { ok: false, error: 'dup', message: '이미 신청하셨습니다.' }) : send(200, { ok: true, id: 'new-app' });
    if (b.action === 'app_mine') return send(200, { ok: true, rows: b.phone === '01077778888' ? FULL : [] });
    if (b.action === 'app_cancel') return send(200, { ok: true, cancelled: true });
    if (b.action === 'app_auth') return b.pw === 'right' ? send(200, { ok: true, token: 'tok-1', exp: Date.now() + 7200e3 }) : send(403, { ok: false, message: '비밀번호가 틀렸습니다.' });
    if (b.action === 'app_list') return b.token === 'tok-1' ? send(200, { ok: true, rows: FULL }) : send(401, { ok: false, message: '모임장 인증이 만료되었습니다.' });
    if (b.action === 'app_open_switch') return b.token === 'tok-1' ? send(200, { ok: true, switched: true, blocks_removed: 1 }) : send(401, { ok: false, message: '모임장 인증이 만료되었습니다.' });
    if (b.action === 'app_status' || b.action === 'app_delete') return send(200, { ok: true, changed: 1 });
    return send(400, { ok: false });
  });
  const errs = [], dialogs = []; p.on('pageerror', e => errs.push(e.message)); p.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  await p.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded' });
  await p.waitForTimeout(1200);
  await p.addScriptTag({ content: FAKE_SB });
  await p.evaluate(() => { document.getElementById('portalLoadingScreen')?.remove(); document.getElementById('bgm-player')?.remove(); supabaseClient = window.__fakeSb; window.open = () => null; showCommunitySection(); });
  await p.waitForTimeout(1200);
  const sb = () => p.evaluate(() => window.__sbCalls.filter(c => c.startsWith('community_applications')));

  // 1. 목록·상세: 인원 수와 요약만
  chk('목록: 신청 수는 app_counts', api.some(a => a.action === 'app_counts' && a.meeting_ids.includes(CM)) && (await sb()).length === 0);
  // 모임이 3개 이하면 큰 카드(2026-12-29) — 사진·소개 두 줄·[참여 신청하기], 아래에 「모임 열기」 안내
  await p.waitForSelector('#communityContent .cm-big', { timeout: 5000 }).catch(() => {});
  const big = await p.evaluate(() => { const c = [...document.querySelectorAll('#communityContent .cm-big')]; const open = c.find(e => /상시 모집/.test(e.querySelector('.cm-big-chips').textContent));
    return { n: c.length, tl: document.querySelectorAll('#communityContent .cm-ev').length, apply: c.filter(e => /참여 신청하기/.test(e.textContent)).length, ex: c[1].querySelector('.cm-big-ex')?.textContent || '', openWhen: open ? open.querySelector('.cm-big-when').textContent : '', cta: !!document.querySelector('#communityContent .cm-host-cta'), sub: document.querySelector('#communityContent .cm-subline').textContent, bad: /undefined|null|NaN/.test(document.querySelector('#communityContent .cm-bigs').textContent) }; });
  chk('목록(3개 이하): 큰 카드 3장 · 타임라인 없음 · [참여 신청하기] · 소개는 태그 없는 글자 · 상시 모집은 「일정 협의」 · 모임 열기 안내', big.n === 3 && big.tl === 0 && big.apply === 3 && big.ex.includes('잼 세션') && !/[<>]/.test(big.ex) && big.openWhen === '일정 협의' && big.cta && !big.bad, JSON.stringify(big).slice(0, 300));
  chk('요약 줄: 이번 주 모임이 없으면 「0개」 대신 「다음 모임 D-n」', /다음 모임 D-\d+ · /.test(big.sub) && !/모임 0개/.test(big.sub), big.sub);
  chk('마감 임박: 신청 마감(없으면 모임일)이 3일 안이면 true, 지났거나 멀면 false, 날짜 없으면 false', await p.evaluate(() => { const d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); }; return _cmUrgent({ meeting_date: d(2) }) && _cmUrgent({ meeting_date: d(20), application_deadline: d(0) }) && !_cmUrgent({ meeting_date: d(10) }) && !_cmUrgent({ meeting_date: d(2), application_deadline: d(-1) }) && !_cmUrgent({}); }));
  await p.evaluate(() => cmListApply('c1111111-1111-4111-8111-111111111111')); await p.waitForTimeout(900);
  chk('큰 카드 [참여 신청하기]: 상세를 열고 신청 시트까지', await p.evaluate(() => !!document.getElementById('cmApplySheet') && state.communityCurrentId === 'c1111111-1111-4111-8111-111111111111'));
  await p.evaluate(() => { cmApplySheetClose(); state.communityMeetings.push({ id: 'c9999999-9999-4999-8999-999999999999', title: '지난 감상회', meeting_date: '2026-10-10', meeting_time: '19:00 ~ 21:00', organizer_name: '최모임', fee: '무료', status: 'active' }); renderCommunityList(); });
  await p.waitForTimeout(300);
  chk('지난 모임 줄: 모집 중 탭 아래에 사진 줄 + [전체 보기]', await p.evaluate(() => { const s = document.querySelector('#communityContent .cm-past'); return !!s && s.querySelectorAll('.cm-past-it').length === 1 && /지난 감상회/.test(s.textContent) && /전체 보기/.test(s.textContent); }));
  // 4개부터는 종전 타임라인
  await p.evaluate(() => { state.communityMeetings.push({ id: 'c8888888-8888-4888-8888-888888888888', title: '네 번째 모임', meeting_date: '2026-12-05', meeting_time: '15:00 ~ 17:00', organizer_name: '정모임', fee: '무료', status: 'active' }); renderCommunityList(); });
  await p.waitForSelector('#communityContent .cm-ev', { timeout: 5000 }).catch(() => {});
  const th = await p.evaluate(() => [...document.querySelectorAll('#communityContent .cm-ev')].map(ev => { const r = ev.querySelector('.th').getBoundingClientRect(), b = ev.querySelector('.bd').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), bd: Math.round(b.height) }; }));
  chk('목록: 썸네일은 카드마다 같은 크기의 정방형(글 높이와 무관)', th.length === 4 && th.every(t => t.w === th[0].w && t.h === t.w && t.w >= 88) && th[0].bd !== th[1].bd, JSON.stringify(th));
  // 상시 모집(날짜·시간 없는 모임)
  chk('목록: 날짜 없는 모임은 맨 뒤 「상시 모집」 묶음 + 카드에 「일정 협의」', await p.evaluate(() => { const g = [...document.querySelectorAll('#communityContent .cm-grp')].pop(); return /상시 모집/.test(g.querySelector('.cm-day').textContent) && /일정 협의/.test(g.querySelector('.cm-ev .time').textContent) && !/undefined|null|NaN/.test(g.textContent); }));
  await p.evaluate(() => renderCommunityDetail('c3333333-3333-4333-8333-333333333333')); await p.waitForTimeout(700);
  chk('상세: 「상시 모집 · 일정 협의」·신청 마감 「상시」·신청 버튼 활성', await p.evaluate(() => { const t = document.getElementById('communityContent').textContent; const b = document.querySelector('.cm-sticky button'); return /상시 모집 · 일정 협의/.test(t) && /신청 마감\s*상시/.test(t) && b && !b.disabled && !/undefined|null|NaN/.test(t); }));
  await p.evaluate(() => { state.communityView = 'list'; _openCommunityCreate(); }); await p.waitForTimeout(900);
  const tg = await p.evaluate(async () => { const c = document.getElementById('cc_open'), w = document.getElementById('ccWhenWrap'); const before = !w.hidden; c.checked = true; ccOpenToggle(); const hid = w.hidden && !document.getElementById('ccOpenNote').hidden; document.getElementById('cc_title').value = '상시 테스트'; await submitCommunityCreate(); const toast = document.getElementById('auto-toast')?.textContent || ''; c.checked = false; ccOpenToggle(); await submitCommunityCreate(); const toast2 = document.getElementById('auto-toast')?.textContent || ''; return { before, hid, toast, toast2 }; });
  chk('만들기: 「상시 모집」 체크 → 달력·날짜·시간 칸 숨김, 날짜 검사를 건너뛰고 다음 필수(모임장 이름)로 / 체크 해제면 날짜 요구', tg.before && tg.hid && /모임장 이름/.test(tg.toast) && /모임 날짜/.test(tg.toast2), JSON.stringify(tg));
  // 이전 모임에서 질문·설명글 복사 + 정원 없이 등록
  const cp = await p.evaluate(async () => { window.confirm = () => true; const sel = document.getElementById('cc_copy_src'); const opts = [...sel.options].map(o => o.textContent);
    ccCopyFrom('fields'); const t0 = document.getElementById('auto-toast')?.textContent || '';
    sel.value = 'c1111111-1111-4111-8111-111111111111'; ccCopyFrom('fields'); const q = state.communityCreateFields.map(f => f.label + ':' + (f.options || []).join('/')); const shown = /세션/.test(document.getElementById('communityCreateFieldEditor').innerHTML + [...document.querySelectorAll('#communityCreateFieldEditor input')].map(i => i.value).join(' '));
    const same = state.communityCreateFields === state.communityMeetings.find(m => m.id === sel.value).form_fields;
    ccCopyFrom('desc'); const t1 = document.getElementById('cc_desc').textContent.trim();
    sel.value = 'c2222222-2222-4222-8222-222222222222'; ccCopyFrom('desc'); const d = document.getElementById('cc_desc').innerHTML;
    return { opts, t0, q, shown, same, t1, d }; });
  chk('만들기: 「이전 모임에서 가져오기」 — 모임을 골라 질문 복사(사본)·설명글 복사(다른 모임을 고르면 바뀜), 안 고르면 안내', cp.opts.length >= 3 && /먼저 골라/.test(cp.t0) && cp.q.join() === '세션:기타/드럼' && cp.shown && !cp.same && cp.t1 === '설명' && /잼 세션/.test(cp.d) && /<strong>안내<\/strong>/.test(cp.d), JSON.stringify(cp).slice(0, 400));
  const nc = await p.evaluate(async () => { const v = (id, x) => { document.getElementById(id).value = x; }; document.getElementById('cc_open').checked = true; ccOpenToggle();
    v('cc_title', '정원 없는 상시 모임'); v('cc_org_name', '김모임'); v('cc_org_phone', '010-1234-5678'); v('cc_org_email', 'a@b.kr'); v('cc_pw', 'pw1'); v('cc_pw2', 'pw1'); v('cc_capacity', '');
    window.__sbCalls.length = 0; const p1 = submitCommunityCreate(), p2 = submitCommunityCreate(); const dis = document.getElementById('ccSubmitBtn').disabled; await Promise.all([p1, p2]); const once = window.__sbCalls.filter(c => c === 'community_meetings:insert').length === 1 && dis; const ok = window.__sbCalls.includes('community_meetings:insert'), blk = window.__sbCalls.includes('time_blocks:insert');
    const card = [...document.querySelectorAll('#communityContent .cm-ev')].find(e => /기타 소모임 상시 모집/.test(e.textContent)); const made = (window.__sbRows || []).filter(r => r.k === 'insert' && r.v && r.v.title === '정원 없는 상시 모임').pop(); return { ok, blk, once, st: made ? made.v.status : 'none', listed: [...document.querySelectorAll('#communityContent .cm-big, #communityContent .cm-ev')].some(e => /정원 없는 상시 모임/.test(e.textContent)), toast: document.getElementById('auto-toast')?.textContent || '', ph: null }; });
  chk('만들기: 정원을 비워도 등록(상시 모집 — 시간표 차단 없음)', nc.ok && !nc.blk && !/정원/.test(nc.toast), JSON.stringify(nc));
  chk('만들기: 버튼을 연달아 눌러도 모임은 하나(저장 중 버튼 비활성)', nc.once, JSON.stringify(nc));
  chk('만들기: 새 모임은 승인 대기(pending)로 저장 — 목록에 안 뜨고 승인 안내', nc.st === 'pending' && !nc.listed && /승인/.test(nc.toast), JSON.stringify(nc));
  await p.evaluate(() => { state.communityCreateOpen = false; renderCommunityList(); }); await p.waitForTimeout(500);
  chk('목록: 정원 없는 모임은 「정원 제한 없음」', await p.evaluate(() => { const m = state.communityMeetings.find(x => /어쿠스틱 잼/.test(x.title)); return /정원 제한 없음/.test(_cmEventCardHTML(m)) && !/정원/.test(_cmBigCardHTML(m)); }));
  await p.evaluate((id) => renderCommunityDetail(id), CM); await p.waitForTimeout(900);
  chk('상세: app_public 만 호출(직접 조회 없음)', api.some(a => a.action === 'app_public') && !api.some(a => a.action === 'app_list') && (await sb()).length === 0);
  chk('상세: 브라우저 상태에 이름·연락처 없음', await p.evaluate(() => !JSON.stringify(state.communityCurrentAppList).includes('010') && !JSON.stringify(state.communityCurrentAppList).includes('박비밀')));
  await p.evaluate(() => cmApplySheetOpen()); await p.waitForTimeout(400);
  chk('신청 폼: 정원 찬 선택지(드럼)는 마감 표시', /드럼.*마감/.test(await p.evaluate(() => document.getElementById('communityApplyForm')?.textContent || document.getElementById('cmApplySheet')?.textContent || '')));

  // 2. 신청: 서버가 중복 확인·저장
  const fill = (name, phone) => p.evaluate(({ name, phone }) => { document.getElementById('ca_name').value = name; document.getElementById('ca_phone').value = phone; const sel = document.querySelector('#communityApplyForm select, #cmApplySheet select'); if (sel) { sel.value = '기타'; sel.dispatchEvent(new Event('change', { bubbles: true })); } else { const rd = [...document.querySelectorAll('#cmApplySheet input[type=radio]')].find(x => x.value === '기타'); if (rd) rd.click(); } }, { name, phone });
  await fill('박비밀', '010-7777-8888');
  await p.evaluate((id) => submitCommunityApplication(id), CM); await p.waitForTimeout(700);
  { const toast = await p.evaluate(() => (document.getElementById('auto-toast') || {}).textContent || '');
  chk('같은 연락처 재신청은 안내(알림창 아닌 토스트)', /이미 신청/.test(toast) && !dialogs.some(d => /이미 신청/.test(d)) && api.some(a => a.action === 'app_apply'), toast + ' / ' + dialogs.join('|')); }
  await p.evaluate(() => { if (!document.getElementById('ca_name')) cmApplySheetOpen(); }); await p.waitForTimeout(300);
  await fill('새사람', '010-2222-3333');
  await p.evaluate((id) => submitCommunityApplication(id), CM); await p.waitForTimeout(900);
  const ap = api.filter(a => a.action === 'app_apply').pop();
  chk('신청 저장은 app_apply', ap && ap.name === '새사람' && ap.meeting_id === CM && ap.form_data && ap.form_data['세션'] === '기타' && (await sb()).length === 0, JSON.stringify(ap));

  // 3. 신청 조회·취소
  await p.evaluate(() => renderCommunityMyApps()); await p.waitForTimeout(400);
  await p.evaluate(() => { document.getElementById('myAppName').value = '박비밀'; document.getElementById('myAppPhone').value = '010-7777-8888'; });
  await p.evaluate(() => lookupCommunityMyApps()); await p.waitForTimeout(600);
  chk('신청 조회는 app_mine(이름+연락처)', api.some(a => a.action === 'app_mine' && a.name === '박비밀' && a.phone === '01077778888') && (await p.evaluate(() => document.getElementById('myAppList').textContent)).includes('주말 합주 클래스'));
  await p.evaluate((id) => cancelMyCommunityApplication('a1111111-1111-4111-8111-111111111111', id), CM); await p.waitForTimeout(600);
  chk('취소는 app_cancel(연락처 함께)', api.some(a => a.action === 'app_cancel' && a.phone === '01077778888'));

  // 4. 모임장: 비밀번호 → 토큰 → 전체 명단
  api.length = 0;
  const okWrong = await p.evaluate(async (id) => checkCommunityOrganizer(state.communityMeetings.find(m => m.id === id), 'nope'), CM);
  chk('틀린 비밀번호는 인증 실패·토큰 없음', okWrong === false && !(await p.evaluate((id) => state.communityOrgTok[id], CM)));
  const okRight = await p.evaluate(async (id) => { const ok = await checkCommunityOrganizer(state.communityMeetings.find(m => m.id === id), 'right'); if (ok) { state.communityEditAuth[id] = true; state.communityEditView = id; state.communityEditTab = 'applicants'; } return ok; }, CM);
  chk('맞는 비밀번호 → 모임장 토큰', okRight === true && (await p.evaluate((id) => state.communityOrgTok[id], CM)) === 'tok-1');
  await p.evaluate((id) => renderCommunityDetail(id), CM); await p.waitForTimeout(900);
  chk('모임장 화면은 app_list 로 전체 명단', api.some(a => a.action === 'app_list' && a.token === 'tok-1') && await p.evaluate(() => JSON.stringify(state.communityCurrentAppList).includes('박비밀')));
  await p.evaluate((id) => setCommunityApplicationStatus(id, 'a1111111-1111-4111-8111-111111111111', 'accepted'), CM); await p.waitForTimeout(700);
  chk('수락은 app_status(토큰)', api.some(a => a.action === 'app_status' && a.status === 'accepted' && a.token === 'tok-1') && (await sb()).length === 0);
  await p.evaluate((id) => { state.communityOrgTok[id] = 'expired'; return renderCommunityDetail(id); }, CM); await p.waitForTimeout(900);
  chk('토큰 만료 → 인증 해제·요약만', await p.evaluate((id) => !state.communityEditAuth[id] && !JSON.stringify(state.communityCurrentAppList).includes('박비밀'), CM));

  // 이용 흐름 기록(구글 애널리틱스): 단계 이벤트·화면 제목
  const ga = await p.evaluate(async (id) => {
    const names = () => (window.dataLayer || []).filter(a => a && a[0] === 'event').map(a => a[1]);
    const before = names().filter(n => n === 'meet_view').length;
    state.communityEditView = null; delete state.communityEditAuth[id]; await renderCommunityDetail(id); await renderCommunityDetail(id);
    const title = document.title; cmApplySheetOpen(); cmApplySheetOpen(); cmApplySheetClose();
    const ev = (window.dataLayer || []).filter(a => a && a[0] === 'event');
    const params = JSON.stringify(ev.map(a => a[2]));
    return { title, meetViewsForThis: ev.filter(a => a[1] === 'meet_view' && a[2].meeting_title === '주말 합주 클래스').length, opens: ev.filter(a => a[1] === 'meet_apply_open' && a[2].meeting_title === '주말 합주 클래스').length,
      submit: names().includes('meet_apply_submit'), pii: /010-|@b\.kr|박비밀|김모임/.test(params), before,
      titles: ['portal', 'perf', 'community', 'community/test', 'community/meeting/x', 'shows', 'shows/abc', 'shows/ticket/ABC123', 'band', 'band/times', 'gatheo/reservation', 'host/checkin/X', 'nope'].map(gaaTitleFor) };
  }, CM);
  chk('애널리틱스: 모임 상세 제목 = 「모임명 | 커뮤니티」, meet_view·meet_apply_open 은 같은 모임에 한 번씩, 신청 완료 이벤트, 개인정보 없음', ga.title === '주말 합주 클래스 | 커뮤니티' && ga.meetViewsForThis === 1 && ga.opens === 1 && ga.submit && !ga.pii, JSON.stringify({ t: ga.title, v: ga.meetViewsForThis, o: ga.opens, s: ga.submit, pii: ga.pii }));
  chk('애널리틱스: 화면별 제목(경로 → 제목), 예매번호는 제목에 안 들어감', ga.titles.join('|') === ['Gather all around | Premium Studio', '공간 대관 | Gather all around', '커뮤니티 | Gather all around', '성향 테스트 | Gather all around', '모임 상세 | Gather all around', '공연 예매 | Gather all around', '공연 상세 | Gather all around', '내 티켓 | Gather all around', '고정 합주팀 | Gather all around', '고정 가능 시간 | Gather all around', '게더링 예약 | Gather all around', '호스트 센터 | Gather all around', 'Gather all around | Premium Studio'].join('|'), ga.titles.join('|'));

  // 5. 서버 함수 없음 → 종전 직접 조회
  mode = '501';
  await p.evaluate((id) => { _cmApiDown = false; return renderCommunityDetail(id); }, CM); await p.waitForTimeout(800);
  chk('501 → 직접 조회 폴백', (await sb()).includes('community_applications:select') && await p.evaluate(() => _cmApiDown === true));
  // 6. 날짜 지정 모임 → 상시 모집으로 전환(수정 화면): 서버 함수(app_open_switch)가 처리, RPC·직접 수정엔 open_ended 를 보내지 않는다
  mode = 'ok'; api.length = 0;
  const sw = await p.evaluate(async (id) => { _cmApiDown = false; window.confirm = () => true; state.communityEditPw[id] = 'right'; state.communityEditAuth[id] = true; state.communityOrgTok[id] = 'expired'; state.communityEditView = id; state.communityEditTab = 'info'; await renderCommunityDetail(id);
    state.communityEditAuth[id] = true; state.communityEditView = id; await renderCommunityDetail(id);
    const has = !!document.getElementById('ce_open'); document.getElementById('ce_open').checked = true; window.__rpc = [];
    const origFetch = window.fetch; window.fetch = async (u, o) => { const r = await origFetch(u, o); try { const b = JSON.parse(o && o.body || '{}'); if (b.action === 'app_open_switch' && r.status === 200) { const m = window.__T.community_meetings.find(x => x.id === id); m.meeting_date = null; m.meeting_time = null; } } catch (e) {} return r; };
    await saveCommunityMeetingEdit(id); window.fetch = origFetch;
    const call = (window.__rpc || []).find(c => c.fn === 'community_update_meeting'); const m = state.communityMeetings.find(x => x.id === id);
    state.communityEditAuth[id] = true; state.communityEditView = id; await renderCommunityDetail(id);
    return { has, noOpenKey: call && !('open_ended' in call.args.p_patch), date: m.meeting_date, time: m.meeting_time, again: !!document.getElementById('ce_open'), dateBox: document.getElementById('ce_date')?.value }; }, CM);
  const swCalls = api.filter(a => a.action === 'app_open_switch');
  chk('수정: 「상시 모집으로 전환」 체크 → /community-admin app_open_switch(토큰 만료면 비밀번호로 다시 받아 재시도), 날짜·시간이 비고 전환 뒤엔 체크 칸 없음', sw.has && sw.noOpenKey && swCalls.length === 2 && swCalls[1].token === 'tok-1' && swCalls[1].prev_title === '주말 합주 클래스' && api.some(a => a.action === 'app_auth') && sw.date === null && sw.time === null && !sw.again && sw.dateBox === '상시 모집', JSON.stringify(sw) + ' ' + JSON.stringify(swCalls));
  // 섹션 홍보 배너(2026-11-17): 목록 화면에만, 누르면 해당 섹션으로, 대관 1단계는 상시 모집 모임으로
  const pr = await p.evaluate(async (id) => {
    const wait = ms => new Promise(r => setTimeout(r, ms));
    await showCommunitySection(); await wait(300);
    const c = document.getElementById('secPromo-community');
    const o = { list: !!c && c.textContent.includes('공간 대관') && c.getBoundingClientRect().height >= 60 };
    await renderCommunityDetail(id); await wait(300);
    o.detailNone = !document.getElementById('secPromo-community');
    await showCommunitySection(); await wait(300);
    document.getElementById('secPromo-community').click(); await wait(700);
    o.toPerf = location.hash === '#perf';
    const b = document.getElementById('secPromo-perf');
    o.perfText = b ? b.querySelector('.t').textContent + '|' + b.querySelector('.s').textContent : '';
    o.perfImg = b && b.querySelector('img') ? b.querySelector('img').getAttribute('src') : '';
    o.commImg = c.querySelector('img') ? c.querySelector('img').getAttribute('src') : '';
    o.aboveSteps = !!b && !!b.previousElementSibling && b.previousElementSibling.classList.contains('perf-layout') && document.querySelector('.perf-layout').firstElementChild.classList.contains('perf-col-intro') && /^\/img\/portal\/.+\.webp$/.test(document.querySelector('.perf-photo-gallery img').getAttribute('src')); // 2026-11-24: 띠는 예약 흐름 아래, 맨 위는 사진·요금 카드(경량 사진)
    _perfState.selectedDate = '2099-01-05'; _perfState.startSlot = 2; _perfState.endSlot = 4; renderPerfStep2(); await wait(100);
    o.step2None = !document.getElementById('secPromo-perf');
    renderPerfStep1(); await wait(300);
    document.getElementById('secPromo-perf').click(); for (let i = 0; i < 40 && !/meeting/.test(location.hash); i++) await wait(150);
    o.toMeeting = location.hash;
    const ev = (window.dataLayer || []).filter(a => a && a[0] === 'event' && /^promo_/.test(a[1]));
    o.ev = ev.map(a => a[1] + ':' + a[2].promo_from + '>' + a[2].promo_to + ':' + Object.keys(a[2]).length).join(',');
    return o; }, CM);
  chk('홍보 배너: 커뮤니티 목록에 공간 대관 띠, 상세엔 없음', pr.list && pr.detailNone, JSON.stringify(pr));
  chk('홍보 배너: 누르면 공간 대관으로, 대관 1단계는 사진·요금 카드가 먼저·띠는 맨 아래·고정 문구 + 상시 모집 모임', pr.toPerf && pr.aboveSteps && pr.perfText === '신촌에서 같이 합주할 팀 찾습니다!|상시 모집 중인 커뮤니티 모임', pr.perfText);
  chk('홍보 배너 사진: 대관 홍보는 대관 대표 사진(첫 공간 사진), 모임 홍보는 그 모임 대표 이미지(없으면 공간 사진)', pr.commImg === '/img/portal/studio1.webp' && (/^https:\/\//.test(pr.perfImg) || pr.perfImg === '/img/portal/studio9.webp'), pr.commImg + ' | ' + pr.perfImg);
  chk('홍보 배너: 대관 2단계(신청서)엔 없고, 1단계 띠를 누르면 상시 모집 모임 상세로', pr.step2None && /^#community\/meeting\/[0-9a-f-]{36}$/.test(pr.toMeeting), pr.toMeeting);
  chk('홍보 배너: 애널리틱스 promo_view·promo_click(값은 출발·도착 화면 둘뿐)', ['promo_view:community>perf:2', 'promo_click:community>perf:2', 'promo_view:perf>community:2', 'promo_click:perf>community:2'].every(x => pr.ev.includes(x)), pr.ev);
  if (process.env.SHOT_DIR) { // 홍보 배너 캡처(SHOT_DIR=폴더)
    for (const [fn, name] of [['showCommunitySection', 'promo-community'], ['showPerformanceBookingSection', 'promo-perf']]) {
      await p.evaluate(async (f) => { await window[f](); await new Promise(r => setTimeout(r, 1800)); window.scrollTo(0, 0); }, fn);
      await p.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, clip: { x: 0, y: 0, width: 420, height: 330 } });
    }
  }
  chk('pageerror 없음', errs.length === 0, errs.join(' | '));
  console.log(`\n결과: ${pass} 통과 / ${fail} 실패`);
  await br.close();
  process.exit(fail ? 1 : 0);
})();
