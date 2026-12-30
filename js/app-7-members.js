// 게더 올 어라운드 본 스크립트 7/8 (members) — index.html 이 번호 순서대로 읽는 클래식 스크립트. 전역(함수·let/const)을 서로 공유한다.
// 고친 뒤에는 node tools/stamp-assets.mjs 로 index.html 의 ?v= 를 갱신할 것(tests/assets-unit.mjs 가 검사).

        // ── 비밀번호 재설정(2026-11-23 점검) ──
        // 진입: 메일 링크 → index.html 머리 스크립트가 토큰을 window.__pwReset 에 떼어 둠({hash} 우리 메일 / {at, rt} Supabase 기본 메일 / {expired})
        //       → initSession 이 이 화면을 연다. 토큰은 [비밀번호 변경]을 누를 때 쓴다 — 메일 보안 검사·미리보기가 링크를 먼저 열어도
        //       1회용 토큰이 소모되지 않고, 새 비밀번호를 정하지 않은 채 로그인만 되는 일도 없다.
        function _pwLandingOnly(showId) {
            document.body.classList.add('portal-view');
            document.body.classList.remove('fullwidth-view');
            _hideAllScreens();
            document.getElementById('landing-page').classList.remove('hidden');
            ['email-login-form', 'email-signup-form', 'find-id-form', 'find-pw-form', 'reset-pw-form'].forEach(id => {
                const el = document.getElementById(id); if (el) el.classList.toggle('hidden', id !== showId);
            });
        }
        function showResetPwScreen() {
            recoveryMode = true;
            _pwLandingOnly('reset-pw-form');
            ['resetPwNew', 'resetPwConfirm'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
            const r = document.getElementById('resetPwResult'); if (r) r.textContent = '';
        }
        // 만료·사용된 링크 — 비밀번호 찾기 화면에서 다시 요청하게
        function showResetPwExpired(msg) {
            recoveryMode = false;
            _pwLandingOnly('find-pw-form');
            const r = document.getElementById('findPwResult');
            if (r) { r.textContent = msg || '재설정 링크가 만료되었거나 이미 사용되었습니다. 메일을 다시 받아주세요.'; r.style.color = '#e74c3c'; }
        }
        async function cancelResetPw() {
            const authed = !!(window.__pwReset && window.__pwReset.authed);
            recoveryMode = false; window.__pwReset = null;
            if (authed && supabaseClient) { try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (_) {} }
            _pwLandingOnly('email-login-form');
            const r = document.getElementById('loginResult'); if (r) r.textContent = '';
        }
        function _pwErrText(error) {
            const m = String((error && (error.code || '')) + ' ' + (error && error.message || '')).toLowerCase();
            if (/same_password|different from the old/.test(m)) return '이전과 다른 비밀번호를 입력해주세요.';
            if (/weak_password|at least|too short/.test(m)) return '비밀번호가 너무 짧거나 단순합니다. 6자 이상으로 다시 입력해주세요.';
            if (/rate|too many|seconds/.test(m)) return '요청이 많습니다. 잠시 후 다시 시도해주세요.';
            return '변경하지 못했습니다. 잠시 후 다시 시도해주세요.';
        }
        let _resetPwBusy = false;
        async function handleResetPw() {
            if (_resetPwBusy) return;
            const np = document.getElementById('resetPwNew').value;
            const cp = document.getElementById('resetPwConfirm').value;
            const result = document.getElementById('resetPwResult');
            const showErr = (msg) => { result.textContent = msg; result.style.color = '#e74c3c'; };
            if (!np || np.length < 6) { showErr('비밀번호는 6자 이상이어야 합니다.'); return; }
            if (np !== cp) { showErr('비밀번호가 일치하지 않습니다.'); return; }
            _resetPwBusy = true;
            const btn = document.querySelector('#reset-pw-form .email-primary-btn');
            if (btn) btn.disabled = true;
            result.textContent = '변경 중...'; result.style.color = 'var(--wds-gray-500)';
            try {
                // ① 링크 토큰으로 본인 확인(한 번만) — 만료·사용된 링크면 비밀번호 찾기로 돌려보낸다
                const pr = window.__pwReset || {};
                let email = '';
                if (!pr.authed && (pr.hash || pr.at)) {
                    const v = pr.hash
                        ? await supabaseClient.auth.verifyOtp({ token_hash: pr.hash, type: 'recovery' })
                        : await supabaseClient.auth.setSession({ access_token: pr.at, refresh_token: pr.rt || '' });
                    if (v.error || !(v.data && (v.data.session || v.data.user))) {
                        console.error('재설정 링크 확인 실패:', v.error);
                        window.__pwReset = null;
                        showResetPwExpired();
                        return;
                    }
                    pr.authed = true;
                    email = (v.data.user && v.data.user.email) || (v.data.session && v.data.session.user && v.data.session.user.email) || '';
                    pr.email = email;
                } else {
                    email = pr.email || '';
                    const { data: sess } = await supabaseClient.auth.getSession();
                    if (!sess || !sess.session) { window.__pwReset = null; showResetPwExpired('재설정 링크를 확인하지 못했습니다. 메일을 다시 받아주세요.'); return; }
                    email = email || (sess.session.user && sess.session.user.email) || '';
                }
                // ② 새 비밀번호 저장
                const { error } = await supabaseClient.auth.updateUser({ password: np });
                if (error) { console.error('비밀번호 변경 실패:', error); showErr(_pwErrText(error)); return; }
                // ③ 모든 기기에서 로그아웃 → 새 비밀번호로 로그인
                recoveryMode = false; window.__pwReset = null;
                try { await supabaseClient.auth.signOut(); } catch (_) {}
                showToast('비밀번호가 변경되었습니다. 새 비밀번호로 로그인해주세요.');
                _pwLandingOnly('email-login-form');
                const le = document.getElementById('loginEmail'); if (le && email) le.value = email;
                const lp = document.getElementById('loginPassword'); if (lp) lp.value = '';
                const lr = document.getElementById('loginResult'); if (lr) lr.textContent = '';
            } finally {
                _resetPwBusy = false;
                if (btn) btn.disabled = false;
            }
        }

        // 재설정 메일 보내기 — 우리 서버(/send-email pw_reset, Resend)가 먼저, 꺼져 있거나 실패하면 Supabase 기본 메일.
        // 가입 여부는 알려주지 않는다(없는 이메일도 같은 안내). 반환 {ok, message}
        async function _sendPwResetMail(email) {
            let limited = false;
            try {
                const r = await fetch('/send-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'pw_reset', email }) });
                if (r.status === 429) limited = true;
                else if (r.ok) { const j = await r.json().catch(() => null); if (j && j.ok) return { ok: true, recent: !!j.recent }; }
            } catch (_) {}
            if (limited) return { ok: false, message: '요청이 많습니다. 잠시 후 다시 시도해주세요.' };
            const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/' });
            if (error) {
                console.error('재설정 메일 발송 실패:', error);
                const m = String((error.code || '') + ' ' + (error.message || '')).toLowerCase();
                return { ok: false, message: /rate|too many|seconds/.test(m) ? '요청이 많습니다. 잠시 후 다시 시도해주세요.' : '메일을 보내지 못했습니다. 잠시 후 다시 시도하거나 운영진에게 문의해주세요.' };
            }
            return { ok: true };
        }
        let _findPwBusy = false;
        async function handleFindPw() {
            if (_findPwBusy) return;
            const email = document.getElementById('findPwEmail').value.trim();
            const result = document.getElementById('findPwResult');
            const showErr = (msg) => { result.textContent = msg; result.style.color = '#e74c3c'; };
            if (!email) { showErr('이메일을 입력해주세요.'); return; }
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { showErr('이메일 형식을 확인해주세요.'); return; }
            _findPwBusy = true;
            result.textContent = '이메일 발송 중...'; result.style.color = 'var(--wds-gray-500)';
            try {
                const out = await _sendPwResetMail(email);
                if (!out.ok) { showErr(out.message); return; }
                result.textContent = out.recent
                    ? '조금 전에 이 주소로 메일을 보냈습니다. 메일함(스팸함 포함)을 확인해주세요. 안 왔다면 5분 뒤에 다시 시도해주세요.'
                    : '재설정 메일을 보냈습니다. 메일함(스팸함 포함)을 확인해주세요. 가입한 이메일이 아니면 메일이 가지 않습니다(카카오로 가입했다면 카카오 로그인을 이용해주세요).';
                result.style.color = '#00b894';
            } finally { _findPwBusy = false; }
        }

        function showPendingScreen(name) {
            hideBootOverlay();
            document.getElementById('portal-page').classList.add('hidden');
            document.getElementById('landing-page').classList.add('hidden');
            document.getElementById('landing-page-band').classList.add('hidden');
            document.getElementById('pending-screen').classList.remove('hidden');
            document.getElementById('pendingName').textContent = name;
        }

        let _signupBusy = false;
        async function handleEmailSignup() {
            if (_signupBusy) return;
            const name = document.getElementById('signupName').value.trim();
            const phone = document.getElementById('signupPhone').value.trim();
            const email = document.getElementById('signupEmail').value.trim();
            const password = document.getElementById('signupPassword').value;
            const confirm = document.getElementById('signupPasswordConfirm').value;
            const consent = document.getElementById('privacyConsent').checked;
            const res = document.getElementById('signupResult');
            const showErr = (msg) => { if (res) { res.textContent = msg; res.style.color = '#e74c3c'; } };
            if (res) res.textContent = '';

            // 폼이 잠겨 있어 버튼도 비활성이지만, 우회 제출을 막는 백스톱
            if (_signupPreformOk !== true) {
                if (_signupPreformOk === false) { showSignupPreformNotice(); return; }
                showErr('가입 신청서 작성 여부를 선택해주세요.');
                return;
            }

            if (!name || !phone || !email || !password) { showErr('모든 항목을 입력해주세요.'); return; }
            if (!/^010-\d{4}-\d{4}$/.test(phone) && !/^01[0-9]{8,9}$/.test(phone.replace(/-/g, ''))) { showErr('올바른 전화번호를 입력해주세요. (예: 010-0000-0000)'); return; }
            if (password.length < 6) { showErr('비밀번호는 6자 이상이어야 합니다.'); return; }
            if (password !== confirm) { showErr('비밀번호가 일치하지 않습니다.'); return; }
            if (!consent) { showErr('개인정보 수집·이용에 동의해주세요.'); return; }

            const selectedInsts = Array.from(document.querySelectorAll('#emailSignupInstBtns .inst-btn.selected')).map(b => b.dataset.inst);
            const customInsts = ['customInst1']
                .map(id => document.getElementById(id).value.trim())
                .filter(v => v);
            const instruments = [...selectedInsts, ...customInsts].join(', ');
            if (!instruments) { showErr('메인 세션을 1개 이상 선택하거나 입력해주세요.'); return; }

            const music_taste = getMtEditValue('mtEdit_signup');
            if (!music_taste) { showToast('음악 취향을 입력해주세요. 장르를 선택하거나 가수/곡을 검색해주세요.'); return; }

            _signupBusy = true;
            const submitBtn = document.querySelector('button[onclick="handleEmailSignup()"]');
            const origLabel = submitBtn ? submitBtn.textContent : '';
            if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '처리 중...'; }
            try {
                // 같은 연락처·이메일의 계정이 이미 있으면 받지 않는다(2026-11-30) — 로그인 계정을 만들기 전에 확인
                const dup = await _signupDupCheck(phone, email);
                if (dup) { showErr(dup.rejected ? dup.message : dup.message + ' 비밀번호를 잊었다면 로그인 화면의 「비밀번호 찾기」를 이용해주세요.'); return; }
                const { data, error } = await supabaseClient.auth.signUp({ email, password });
                if (error) { showErr(/already|registered|exist/i.test(String(error.message || '')) ? '이미 가입된 이메일입니다. 로그인하거나 「비밀번호 찾기」를 이용해주세요.' : '회원가입 실패: ' + error.message); return; }
                if (!data.user) { showErr('회원가입 처리에 문제가 발생했습니다.'); return; }
                // ⚠ Supabase 가 「이메일 확인」을 쓰는 설정이면, 이미 가입된 이메일에 오류 대신 **가짜 사용자**(identities 가 빈 배열, id 는 무작위)를 돌려준다.
                //   종전엔 그 id 로 프로필을 넣어 같은 이메일의 가입 신청이 한 줄 더 생겼다(로그인도 안 되는 계정).
                if (Array.isArray(data.user.identities) && data.user.identities.length === 0) { showErr('이미 가입된 이메일입니다. 로그인하거나 「비밀번호 찾기」를 이용해주세요.'); return; }

                const { error: pErr } = await supabaseClient.from('profiles').insert([{
                    id: data.user.id, name, phone, email, instruments, music_taste, status: 'pending'
                }]);
                if (pErr) { showErr(/^DUP_/.test(String(pErr.code || '')) ? pErr.message : '프로필 저장 실패: ' + pErr.message); return; }

                sendAdminPush('🙋 새 가입 신청', `${name} · ${instruments || '세션 미입력'}`);
                showPendingScreen(name);
            } finally {
                _signupBusy = false;
                if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = origLabel; }
            }
        }

        let _loginBusy = false;
        async function handleEmailLogin() {
            if (_loginBusy) return;
            const email = document.getElementById('loginEmail').value.trim();
            const password = document.getElementById('loginPassword').value;
            const res = document.getElementById('loginResult');
            const showErr = (msg) => { if (res) { res.textContent = msg; res.style.color = '#e74c3c'; } };
            if (res) res.textContent = '';
            if (!email || !password) { showErr('이메일과 비밀번호를 입력해주세요.'); return; }

            _loginBusy = true;
            const btn = document.querySelector('#email-login-form .email-primary-btn');
            const orig = btn ? btn.textContent : '';
            if (btn) { btn.disabled = true; btn.textContent = '로그인 중...'; }
            try {
                const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });
                if (error) { showErr('로그인 실패: 이메일 또는 비밀번호를 확인해주세요.'); return; }
                await checkEmailUserApproval(data.user);
            } finally {
                _loginBusy = false;
                if (btn) { btn.disabled = false; btn.textContent = orig; }
            }
        }

        async function checkEmailUserApproval(user, opts = {}) {
            // opts.target: 부팅 복원 시 들어가려는 섹션('gatheo'|'band'|'portal'|공개 섹션). 세션 주인의 구역과 다르면
            // 상태(state.user / state.bandProfile)만 복구하고 화면은 _finishBoot 가 정한다(포털 또는 딥링크 섹션).
            // 로그인 폼에서 직접 호출될 때는 target 이 없으므로 항상 그 화면으로 들어간다.
            const target = opts.target || null;
            const { data, error } = await supabaseClient.from('profiles').select('*').eq('id', user.id).single();
            if (error || !data) {
                // 가입 정보(프로필 행)가 아예 없는 경우와 잠깐의 통신 오류를 구분해 알린다 — 종전엔 둘 다 「잠시 후 다시」라 멤버가 원인을 알 수 없었다(2026-11-30)
                const missing = !error || error.code === 'PGRST116';
                console.error('프로필 조회 실패:', error || '(행 없음)');
                try { if (typeof _gaaReportError === 'function') _gaaReportError('login', 'profile-load: ' + (error ? (error.code || '') + ' ' + (error.message || '') : 'no row')); } catch (_) {}
                showToast(missing ? '로그인은 됐지만 가입 정보를 찾지 못했습니다. 운영진에게 문의해주세요.' : '프로필 정보를 불러올 수 없습니다. 잠시 후 다시 시도해주세요.', 6000);
                if (target) _finishBoot(); // 부팅 복원 중이면 화면은 정상적으로 연다
                return;
            }

            if (data.member_type === 'band') {
                if (data.status === 'approved') {
                    state.bandProfile = data;
                    if (!target || target === 'band') loginBandUI(data);
                    else if (opts.bandQuiet) return 'band-bg'; // 부팅 복원: 합주팀 상태만 복구 — 이어서 게더링(카카오) 복원을 본다(initSession)
                    else _finishBoot();
                    return 'band';
                } else if (data.status === 'rejected') {
                    showToast('가입이 거절되었습니다. 관리자에게 문의해주세요.');
                    await supabaseClient.auth.signOut();
                } else if (_bootPublicTarget(target)) {
                    _finishBoot(); // 공개 섹션으로 들어온 부팅 — 승인 대기 화면으로 가로막지 않는다
                } else {
                    showPendingScreen(data.name || data.leader_name || '신청자');
                }
                return;
            }

            if (data.status === 'approved') {
                // 카카오와 연결된 계정이면 기록 키(kakaoId)는 카카오 ID — 어느 방법으로 로그인해도 「내 예약·내 글」이 같다(2026-11-23).
                // 프로필 행은 항상 profileId(= 계정 id)로 찾는다.
                const linkedKakao = data.kakao_id ? String(data.kakao_id) : null;
                state.user = { nickname: data.name, kakaoId: linkedKakao || user.id, profileId: user.id, linkedKakao, authType: 'email', role: data.role || '일반', email: data.email || user.email || '', avatarUrl: data.avatar_url || null };
                if (linkedKakao) _gwIdentitySyncOnce(user.id).catch(() => {});
                else {
                    // 카카오 연결 중 리다이렉트로 돌아온 경우(인앱 브라우저) — 토큰이 살아 있으면 이어서 연결
                    let resume = false;
                    try { const t = Number(sessionStorage.getItem(_LINK_KAKAO_KEY)) || 0; resume = t > 0 && Date.now() - t < 5 * 60 * 1000; sessionStorage.removeItem(_LINK_KAKAO_KEY); } catch (_) {}
                    if (resume && _gwKakaoToken()) setTimeout(() => gtLinkKakao({ resume: true }), 900);
                }
                if (!target || target === 'gatheo') loginUI(data.name); else _finishBoot();
            } else if (data.status === 'rejected') {
                showToast('회원가입이 거절되었습니다. 관리자에게 문의해주세요.');
                await supabaseClient.auth.signOut();
            } else if (_bootPublicTarget(target)) {
                _finishBoot();
            } else {
                showPendingScreen(data.name);
            }
        }

        // --- 회원 관리 ---
        let _membersInflight = null;
        async function fetchMembers() {
            if (!supabaseClient) return [];
            if (_membersInflight) return _membersInflight;
            _membersInflight = (async () => {
                try {
                    const { data, error } = await supabaseClient.from('profiles').select('*').order('created_at', { ascending: false });
                    if (error) return [];
                    return (data || []).filter(m => m.member_type !== 'band');
                } finally {
                    setTimeout(() => { _membersInflight = null; }, 300);
                }
            })();
            return _membersInflight;
        }

        async function fetchBandProfiles() {
            if (!supabaseClient) return [];
            const { data, error } = await supabaseClient.from('profiles').select('*').eq('member_type', 'band').order('created_at', { ascending: false });
            return error ? [] : (data || []);
        }

        // --- 투표 ---
        async function fetchPolls() {
            if (!supabaseClient) return;
            const { data, error } = await supabaseClient.from('polls').select('*').order('created_at', { ascending: false });
            if (!error) { state.polls = data || []; updatePollBadges(); }
        }

        function updatePollBadges() {
            const open = state.polls.filter(p => p.status === 'open');
            const badge = document.getElementById('livePollBadge');
            const banner = document.getElementById('livePollBanner');
            if (badge) badge.style.display = open.length > 0 ? 'inline-flex' : 'none';
            if (banner) {
                if (open.length > 0) {
                    const titles = open.map(p => `"${escapeHtml(p.title)}"`).join(', ');
                    banner.innerHTML = `<div class="live-poll-banner-inner" onclick="goToVotesTab()"><span class="live-poll-banner-icon">🗳️</span><span class="live-poll-banner-text">투표 진행 중 (${open.length}건): ${titles}</span><span class="live-poll-banner-arrow">투표하기 →</span></div>`;
                    banner.classList.remove('hidden');
                } else {
                    banner.classList.add('hidden');
                }
            }
        }

        async function fetchPollVotes() {
            if (!supabaseClient) return;
            const { data, error } = await supabaseClient.from('poll_votes').select('*');
            if (!error) state.pollVotes = data || [];
        }

        function getCurrentUserProfileId() {
            if (!state.user) return null;
            const me = _gtMe();
            return me ? me.id : null;
        }

        // 같은 날에 여러 번 올라가도 1회로 카운트 — 예약 + 일정표 distinct 날짜 합집합
        // 참여 기록(2026-12-23 분리): 예약(참여 멤버로 들어간 날)과 일정표(팀 배정 + 직접 신청한 날)를 따로 센다 — 둘 다 「날짜 수」.
        // total 은 두 날짜의 합집합(같은 날 예약도 있고 일정표도 있으면 한 번). 지난 날짜(오늘 포함)만, 일정표 신청은 넘겨받은 schedules 의 날짜 범위 안만.
        function participationBreakdown(profileId, reservations, schedules) {
            const out = { res: 0, sched: 0, total: 0 };
            if (!profileId) return out;
            const today = new Date().toLocaleDateString('en-CA');
            const resDates = new Set(), schedDates = new Set();
            (reservations || []).forEach(r => {
                if (Array.isArray(r.participant_ids) && r.participant_ids.includes(profileId) && r.res_date && r.res_date <= today) resDates.add(r.res_date);
            });
            (schedules || []).forEach(s => {
                if (Array.isArray(s.members) && s.members.some(m => m.memberId === profileId) && s.date && s.date <= today) schedDates.add(s.date);
            });
            const scopeDates = new Set((schedules || []).map(s => s.date).filter(Boolean));
            const inScope = (d) => d && d <= today && scopeDates.has(d);
            Object.entries(state.scheduleAttendees || {}).forEach(([d, ids]) => {
                if (inScope(d) && Array.isArray(ids) && ids.includes(profileId)) schedDates.add(d);
            });
            Object.entries(state.scheduleGroupAttendees || {}).forEach(([d, groups]) => {
                if (inScope(d) && groups && Object.values(groups).some(ids => Array.isArray(ids) && ids.includes(profileId))) schedDates.add(d);
            });
            Object.entries(state.scheduleSlotAttendees || {}).forEach(([d, slots]) => {
                if (inScope(d) && slots && Object.values(slots).some(ids => Array.isArray(ids) && ids.includes(profileId))) schedDates.add(d);
            });
            out.res = resDates.size; out.sched = schedDates.size; out.total = new Set([...resDates, ...schedDates]).size;
            return out;
        }
        function countParticipationDates(profileId, reservations, schedules) {
            return participationBreakdown(profileId, reservations, schedules).total;
        }

        function getMyVote(pollId) {
            const myId = getCurrentUserProfileId();
            if (!myId) return null;
            return state.pollVotes.find(v => v.poll_id === pollId && v.voter_id === myId) || null;
        }

        function addPollOption() {
            const titleEl = document.getElementById('pollTitle');
            if (titleEl) state.editingPoll.title = titleEl.value;
            state.editingPoll.options.push('');
            renderAdminPollsSection(document.getElementById('adminPollContent'));
        }

        function removePollOption(idx) {
            if (state.editingPoll.options.length <= 2) { showToast('최소 2개 옵션이 필요합니다.'); return; }
            const titleEl = document.getElementById('pollTitle');
            if (titleEl) state.editingPoll.title = titleEl.value;
            state.editingPoll.options.splice(idx, 1);
            renderAdminPollsSection(document.getElementById('adminPollContent'));
        }

        function updatePollOption(idx, value) {
            state.editingPoll.options[idx] = value;
        }

        async function createPoll() {
            const title = document.getElementById('pollTitle').value.trim();
            const options = state.editingPoll.options.map(o => o.trim()).filter(Boolean);
            const multiSelect = document.getElementById('pollMulti').checked;
            const anonymous = document.getElementById('pollAnon').checked;
            if (!title) { showToast('투표 제목을 입력해주세요.'); return; }
            if (options.length < 2) { showToast('옵션을 2개 이상 입력해주세요.'); return; }
            const creatorName = (state.user && state.user.nickname) || '관리자';
            const { error } = await supabaseClient.from('polls').insert([{
                title, options, multi_select: multiSelect, anonymous, status: 'open',
                created_by: state.user.kakaoId, creator_name: creatorName
            }]);
            if (error) { showToast('투표 생성 실패: ' + error.message); return; }
            state.editingPoll = { options: ['', ''], title: '' };
            await fetchPolls();
            renderAdminPollsSection(document.getElementById('adminPollContent'));
        }

        async function closePoll(pollId) {
            if (!confirm('이 투표를 종료하시겠습니까?')) return;
            const { error } = await supabaseClient.from('polls').update({ status: 'closed', closed_at: new Date().toISOString() }).eq('id', pollId);
            if (error) { showToast('종료 실패: ' + error.message); return; }
            await fetchPolls();
            renderAdminPollsSection(document.getElementById('adminPollContent'));
        }

        async function reopenPoll(pollId) {
            const { error } = await supabaseClient.from('polls').update({ status: 'open', closed_at: null }).eq('id', pollId);
            if (error) { showToast('재오픈 실패: ' + error.message); return; }
            await fetchPolls();
            renderAdminPollsSection(document.getElementById('adminPollContent'));
        }

        async function deletePoll(pollId) {
            if (!confirm('이 투표를 완전히 삭제하시겠습니까? (모든 투표 결과가 사라집니다)')) return;
            const { error } = await supabaseClient.from('polls').delete().eq('id', pollId);
            if (error) { showToast('삭제 실패: ' + error.message); return; }
            await fetchPolls(); await fetchPollVotes();
            renderAdminPollsSection(document.getElementById('adminPollContent'));
        }

        async function submitVote(pollId) {
            const myId = getCurrentUserProfileId();
            if (!myId) { showToast('가입 승인된 멤버만 투표할 수 있습니다.'); return; }
            const checked = Array.from(document.querySelectorAll(`input[name="vote-${pollId}"]:checked`)).map(el => parseInt(el.value));
            if (checked.length === 0) { showToast('옵션을 선택해주세요.'); return; }
            const poll = state.polls.find(p => p.id === pollId);
            if (!poll) return;
            if (!poll.multi_select && checked.length > 1) { showToast('1개만 선택 가능합니다.'); return; }
            const myName = (state.cachedMembers.find(m => m.id === myId) || {}).name || '익명';
            const existing = getMyVote(pollId);
            let error;
            if (existing) {
                ({ error } = await supabaseClient.from('poll_votes').update({ option_indices: checked, voter_name: myName }).eq('id', existing.id));
            } else {
                ({ error } = await supabaseClient.from('poll_votes').insert([{ poll_id: pollId, voter_id: myId, voter_name: myName, option_indices: checked }]));
            }
            if (error) { showToast('투표 실패: ' + error.message); return; }
            await fetchPollVotes();
            if (state.memberPanelTab === 'votes') renderMemberPanel();
        }

        async function cancelMyVote(pollId) {
            if (!confirm('투표를 취소하시겠습니까?')) return;
            const existing = getMyVote(pollId);
            if (!existing) return;
            const { error } = await supabaseClient.from('poll_votes').delete().eq('id', existing.id);
            if (error) { showToast('취소 실패: ' + error.message); return; }
            await fetchPollVotes();
            if (state.memberPanelTab === 'votes') renderMemberPanel();
        }

        function sharePollKakao(pollId) {
            const poll = state.polls.find(p => p.id === pollId);
            if (!poll) return;
            if (typeof Kakao === 'undefined' || !Kakao.isInitialized()) { showToast('카카오 SDK가 초기화되지 않았습니다.'); return; }
            const siteUrl = window.location.origin + window.location.pathname;
            const optionLines = (poll.options || []).map((o, i) => `  ${i + 1}. ${o}`).join('\n');
            const voteCount = state.pollVotes.filter(v => v.poll_id === pollId).length;
            const modeTag = [poll.multi_select ? '복수 선택 가능' : '단일 선택', poll.anonymous ? '익명' : '기명'].join(' · ');
            const text = [
                '🗳️ [게더올어라운드 투표]',
                '',
                `📊 ${poll.title}`,
                '',
                `📋 선택지 (${(poll.options || []).length}개)`,
                optionLines,
                '',
                `👥 현재 ${voteCount}명 참여 중 · ${modeTag}`,
                '',
                '지금 바로 투표에 참여해보세요! 👇'
            ].join('\n');
            Kakao.Link.sendDefault({ objectType: 'text', text, link: { webUrl: siteUrl, mobileWebUrl: siteUrl } });
        }

        function _kakaoLink(text) {
            if (typeof Kakao === 'undefined' || !Kakao.isInitialized()) { showToast('카카오 SDK가 초기화되지 않았습니다.'); return; }
            const siteUrl = window.location.origin + window.location.pathname;
            Kakao.Link.sendDefault({ objectType: 'text', text, link: { webUrl: siteUrl, mobileWebUrl: siteUrl } });
        }

        function shareLastReservationKakao() {
            const r = state.lastReservation;
            if (!r) return;
            const memberNames = (r.participantIds || [])
                .map(id => (state.cachedMembers.find(m => m.id === id) || {}).name || '')
                .filter(Boolean);
            const membersLine = memberNames.length > 0 ? memberNames.join(', ') : '미정';
            const lines = [
                '🎸 [게더올어라운드 합주 예약]',
                '',
                `📅 일시    ${r.dateStr} ${r.timeStr}`,
                `👤 예약자  ${r.name}`,
                `👥 멤버    ${membersLine}`,
            ];
            if (r.etc) lines.push(`📝 기타    ${r.etc}`);
            lines.push('');
            lines.push('같이 합주해요! 🎵');
            _kakaoLink(lines.join('\n'));
        }

        function notifyAdminReservationKakao() {
            const r = state.lastReservation;
            if (!r) return;
            const memberNames = (r.participantIds || [])
                .map(id => (state.cachedMembers.find(m => m.id === id) || {}).name || '')
                .filter(Boolean);
            const membersLine = memberNames.length > 0 ? memberNames.join(', ') : '미정';
            const now = new Date().toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            const lines = [
                '🔔 [GAA 예약 신청 알림]',
                '',
                `📅 일시    ${r.dateStr} ${r.timeStr}`,
                `👤 신청자  ${r.name}`,
                `👥 멤버    ${membersLine}`,
            ];
            if (r.etc) lines.push(`📝 기타    ${r.etc}`);
            lines.push('');
            lines.push(`⏰ 신청 시각: ${now}`);
            lines.push('관리자 페이지에서 확인 후 승인해 주세요!');
            _kakaoLink(lines.join('\n'));
        }

        function notifyAdminSignupKakao(name, instruments) {
            const instLine = instruments ? `🎵 세션    ${instruments}` : '';
            const now = new Date().toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
            const lines = [
                '🙋 [GAA 가입 신청 알림]',
                '',
                `👤 신청자  ${name}`,
            ];
            if (instLine) lines.push(instLine);
            lines.push('');
            lines.push(`⏰ 신청 시각: ${now}`);
            lines.push('관리자 페이지에서 확인 후 승인해 주세요!');
            _kakaoLink(lines.join('\n'));
        }

        // ── Web Push Notifications ──────────────────────────────────────────
        let _swReg = null;

        async function initServiceWorker() {
            if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
            try {
                _swReg = await navigator.serviceWorker.register('/sw.js');
            } catch (e) { console.warn('SW registration failed', e); }
        }

        // ── PWA 앱 설치 안내 배너 ────────────────────────────────────────────
        let _deferredInstallPrompt = null;
        const INSTALL_DISMISS_KEY = 'gaa_install_dismissed';

        function _isStandalone() {
            return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
        }
        function _isIOS() {
            const ua = navigator.userAgent || '';
            if (/iphone|ipad|ipod/i.test(ua) && !window.MSStream) return true;
            return /macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1; // iPadOS 13+ 는 Mac Safari UA 로 보인다
        }
        // iOS 에서 Safari 인가 (Chrome·Firefox·Edge·Opera 는 각자 UA 표식이 있다) — 인앱은 _isInAppBrowser 가 먼저 걸러낸다
        function _isIOSSafari() {
            return _isIOS() && !/crios|fxios|edgios|opr\/|opt\/|yabrowser|duckduckgo/i.test(navigator.userAgent || '');
        }
        function _isAndroid() {
            return /android/i.test(navigator.userAgent);
        }
        // 카카오톡/인스타/페북/네이버/라인 등 인앱 브라우저(WebView) 감지 — PWA 설치 불가
        function _isInAppBrowser() {
            const ua = (navigator.userAgent || '').toLowerCase();
            return /kakaotalk|instagram|fban|fbav|fb_iab|line\/|naver\(inapp|daumapps|everytimeapp|band\//.test(ua);
        }

        // Android/Chrome: 설치 가능 시점에 이벤트 발생
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            _deferredInstallPrompt = e;
            maybeShowInstallBanner();
        });
        window.addEventListener('appinstalled', () => {
            _deferredInstallPrompt = null;
            const b = document.getElementById('installBanner');
            if (b) b.style.display = 'none';
            try { localStorage.setItem(INSTALL_DISMISS_KEY, '1'); } catch (_) {}
        });

        // 설치 절차 안내 문구 — 2026-09 기준 최신 OS·브라우저 UI 로 점검
        //  · iOS 26 Safari: 하단 공유 → (목록 아래) 홈 화면에 추가 → 추가. 컴팩트 레이아웃이면 주소창 옆 ··· → 공유.
        //    iOS 26 부터 추가 시트에 '웹 앱으로 열기' 토글이 있다(기본 켜짐). Chrome 등 타 브라우저도 iOS 16.4+ 부터 같은 방식.
        //  · Android Chrome: ⋮ → '홈 화면에 추가' → 팝업에서 '설치'(기존 '앱 설치' 항목은 이렇게 바뀌었다).
        //    삼성 인터넷: 하단 ≡ → 현재 페이지 추가 → 홈 화면 (주소창 설치 아이콘도 가능).
        const _SHARE_ICON = '<svg class="ig-ico" viewBox="0 0 24 28" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-label="공유"><path d="M12 3v14"/><path d="M7 8l5-5 5 5"/><path d="M8 12H5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V13a1 1 0 0 0-1-1h-3"/></svg>';
        function _installGuideHTML(kind) {
            const step = (mark, html) => `<div class="ig-step">${mark} ${html}</div>`;
            if (kind === 'ios-safari') {
                return step('①', `Safari 아래쪽 <strong>공유</strong> ${_SHARE_ICON} 버튼을 누르세요. <span class="ig-sub">(주소창 옆 <strong>···</strong> 메뉴만 보이면 ··· → 공유)</span>`)
                    + step('②', `목록을 아래로 내려 <strong>홈 화면에 추가</strong>를 선택하세요.`)
                    + step('③', `오른쪽 위 <strong>추가</strong>를 누르세요. <span class="ig-sub">(‘웹 앱으로 열기’는 켠 채로)</span>`);
            }
            if (kind === 'ios-other') {
                return step('①', `주소창 옆 <strong>⋮</strong> 메뉴(또는 공유 ${_SHARE_ICON} 버튼) → <strong>공유</strong>를 누르세요.`)
                    + step('②', `<strong>홈 화면에 추가</strong>를 선택한 뒤 오른쪽 위 <strong>추가</strong>를 누르세요.`)
                    + `<div class="ig-step ig-sub">항목이 안 보이면 이 주소를 <strong>Safari</strong>에서 열어 진행해 주세요.</div>`;
            }
            return step('•', `<strong>Chrome</strong>: 오른쪽 위 <strong>⋮</strong> 메뉴 → <strong>홈 화면에 추가</strong> → <strong>설치</strong>`)
                + step('•', `<strong>삼성 인터넷</strong>: 아래 <strong>≡</strong> 메뉴 → <strong>현재 페이지 추가</strong> → <strong>홈 화면</strong> <span class="ig-sub">(주소창의 설치 아이콘도 돼요)</span>`);
        }

        function maybeShowInstallBanner() {
            if (_isStandalone()) return;                 // 이미 설치/실행 중
            try { if (localStorage.getItem(INSTALL_DISMISS_KEY)) return; } catch (_) {}
            const banner = document.getElementById('installBanner');
            if (!banner) return;
            const title = document.getElementById('installBannerTitle');
            const desc = document.getElementById('installBannerDesc');
            const iosGuide = document.getElementById('installBannerIosGuide');
            const androidGuide = document.getElementById('installBannerAndroidGuide');
            const actions = document.getElementById('installBannerActions');
            const inappBtn = document.getElementById('installBannerInappBtn');
            const inappGuide = document.getElementById('installBannerInappGuide');
            // 모든 보조 섹션 초기화
            [iosGuide, androidGuide, actions, inappBtn, inappGuide].forEach(el => { if (el) el.style.display = 'none'; });
            if (title) title.textContent = '앱으로 설치하기';
            if (desc) desc.textContent = '홈 화면에 추가해 앱처럼 빠르게 이용하세요.';

            if (_isInAppBrowser()) {
                // 카카오톡 등 인앱 브라우저 → 설치 불가, 기본 브라우저로 유도
                if (title) title.textContent = '기본 브라우저에서 열어주세요';
                if (desc) desc.textContent = '카카오톡 등 앱 안에서는 설치할 수 없어요.';
                // Android는 외부 브라우저 강제 호출 가능, iOS는 수동 안내
                if (_isAndroid()) { if (inappBtn) inappBtn.style.display = 'block'; }
                else { if (inappGuide) inappGuide.style.display = 'block'; }
                banner.style.display = 'block';
            } else if (_isIOS()) {
                // iOS 는 beforeinstallprompt 가 없다 → 브라우저별 홈 화면 추가 수동 안내
                if (iosGuide) { iosGuide.innerHTML = _installGuideHTML(_isIOSSafari() ? 'ios-safari' : 'ios-other'); iosGuide.style.display = 'block'; }
                banner.style.display = 'block';
            } else if (_deferredInstallPrompt) {
                if (actions) actions.style.display = 'block';
                banner.style.display = 'block';
            } else if (_isAndroid()) {
                // 설치 이벤트가 아직/전혀 없는 안드로이드(삼성 인터넷·Firefox 등) → 메뉴 경로 수동 안내.
                // 이벤트가 나중에 오면 beforeinstallprompt 핸들러가 다시 그려 [설치하기] 버튼으로 바뀐다.
                if (androidGuide) { androidGuide.innerHTML = _installGuideHTML('android'); androidGuide.style.display = 'block'; }
                banner.style.display = 'block';
            }
        }

        function openInExternalBrowser() {
            const url = location.href;
            const ua = (navigator.userAgent || '').toLowerCase();
            if (_isAndroid()) {
                if (ua.includes('kakaotalk')) {
                    // 카카오톡 전용 스킴 — 외부(기본) 브라우저로 열기
                    location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url);
                    return;
                }
                // 그 외 안드로이드 인앱 → Chrome intent로 열기
                const noScheme = url.replace(/^https?:\/\//, '');
                location.href = 'intent://' + noScheme + '#Intent;scheme=https;package=com.android.chrome;end';
                return;
            }
            // iOS 등은 프로그래밍 방식 강제 불가 → 안내 노출
            const inappGuide = document.getElementById('installBannerInappGuide');
            if (inappGuide) inappGuide.style.display = 'block';
        }

        async function triggerInstall() {
            if (!_deferredInstallPrompt) return;
            _deferredInstallPrompt.prompt();
            try { await _deferredInstallPrompt.userChoice; } catch (_) {}
            _deferredInstallPrompt = null;
            const b = document.getElementById('installBanner');
            if (b) b.style.display = 'none';
        }

        function dismissInstallBanner() {
            const b = document.getElementById('installBanner');
            if (b) b.style.display = 'none';
            try { localStorage.setItem(INSTALL_DISMISS_KEY, '1'); } catch (_) {}
        }

        function initInstallBanner() {
            // iOS·인앱 브라우저는 beforeinstallprompt 이벤트가 없으므로 로드 시 직접 판단(첫 화면 안정화 후).
            // 안드로이드는 이벤트를 조금 기다렸다가(Chrome 은 보통 수 초 안에 준다) 없으면 수동 안내로.
            if (_isIOS() || _isInAppBrowser()) setTimeout(maybeShowInstallBanner, 1200);
            else if (_isAndroid()) setTimeout(maybeShowInstallBanner, 3000);
        }

        async function getAdminPushSubscriptions() {
            if (!supabaseClient) return [];
            const { data } = await supabaseClient
                .from('profiles')
                .select('push_subscription')
                .in('role', ['운영 총괄', '총괄', '세션장'])
                .not('push_subscription', 'is', null);
            return (data || []).map(r => r.push_subscription).filter(Boolean);
        }

        async function sendAdminPush(title, body, opts = {}) { // opts.roles: 수신 역할 좁히기(예: ['운영 총괄'])
            // ⚠️ 반드시 "릴레이 우선 + 직접 발송 폴백" 하이브리드 유지할 것 (둘 중 하나만 쓰지 말 것).
            //  - 릴레이(/notify-admins)는 service role 로 '모든' 관리자에게 발송 → 커버리지 완전.
            //    (직접 발송은 호출자 RLS 로 읽히는 일부 관리자만 도달 → 운영총괄 등이 누락됨.
            //     이 때문에 로그인 멤버의 예약 알림이 운영총괄에게 안 오던 버그가 있었음. 2026-07-07)
            //  - 릴레이가 실패(예: Cloudflare SUPABASE_* env 미설정)하면 직접 발송으로 폴백.
            //    (릴레이 단독은 env 없으면 전부 죽으므로 폴백 필수.)
            try {
                const r = await fetch('/notify-admins', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(Array.isArray(opts.roles) && opts.roles.length ? { title, body, roles: opts.roles } : { title, body })
                });
                const j = await r.json().catch(() => ({}));
                console.log('[push] notify-admins:', r.status, j);
                if (r.ok && j && j.ok) return; // 릴레이 성공 → 전원 발송 완료
                console.warn('[push] relay failed — falling back to direct send');
            } catch (e) { console.warn('[push] notify-admins error — falling back to direct', e); }
            // 폴백: 클라가 RLS 로 읽을 수 있는 구독으로 직접 발송(커버리지는 제한적)
            try {
                const subs = await getAdminPushSubscriptions();
                console.log('[push] direct fallback subs:', subs.length);
                const results = await Promise.allSettled(subs.map(sub =>
                    fetch('/push', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ title, body, subscription: sub })
                    }).then(r => r.json())
                ));
                console.log('[push] direct results:', results);
            } catch (e) { console.warn('[push] direct fallback error', e); }
        }

        async function subscribePush() {
            if (!_swReg) { showToast('서비스 워커가 준비되지 않았습니다. 잠시 후 다시 시도해주세요.'); return; }
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') { showToast('알림 권한을 허용해주세요.'); return; }
            try {
                const res = await fetch('/push?key');
                const { key } = await res.json();
                if (!key) { showToast('VAPID 키가 설정되지 않았습니다. Cloudflare 환경 변수를 확인해주세요.', 6000); return; }
                const opts = { userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) };
                let sub;
                try { sub = await _swReg.pushManager.subscribe(opts); }
                catch (e) {
                    // 이 브라우저에 예전 서버 키로 만든 구독이 남아 있으면 브라우저가 거절한다(「A subscription with a different applicationServerKey already exists」, 2026-11-30 실사용)
                    //  — 옛 구독을 해지하고 한 번 다시 만든다.
                    const old = await _swReg.pushManager.getSubscription().catch(() => null);
                    if (!old) throw e;
                    await old.unsubscribe().catch(() => {});
                    sub = await _swReg.pushManager.subscribe(opts);
                }
                const q = state.user.authType === 'email'
                    ? supabaseClient.from('profiles').update({ push_subscription: sub.toJSON() }).eq('id', state.user.profileId || state.user.kakaoId)
                    : supabaseClient.from('profiles').update({ push_subscription: sub.toJSON() }).eq('kakao_id', state.user.kakaoId);
                const { error: saveErr } = await q;
                if (saveErr) { console.error('푸시 구독 저장 실패:', saveErr); showToast('알림 설정을 저장하지 못했습니다. 잠시 후 다시 시도해주세요.', 5000); return; }
                showToast('✅ 푸시 알림을 켰어요. 내 예약 승인·거절, 새 공지, 새 합주 일정을 알려드려요.', 5000);
                render();
            } catch (e) { showToast('구독 실패: ' + e.message, 5000); }
        }

        async function unsubscribePush() {
            try {
                if (_swReg) {
                    const sub = await _swReg.pushManager.getSubscription();
                    if (sub) await sub.unsubscribe();
                }
                const q2 = state.user.authType === 'email'
                    ? supabaseClient.from('profiles').update({ push_subscription: null }).eq('id', state.user.profileId || state.user.kakaoId)
                    : supabaseClient.from('profiles').update({ push_subscription: null }).eq('kakao_id', state.user.kakaoId);
                await q2;
                showToast('푸시 알림이 비활성화되었습니다.');
                render();
            } catch (e) { showToast('구독 해제 실패: ' + e.message, 5000); }
        }

        async function getPushSubscriptionStatus() {
            if (!_swReg || !('PushManager' in window)) return 'unsupported';
            const sub = await _swReg.pushManager.getSubscription().catch(() => null);
            return sub ? 'subscribed' : 'unsubscribed';
        }

        function urlBase64ToUint8Array(base64String) {
            const padding = '='.repeat((4 - base64String.length % 4) % 4);
            const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
            const rawData = atob(base64);
            return Uint8Array.from([...rawData].map(c => c.charCodeAt(0)));
        }

        async function renderAdminPushSection(container) {
            const supported = ('serviceWorker' in navigator) && ('PushManager' in window);
            const status = supported ? await getPushSubscriptionStatus() : 'unsupported';
            const isOn = status === 'subscribed';
            container.innerHTML = `
                <div class="admin-section">
                    <div style="font-size:1rem;font-weight:700;margin-bottom:12px">🔔 브라우저 푸시 알림</div>
                    ${!supported ? `<p style="color:var(--wds-gray-500);font-size:0.88rem">이 브라우저는 푸시 알림을 지원하지 않습니다.</p>` : `
                    <p style="font-size:0.85rem;color:var(--wds-gray-600);margin-bottom:14px">
                        활성화하면 새 예약 신청, 가입 신청 시 이 기기로 푸시 알림을 받을 수 있습니다.<br>
                        <span style="color:var(--wds-gray-400);font-size:0.78rem">※ 브라우저/탭이 닫혀있어도 알림이 옵니다 (Service Worker 기반)</span>
                    </p>
                    <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
                        <span style="font-size:0.9rem;font-weight:600">현재 상태: ${isOn
                            ? '<span style="color:#16a34a">🟢 활성화됨</span>'
                            : '<span style="color:var(--wds-gray-400)">⚪ 비활성화</span>'}
                        </span>
                        ${isOn
                            ? `<button class="gaa-btn gaa-btn-sm gaa-btn-secondary" type="button" onclick="unsubscribePush()">알림 끄기</button>`
                            : `<button class="gaa-btn gaa-btn-sm gaa-btn-primary" type="button" onclick="subscribePush()">알림 켜기</button>`
                        }
                        ${isOn ? `<button class="gaa-btn gaa-btn-sm gaa-btn-secondary" type="button" onclick="testPush()">테스트 알림</button>` : ''}
                    </div>
                    <div style="margin-top:16px;padding:12px;background:var(--wds-gray-100);border-radius:var(--wds-radius-s);font-size:0.78rem;color:var(--wds-gray-500)">
                        💡 <strong style="color:var(--wds-gray-700)">최초 설정 가이드</strong><br>
                        1. 아래 버튼으로 VAPID 키 생성<br>
                        2. Cloudflare Pages → Settings → 환경변수에 <code>VAPID_PUBLIC_KEY</code>, <code>VAPID_PRIVATE_KEY</code>, <code>VAPID_SUBJECT</code> 설정<br>
                        3. Supabase SQL 에디터에서 실행: <code>ALTER TABLE profiles ADD COLUMN IF NOT EXISTS push_subscription jsonb;</code><br>
                        <button class="gaa-btn gaa-btn-xs gaa-btn-secondary" style="margin-top:8px" type="button" onclick="generateVapidKeys()">VAPID 키 생성</button>
                    </div>
                    `}
                </div>`;
        }

        async function testPush() {
            const btn = event.target;
            btn.disabled = true;
            btn.textContent = '전송 중...';
            try {
                const subs = await getAdminPushSubscriptions();
                if (!subs.length) { showToast('저장된 구독 정보가 없습니다. Supabase profiles 테이블에서 push_subscription 컬럼이 있는지, 값이 저장됐는지 확인해주세요.', 6000); return; }
                const results = await Promise.allSettled(subs.map(async sub => {
                    const r = await fetch('/push', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ title: '🔔 테스트 알림', body: '푸시 알림이 정상 작동합니다!', subscription: sub })
                    });
                    const text = await r.text();
                    return { httpStatus: r.status, contentType: r.headers.get('content-type') || '', body: text };
                }));
                const msgs = results.map((r, i) => {
                    if (r.status !== 'fulfilled') return `구독${i+1}: ❌ ${r.reason?.message || r.reason}`;
                    const { httpStatus, contentType, body } = r.value;
                    return `구독${i+1}: HTTP ${httpStatus} · ${contentType}\n${body.slice(0, 300)}`;
                }).join('\n\n');
                gtSheetOpen(`푸시 테스트 결과 · ${subs.length}개 구독`, `<div style="white-space:pre-wrap;font-size:0.86rem;line-height:1.6;word-break:break-all">${escapeHtml(msgs)}</div>`);
            } catch (e) {
                showToast('오류: ' + e.message, 5000);
            } finally {
                btn.disabled = false;
                btn.textContent = '테스트 알림';
            }
        }

        async function generateVapidKeys() {
            const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
            const pub = await crypto.subtle.exportKey('raw', keyPair.publicKey);
            const priv = await crypto.subtle.exportKey('pkcs8', keyPair.privateKey);
            const toB64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
            const pubB64 = toB64url(pub);
            const privB64 = toB64url(priv);
            alert(`VAPID 키 생성 완료!\n\nCLOUDFLARE 환경변수에 설정하세요:\n\nVAPID_PUBLIC_KEY:\n${pubB64}\n\nVAPID_PRIVATE_KEY:\n${privB64}\n\nVAPID_SUBJECT:\nmailto:admin@example.com\n\n(이 창을 닫기 전에 복사하세요)`);
        }

        // ── 운영안내 문서 ─────────────────────────────────────────────────
        async function fetchDocs() {
            if (!supabaseClient) return;
            const { data, error } = await supabaseClient.from('documents').select('*').order('sort_order', { ascending: true }).order('created_at', { ascending: true });
            if (!error) state.docs = data || [];
        }

        function renderMarkdown(md) {
            if (typeof marked === 'undefined' || typeof DOMPurify === 'undefined') {
                // CDN 미로드: 편집기가 저장한 HTML 은 최소 살균으로 그대로, 평문은 이스케이프 + 줄바꿈
                if (/^\s*<[a-z]/i.test(md || '')) return _htmlSanitizeFallback(md);
                return (md || '').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
            }
            return DOMPurify.sanitize(marked.parse(md || '', { breaks: true, gfm: true }));
        }

        // ── 문서 서식 편집기 (블로그형) ───────────────────────────────
        // 저장 형식은 그대로 마크다운 컬럼(content)을 쓰되 HTML을 담는다.
        // 표시 경로가 renderMarkdown = DOMPurify(marked.parse(...))라 마크다운/HTML 둘 다
        // 처리되므로, 기존 마크다운 문서도 편집기에서 열면 서식으로 보이고 그대로 저장된다.
        function docEditorHTML(id, initialHtml, placeholder, opts = {}) { // opts.image: 🖼 사진 버튼(커뮤니티 이미지 버킷에 올려 본문에 삽입)
            const b = (label, cmd, val, title, extra) =>
                `<button type="button" class="rte-btn" title="${title}" onmousedown="event.preventDefault()" onclick="rteExec('${id}','${cmd}'${val ? ",'" + val + "'" : ''})"${extra || ''}>${label}</button>`;
            return `
                <div class="rte-wrap" id="rte-wrap-${id}">
                    <div class="rte-toolbar">
                        ${b('<strong>B</strong>', 'bold', '', '굵게')}
                        ${b('<em>I</em>', 'italic', '', '기울임')}
                        ${b('<u>U</u>', 'underline', '', '밑줄')}
                        ${b('<s>S</s>', 'strikeThrough', '', '취소선')}
                        <div class="rte-sep"></div>
                        ${b('제목', 'formatBlock', 'h1', '제목(가장 큼)')}
                        ${b('큰제목', 'formatBlock', 'h2', '큰 제목')}
                        ${b('소제목', 'formatBlock', 'h3', '소제목')}
                        ${b('본문', 'formatBlock', 'p', '본문')}
                        <select class="rte-size" title="글자 크기" onmousedown="event.stopPropagation()" onchange="rteFontSize('${id}', this.value); this.value=''">
                            <option value="">글자 크기</option><option value="0.85em">작게</option><option value="1em">보통</option><option value="1.2em">크게</option><option value="1.45em">아주 크게</option><option value="1.8em">최대</option>
                        </select>
                        <div class="rte-sep"></div>
                        ${b('• 목록', 'insertUnorderedList', '', '글머리 기호')}
                        ${b('1. 목록', 'insertOrderedList', '', '번호 매기기')}
                        ${b('❝ 인용', 'formatBlock', 'blockquote', '인용구')}
                        <div class="rte-sep"></div>
                        ${b('☰', 'justifyLeft', '', '왼쪽 정렬')}
                        ${b('☰', 'justifyCenter', '', '가운데 정렬')}
                        <div class="rte-sep"></div>
                        <button type="button" class="rte-btn" title="링크" onmousedown="event.preventDefault()" onclick="rteLink('${id}')">🔗</button>
                        ${opts.image ? `<button type="button" class="rte-btn" title="사진 넣기" onmousedown="event.preventDefault()" onclick="rteImage('${id}')">🖼</button>` : ''}
                        ${b('─', 'insertHorizontalRule', '', '구분선')}
                        ${b('✕서식', 'removeFormat', '', '서식 지우기')}
                    </div>
                    <div class="rte-body" id="${id}" contenteditable="true" data-placeholder="${escapeHtml(placeholder || '내용을 입력하세요')}">${initialHtml || ''}</div>
                </div>`;
        }

        function rteExec(id, cmd, val) {
            const el = document.getElementById(id);
            if (!el) return;
            el.focus();
            try { document.execCommand('styleWithCSS', false, false); } catch (_) {}
            // 같은 블록 서식을 다시 누르면 본문으로 되돌린다 (토글)
            if (cmd === 'formatBlock' && val !== 'p') {
                const cur = (document.queryCommandValue('formatBlock') || '').toLowerCase();
                if (cur === val) val = 'p';
            }
            document.execCommand(cmd, false, val || null);
        }

        // 글자 크기(2026-10-21): execCommand('fontSize', 7) 가 남기는 <font size="7"> 을 <span style="font-size:…"> 로 바꾼다(<font> 는 저장하지 않음)
        function rteFontSize(id, em) {
            const el = document.getElementById(id); if (!el || !em) return;
            el.focus();
            try { document.execCommand('styleWithCSS', false, false); } catch (_) {}
            document.execCommand('fontSize', false, '7');
            el.querySelectorAll('font[size="7"]').forEach(f => {
                const sp = document.createElement('span');
                sp.style.fontSize = em; // '1em' = 보통(상속 크기) — 저장 시 _rteScrubStyles 가 font-size 만 남긴다
                while (f.firstChild) sp.appendChild(f.firstChild);
                f.replaceWith(sp);
            });
        }
        // 저장 전 인라인 style 정리: font-size·text-align 만 남긴다 — 붙여넣기로 딸려온 color/background 는 다크 모드에서 고정 색으로 남아 보기 흉하다(2026-10-21)
        function _rteScrubStyles(html) {
            try {
                const doc = new DOMParser().parseFromString(html, 'text/html');
                doc.body.querySelectorAll('[style]').forEach(n => {
                    const fs = n.style.fontSize, ta = n.style.textAlign;
                    n.removeAttribute('style');
                    if (fs) n.style.fontSize = fs;
                    if (ta) n.style.textAlign = ta;
                    if (!n.getAttribute('style')) n.removeAttribute('style');
                });
                doc.body.querySelectorAll('font').forEach(f => { const sp = doc.createElement('span'); while (f.firstChild) sp.appendChild(f.firstChild); f.replaceWith(sp); });
                doc.body.querySelectorAll('[color],[bgcolor]').forEach(n => { n.removeAttribute('color'); n.removeAttribute('bgcolor'); });
                return doc.body.innerHTML;
            } catch (_) { return html; }
        }

        function rteLink(id) {
            const el = document.getElementById(id);
            if (!el) return;
            el.focus();
            const sel = window.getSelection();
            const hasSel = sel && String(sel).trim().length > 0;
            const url = prompt('연결할 주소를 입력하세요 (예: https://...)');
            if (!url) return;
            const safe = /^(https?:|mailto:)/i.test(url) ? url : 'https://' + url.replace(/^\/+/, '');
            if (hasSel) document.execCommand('createLink', false, safe);
            else document.execCommand('insertHTML', false,
                `<a href="${escapeHtml(safe)}" target="_blank" rel="noopener">${escapeHtml(safe)}</a>`);
        }

        // 🖼 사진 넣기 — 파일 선택 → 긴 변 1600px JPEG 로 줄여 community-images 에 올리고 커서 자리에 <img>
        function rteImage(id) {
            const el = document.getElementById(id); if (!el) return;
            const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
            inp.onchange = async () => {
                const f = inp.files && inp.files[0]; if (!f) return;
                el.focus();
                try { document.execCommand('insertHTML', false, '<p class="rte-uploading">🖼 사진 올리는 중…</p>'); } catch (_) {}
                try {
                    const url = await uploadCommunityImage(await _rteShrink(f));
                    const html = `<p><img src="${escapeHtml(url)}" alt=""></p>`;
                    const ph = el.querySelector('.rte-uploading');
                    if (ph) ph.outerHTML = html; else el.insertAdjacentHTML('beforeend', html);
                } catch (e) {
                    el.querySelector('.rte-uploading')?.remove();
                    console.error('rteImage:', e); showToast('사진을 올리지 못했습니다. 잠시 후 다시 시도해주세요.');
                }
            };
            inp.click();
        }
        async function _rteShrink(file, max = 1600) {
            if (!/^image\//.test(file.type)) throw new Error('이미지 파일만 넣을 수 있습니다.');
            const bmp = await createImageBitmap(file).catch(() => null);
            if (!bmp) return file;
            const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
            if (s === 1 && file.size < 400 * 1024) return file;
            const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
            c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
            const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
            return new File([blob], 'desc.jpg', { type: 'image/jpeg' });
        }

        // 편집기 내용을 저장용으로 정리 — 저장 시점에도 한 번 살균한다(표시 경로와 이중 방어).
        // 문서 본문(마크다운 또는 HTML)에서 태그를 걷어낸 순수 텍스트 — 목록 미리보기용
        function docPlainText(content) {
            const t = document.createElement('div');
            // 블록 경계에 공백을 넣지 않으면 textContent가 "소제목굵게 본문"처럼 단어를 붙여버린다
            t.innerHTML = renderMarkdown(content || '').replace(/<\/(p|h[1-6]|li|div|blockquote|tr)>|<br\s*\/?>/gi, ' ');
            return (t.textContent || '').replace(/\s+/g, ' ').trim();
        }

        function rteValue(id) {
            const el = document.getElementById(id);
            if (!el) return '';
            const raw = el.innerHTML.trim();
            if (!raw || raw === '<br>' || !el.textContent.trim()) return '';
            const clean = _rteScrubStyles(raw);
            if (typeof DOMPurify !== 'undefined') return DOMPurify.sanitize(clean);
            // DOMPurify 미로드(CDN 지연·차단) 시에도 위험 요소는 남기지 않는다.
            // 표시 경로에도 폴백 이스케이프가 있지만, 애초에 저장하지 않는 편이 안전하다.
            return _htmlSanitizeFallback(clean);
        }
        // DOMPurify 없이 쓰는 최소 살균(저장·표시 공용): 위험 태그 제거, on* 속성·javascript: 주소 제거
        function _htmlSanitizeFallback(raw) {
            const doc = new DOMParser().parseFromString(raw, 'text/html');
            doc.body.querySelectorAll('script,style,iframe,object,embed,link,meta,form').forEach(n => n.remove());
            doc.body.querySelectorAll('*').forEach(n => {
                [...n.attributes].forEach(a => {
                    const name = a.name.toLowerCase();
                    if (name.startsWith('on')) n.removeAttribute(a.name);
                    else if ((name === 'href' || name === 'src') && /^\s*javascript:/i.test(a.value)) n.removeAttribute(a.name);
                });
            });
            return doc.body.innerHTML;
        }

        // ── 운영안내의 고정 탭 「공간 이용 안내」(2026-11-24) — 합주팀 운영 안내와 같은 4절(spaceGuideParts). 문서(documents)가 아니라 코드에 있는 내용이라 관리자 문서관리에는 안 나온다.
        //   출입 번호·담당자 연락처는 서버(/gatheo-api space_info, 승인된 멤버만)에서 받아 채운다 — 값은 합주팀 쪽과 같은 표(band_settings).
        const GT_SPACE_CAT = '공간 이용 안내';
        function gtSpaceGuideHTML() {
            const adminForm = isSuper() ? `
                <div class="band-guide-admin" id="gtSpaceAdmin">
                    <div class="band-guide-note">운영 총괄에게만 보이는 입력 칸이에요. 저장하면 게더링 멤버와 고정 합주팀의 안내에 함께 반영됩니다.</div>
                    <div class="gt-space-grid">
                        <label>1층 현관 번호<input type="text" id="gs-door_1f" maxlength="40" autocomplete="off" placeholder="예: 1234*"></label>
                        <label>지하 1층 번호<input type="text" id="gs-door_b1" maxlength="40" autocomplete="off" placeholder="예: 12345678*"></label>
                        <label>운영담당자 연락처<input type="text" id="gs-ops_contact" maxlength="60" autocomplete="off" placeholder="010-0000-0000 (이름)"></label>
                        <label>음향담당자 연락처<input type="text" id="gs-sound_contact" maxlength="60" autocomplete="off" placeholder="010-0000-0000 (이름)"></label>
                    </div>
                    <div id="gtSpaceAdminResult" style="font-size:0.88rem;text-align:center;min-height:22px;padding:2px 0"></div>
                    <div style="text-align:right"><button type="button" class="gaa-btn gaa-btn-sm gaa-btn-primary" onclick="gtSpaceSave(this)">저장</button></div>
                </div>` : '';
            return spaceGuideParts('gtSpace', adminForm).map((x, i) => `
                <div class="docs-card${x.open ? '' : ' collapsed'}" id="docs-card-space-${i}">
                    <div class="docs-card-title" onclick="toggleDocsCard('space-${i}')"><span class="docs-toggle-icon">▼</span><span style="flex:1">${x.icon} ${x.title}</span></div>
                    <div class="docs-card-body"><div class="docs-card-content gt-space-body">${x.body}</div></div>
                </div>`).join('');
        }
        function gtSpaceApply() {
            if (!document.getElementById('gtSpaceDoor') || !state.spaceInfo) return; // 아직 못 받았으면 「불러오는 중…」 그대로
            const s = state.spaceInfo;
            spaceGuideApply('gtSpace', s);
            ['door_1f', 'door_b1', 'ops_contact', 'sound_contact'].forEach(k => { const el = document.getElementById('gs-' + k); if (el && document.activeElement !== el) el.value = s[k] || ''; });
            const res = document.getElementById('gtSpaceAdminResult');
            if (res && state.spaceInfoMissing) { res.textContent = '저장 표가 없습니다 — Supabase SQL Editor 에서 20261124_band_settings.sql 을 실행해주세요.'; res.style.color = '#e74c3c'; }
        }
        async function gtSpaceLoad() {
            const who = state.user && state.user.kakaoId;
            if (!who) return;
            let out = null;
            try { out = await _gwAction('space_info'); } catch (e) { console.warn('space_info 실패:', e); }
            if (!state.user || state.user.kakaoId !== who) return; // 그사이 로그아웃·계정 전환
            state.spaceInfo = out && out.ok && out.settings ? out.settings : {};
            state.spaceInfoMissing = !!(out && out.missing);
            gtSpaceApply();
        }
        async function gtSpaceSave(btn) {
            if (!isSuper()) return;
            const res = document.getElementById('gtSpaceAdminResult');
            const show = (msg, ok) => { if (res) { res.textContent = msg; res.style.color = ok ? '#00b894' : '#e74c3c'; } };
            if (btn && btn.disabled) return;
            const settings = {};
            ['door_1f', 'door_b1', 'ops_contact', 'sound_contact'].forEach(k => { settings[k] = ((document.getElementById('gs-' + k) || {}).value || '').trim().slice(0, 60); });
            if (btn) btn.disabled = true;
            show('', true);
            try {
                const out = await _gwAction('space_info_save', { settings }, { interactive: true });
                if (!out || out.down) { show('이 환경에서는 저장할 수 없습니다.'); return; }
                if (!out.ok) { show(out.message || '저장하지 못했습니다. 잠시 후 다시 시도해주세요.'); return; }
                state.spaceInfo = out.settings || settings; state.spaceInfoMissing = false;
                gtSpaceApply();
                show('저장했습니다. 멤버·합주팀 안내에 바로 반영됩니다.', true);
            } finally { if (btn) btn.disabled = false; }
        }

        function renderDocsPage(container) {
            const docs = state.docs || [];
            const isAdmin = canApproveRes();
            const categories = [];
            docs.forEach(d => { if (d.category && !categories.includes(d.category)) categories.push(d.category); });
            categories.push(GT_SPACE_CAT); // 고정 탭은 문서 분류 뒤에
            const selectedCat = state.docsCategory && categories.includes(state.docsCategory) ? state.docsCategory : categories[0];

            const catTabs = categories.map(c => {
                const safeCat = c.replace(/'/g, "\\'").replace(/"/g, '&quot;');
                return `<button type="button" class="docs-cat-tab${c === selectedCat ? ' active' : ''}" onclick="state.docsCategory='${safeCat}';render()">${escapeHtml(c)}</button>`;
            }).join('');

            const addBtn = isAdmin ? `<div style="text-align:right;margin-top:16px"><button class="gaa-btn gaa-btn-sm gaa-btn-primary" type="button" onclick="quickAddDoc()">+ 새 문서 추가</button></div>` : '';
            if (selectedCat === GT_SPACE_CAT) {
                container.innerHTML = `
                    <div class="docs-categories">${catTabs}</div>
                    <div class="docs-list">${gtSpaceGuideHTML()}</div>
                    ${addBtn}
                `;
                gtSpaceApply();  // 받아 둔 값이 있으면 바로
                gtSpaceLoad();   // 열 때마다 최신 값
                return;
            }
            const filtered = docs.filter(d => d.category === selectedCat);
            const cards = filtered.map(d => {
                const safeC = (d.category||'').replace(/"/g,'&quot;');
                const safeT = (d.title||'').replace(/"/g,'&quot;');
                const adminBar = isAdmin ? `
                    <div style="display:flex;gap:6px;margin-top:10px;justify-content:flex-end">
                        <button class="gaa-btn gaa-btn-xs gaa-btn-primary" type="button" onclick="toggleDocEdit('${d.id}')">수정</button>
                        <button class="gaa-btn gaa-btn-xs gaa-btn-danger" type="button" onclick="deleteDoc('${d.id}')">삭제</button>
                    </div>` : '';
                const editBlock = isAdmin ? `
                    <div class="doc-edit-${d.id}" style="display:none">
                        <input id="doc-edit-cat-${d.id}" type="text" value="${safeC}" placeholder="카테고리" style="width:100%;margin-bottom:6px;padding:8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.85rem;box-sizing:border-box">
                        <input id="doc-edit-title-${d.id}" type="text" value="${safeT}" placeholder="제목" style="width:100%;margin-bottom:6px;padding:8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.9rem;box-sizing:border-box">
                        <input id="doc-edit-summary-${d.id}" type="text" value="${(d.summary||'').replace(/"/g,'&quot;')}" placeholder="간단 요약 (제목 옆에 작은 글씨로 표시)" style="width:100%;margin-bottom:6px;padding:8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.85rem;box-sizing:border-box">
                        <div style="margin-bottom:8px">${docEditorHTML('doc-edit-content-' + d.id, renderMarkdown(d.content), '내용을 입력하세요')}</div>
                        <div style="display:flex;gap:6px;justify-content:flex-end">
                            <button class="gaa-btn gaa-btn-sm gaa-btn-primary" type="button" onclick="updateDoc('${d.id}')">저장</button>
                            <button class="gaa-btn gaa-btn-sm gaa-btn-secondary" type="button" onclick="toggleDocEdit('${d.id}')">취소</button>
                        </div>
                    </div>` : '';
                return `
                <div class="docs-card collapsed" id="docs-card-${d.id}">
                    <div class="doc-view-${d.id}">
                        <div class="docs-card-title" onclick="toggleDocsCard('${d.id}')"><span class="docs-toggle-icon">▼</span><span style="flex:1">${escapeHtml(d.title)}</span>${d.summary ? `<span style="font-size:0.72rem;font-weight:400;color:var(--wds-gray-400);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:150px;flex-shrink:1">${escapeHtml(d.summary)}</span>` : ''}</div>
                        <div class="docs-card-body">
                            <div class="docs-card-content">${renderMarkdown(d.content)}</div>
                            ${adminBar}
                        </div>
                    </div>
                    ${editBlock}
                </div>`;
            }).join('');

            container.innerHTML = `
                <div class="docs-categories">${catTabs}</div>
                <div class="docs-list">${cards}</div>
                ${addBtn}
            `;
        }

        async function quickAddDoc() {
            // 2026-11-09 QA: prompt 3번(모바일에서 불편·서식 없음) 대신 관리자 › 문서관리의 편집기로 보낸다
            if (!isAdminUser()) return;
            state.adminTab = 'docs';
            setGatheOTab('admin');
            renderGatheOAdmin();
            gtFocus('#newDocTitle', { focus: '#newDocTitle', flash: true });
        }

        function renderAdminDocsSection(container) {
            const docs = state.docs || [];
            const grouped = {};
            const catOrder = [];
            docs.forEach(d => {
                const c = d.category || '(미분류)';
                if (!(c in grouped)) { grouped[c] = []; catOrder.push(c); }
                grouped[c].push(d);
            });

            const datalistOptions = catOrder.map(c => `<option value="${escapeHtml(c)}">`).join('');

            const groupedHtml = catOrder.map(cat => `
                <div style="margin-bottom:16px">
                    <div style="font-weight:700;margin-bottom:8px;color:var(--wds-gray-700);font-size:0.92rem">📂 ${escapeHtml(cat)}</div>
                    ${grouped[cat].map(d => {
                        const safeC = (d.category||'').replace(/"/g,'&quot;');
                        const safeT = (d.title||'').replace(/"/g,'&quot;');
                        // 본문에 HTML 서식이 들어가므로 미리보기는 태그를 제거한 순수 텍스트로
                        const preview = docPlainText(d.content).slice(0, 120);
                        return `<div class="my-res-item" style="margin-bottom:6px" id="doc-row-${d.id}">
                            <div class="doc-view-${d.id}">
                                <div style="margin-bottom:4px"><strong>${escapeHtml(d.title)}</strong></div>
                                <div style="font-size:0.78rem;color:var(--wds-gray-500);margin-bottom:6px">${escapeHtml(preview)}${docPlainText(d.content).length > 120 ? '...' : ''}</div>
                                <div style="display:flex;gap:6px">
                                    <button class="gaa-btn gaa-btn-xs gaa-btn-primary" type="button" onclick="toggleDocEdit('${d.id}')">수정</button>
                                    <button class="gaa-btn gaa-btn-xs gaa-btn-danger" type="button" onclick="deleteDoc('${d.id}')">삭제</button>
                                </div>
                            </div>
                            <div class="doc-edit-${d.id}" style="display:none">
                                <input id="doc-edit-cat-${d.id}" type="text" value="${safeC}" placeholder="카테고리" list="docCategoriesList" style="width:100%;margin-bottom:4px;padding:6px 8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.85rem;box-sizing:border-box">
                                <input id="doc-edit-title-${d.id}" type="text" value="${safeT}" placeholder="제목" style="width:100%;margin-bottom:4px;padding:6px 8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.9rem;box-sizing:border-box">
                                <input id="doc-edit-summary-${d.id}" type="text" value="${(d.summary||'').replace(/"/g,'&quot;')}" placeholder="간단 요약 (제목 옆 작은 글씨)" style="width:100%;margin-bottom:4px;padding:6px 8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.85rem;box-sizing:border-box">
                                <div style="margin-bottom:6px">${docEditorHTML('doc-edit-content-' + d.id, renderMarkdown(d.content), '내용을 입력하세요')}</div>
                                <div style="display:flex;gap:6px">
                                    <button class="gaa-btn gaa-btn-xs gaa-btn-primary" type="button" onclick="updateDoc('${d.id}')">저장</button>
                                    <button class="gaa-btn gaa-btn-xs gaa-btn-secondary" type="button" onclick="toggleDocEdit('${d.id}')">취소</button>
                                </div>
                            </div>
                        </div>`;
                    }).join('')}
                </div>
            `).join('');

            container.innerHTML = `
                <div class="admin-section">
                    <div style="font-size:1rem;font-weight:700;margin-bottom:12px">📖 운영안내 문서 관리</div>
                    <datalist id="docCategoriesList">${datalistOptions}</datalist>

                    <div style="margin-bottom:16px;padding:12px;background:var(--wds-gray-100);border-radius:var(--wds-radius-s)">
                        <div style="font-weight:600;margin-bottom:8px;font-size:0.9rem">새 문서 추가</div>
                        <input id="newDocCategory" type="text" placeholder="카테고리 (예: 운영규칙, FAQ, 멤버가이드)" list="docCategoriesList" style="width:100%;margin-bottom:6px;padding:6px 8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.9rem;box-sizing:border-box">
                        <input id="newDocTitle" type="text" placeholder="제목" style="width:100%;margin-bottom:6px;padding:6px 8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.9rem;box-sizing:border-box">
                        <input id="newDocSummary" type="text" placeholder="간단 요약 (제목 옆에 작은 글씨로 표시, 선택)" style="width:100%;margin-bottom:6px;padding:6px 8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.9rem;box-sizing:border-box">
                        <div style="margin-bottom:8px">${docEditorHTML('newDocContent', '', '내용을 입력하세요. 위 버튼으로 굵게·제목·목록·링크 등을 지정할 수 있습니다.')}</div>
                        <button class="gaa-btn gaa-btn-sm gaa-btn-primary" type="button" onclick="addDoc()">추가</button>
                    </div>

                    ${groupedHtml || '<p style="color:var(--wds-gray-500);font-size:0.9rem">등록된 문서가 없습니다.</p>'}

                </div>`;
        }

        async function addDoc() {
            const category = document.getElementById('newDocCategory').value.trim();
            const title = document.getElementById('newDocTitle').value.trim();
            const summary = (document.getElementById('newDocSummary')?.value || '').trim();
            const content = rteValue('newDocContent');
            if (!category || !title || !content) { showToast('카테고리/제목/내용을 모두 입력해주세요.'); return; }
            const { error } = await supabaseClient.from('documents').insert([{ category, title, summary, content }]);
            if (error) { showToast('추가 실패: ' + error.message, 5000); return; }
            document.getElementById('newDocCategory').value = '';
            document.getElementById('newDocTitle').value = '';
            const sumEl = document.getElementById('newDocSummary');
            if (sumEl) sumEl.value = '';
            document.getElementById('newDocContent').innerHTML = ''; // contenteditable이라 value가 아니다
            showToast('문서가 추가되었습니다.');
            await refreshDocsViews();
        }

        // 문서 추가/수정/삭제 후 열려 있는 문서 화면들을 최신 데이터로 재렌더.
        // (기존엔 state.currentView === 'admin' 이라는 옛 레이아웃 조건이라 관리자
        // 문서관리 목록이 갱신되지 않았다 — currentView는 예약 달력 뷰 상태다.)
        async function refreshDocsViews() {
            await fetchDocs();
            if (state.gatheoTab === 'admin' && state.adminTab === 'docs') renderGatheOAdmin();
            if (state.memberPanelTab === 'docs') {
                const view = document.getElementById('memberPanelView');
                if (view) renderDocsPage(view);
            }
        }

        function toggleDocsCard(id) {
            const card = document.getElementById(`docs-card-${id}`);
            if (card) card.classList.toggle('collapsed');
        }

        function toggleDocEdit(id) {
            const v = document.querySelector(`.doc-view-${id}`);
            const e = document.querySelector(`.doc-edit-${id}`);
            if (!v || !e) return;
            const editing = e.style.display !== 'none';
            v.style.display = editing ? '' : 'none';
            e.style.display = editing ? 'none' : '';
        }

        async function updateDoc(id) {
            const c = document.getElementById(`doc-edit-cat-${id}`).value.trim();
            const t = document.getElementById(`doc-edit-title-${id}`).value.trim();
            const co = rteValue(`doc-edit-content-${id}`);
            const sumEl = document.getElementById(`doc-edit-summary-${id}`);
            const s = sumEl ? sumEl.value.trim() : '';
            if (!c || !t || !co) { showToast('카테고리/제목/내용 모두 입력해주세요.'); return; }
            const { error } = await supabaseClient.from('documents').update({ category: c, title: t, content: co, summary: s, updated_at: new Date().toISOString() }).eq('id', id);
            if (error) { showToast('수정 실패: ' + error.message, 5000); return; }
            showToast('문서가 수정되었습니다.');
            await refreshDocsViews();
        }

        async function deleteDoc(id) {
            if (!confirm('이 문서를 삭제하시겠습니까?')) return;
            const { error } = await supabaseClient.from('documents').delete().eq('id', id);
            if (error) { showToast('삭제 실패: ' + error.message, 5000); return; }
            showToast('문서가 삭제되었습니다.');
            await refreshDocsViews();
        }
        // ────────────────────────────────────────────────────────────────────

        let _pollsChannel = null;
        function subscribeToPolls() {
            if (!supabaseClient) return;
            if (_pollsChannel) { try { supabaseClient.removeChannel(_pollsChannel); } catch (e) {} _pollsChannel = null; }
            _pollsChannel = supabaseClient.channel('polls-channel')
                .on('postgres_changes', { event: '*', schema: 'public', table: 'polls' }, async () => {
                    await fetchPolls();
                    updatePollBadges();
                    if (state.adminTab === 'polls' && state.currentView === 'admin') renderAdminPollsSection(document.getElementById('adminPollContent'));
                    if (state.memberPanelTab === 'votes') renderMemberPanel();
                })
                .on('postgres_changes', { event: '*', schema: 'public', table: 'poll_votes' }, async () => {
                    await fetchPollVotes();
                    if (state.adminTab === 'polls' && state.currentView === 'admin') renderAdminPollsSection(document.getElementById('adminPollContent'));
                    if (state.memberPanelTab === 'votes') renderMemberPanel();
                })
                .subscribe();
        }

        const _memberActionInflight = new Set();

        // participant_etc는 "메모 (N명)" 한 문자열에 메모와 비등록 인원수가 함께 담긴다.
        // 자유 텍스트로 편집하면 "(5 명)"처럼 오타 하나에 인원이 통째로 유실되므로,
        // 편집 시엔 메모/인원을 분리해 다루고 저장할 때 다시 합친다. (예약 폼·멤버 수정 모달과 동일 규칙)
        function splitEtc(raw) {
            const s = String(raw || '');
            const m = s.match(/^(.*?)\s*\((\d+)명\)$/);
            return { text: m ? m[1].trim() : s, count: m ? parseInt(m[2], 10) : 0 };
        }
        function joinEtc(text, count) {
            const t = (text || '').trim();
            const n = Math.max(0, parseInt(count, 10) || 0);
            return n > 0 ? (t ? `${t} (${n}명)` : `(${n}명)`) : t;
        }

        function editResInfo(id) {
            if (String(id).startsWith('perf-')) { showToast('공간 대관 건은 관리자 탭의 🎭 공간대관에서 관리해주세요.'); return; }
            const row = document.getElementById(`admin-res-row-${id}`);
            if (!row) return;
            const { resDate, startTime, endTime, userName, etc } = row.dataset;
            const { text: etcText, count: etcCount } = splitEtc(etc);
            const r = (state.reservations || []).find(x => x.id === id);
            const memberCount = Array.isArray(r && r.participant_ids) ? r.participant_ids.length : 0;
            const memberNames = r ? participantNames(r) : '';
            const timeOpts = TIMES.map(t => `<option value="${t}" ${t===startTime?'selected':''}>${t}</option>`).join('');
            const endOpts  = TIMES.map((t, i) => `<option value="${t}" ${t===endTime?'selected':''}>${TIMES[i+1]||'23:00'}</option>`).join('');
            row.innerHTML = `
                <div style="display:flex;flex-direction:column;gap:8px;padding:6px 0;width:100%">
                    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
                        <input id="er-date-${id}" type="date" value="${escapeHtml(resDate)}" style="height:32px;padding:0 8px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit">
                        <select id="er-start-${id}" style="height:32px;padding:0 6px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit">${timeOpts}</select>
                        <span style="font-size:0.8rem">~</span>
                        <select id="er-end-${id}" style="height:32px;padding:0 6px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit">${endOpts}</select>
                        <input id="er-name-${id}" value="${escapeHtml(userName)}" placeholder="예약자명" style="height:32px;padding:0 8px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit;flex:1;min-width:80px">
                    </div>
                    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;background:var(--wds-gray-100);border:1px solid var(--wds-gray-300);border-radius:6px;padding:7px 9px">
                        <span style="font-size:0.76rem;font-weight:700;color:var(--wds-primary);white-space:nowrap">👥 참여 멤버 ${memberCount}명</span>
                        <span id="er-mnames-${id}" style="font-size:0.74rem;color:var(--wds-gray-700);flex:1;min-width:80px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(memberNames) || '(없음)'}</span>
                        <button class="gaa-btn gaa-btn-xs gaa-btn-secondary" style="white-space:nowrap" type="button" onclick="openEditParticipantsModal('${id}')">멤버 수정</button>
                    </div>
                    <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
                        <input id="er-etc-${id}" value="${escapeHtml(etcText)}" placeholder="기타 메모 (예: 아워플레이스 예지님)" style="height:32px;padding:0 8px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit;flex:1;min-width:120px">
                        <span style="font-size:0.76rem;color:var(--wds-gray-700);white-space:nowrap">비등록 인원</span>
                        <input id="er-etccnt-${id}" type="number" min="0" max="30" value="${etcCount}" style="width:62px;height:32px;padding:0 8px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit">
                        <span style="font-size:0.76rem;color:var(--wds-gray-700)">명</span>
                    </div>
                    <div style="display:flex;gap:6px">
                        <button class="gaa-btn gaa-btn-sm gaa-btn-primary" type="button" onclick="saveResEdit('${id}')">저장</button>
                        <button class="gaa-btn gaa-btn-xs gaa-btn-secondary" type="button" onclick="refreshAdminApprovalView()">취소</button>
                    </div>
                </div>`;
        }

        // 예약승인 탭을 최신 데이터로 다시 그린다 (저장/취소 후 라이브 반영용).
        // 관리자 탭이 아닌 화면에서 호출돼도 안전하도록 컨테이너 존재를 확인한다.
        async function refreshAdminApprovalView() {
            await fetchReservations();
            render();
            if (document.getElementById('gatheOTabAdmin') && state.gatheoTab === 'admin') renderGatheOAdmin();
        }

        async function saveResEdit(id) {
            const resDate   = document.getElementById(`er-date-${id}`)?.value.trim();
            const startTime = document.getElementById(`er-start-${id}`)?.value;
            const endTime   = document.getElementById(`er-end-${id}`)?.value;
            const userName  = document.getElementById(`er-name-${id}`)?.value.trim();
            const etcText   = document.getElementById(`er-etc-${id}`)?.value.trim();
            const etcCount  = document.getElementById(`er-etccnt-${id}`)?.value;
            if (!resDate || !startTime || !endTime || !userName) { showToast('날짜·시간·예약자명은 필수입니다.'); return; }
            // 종료 슬롯은 포함형(1시간 예약은 start_time === end_time). 시작이 종료보다 늦을 때만 거부.
            if (TIMES.indexOf(startTime) > TIMES.indexOf(endTime)) { showToast('종료 시간은 시작 시간보다 이후여야 합니다.'); return; }
            const { error } = await supabaseClient.from('reservations')
                .update({ res_date: resDate, start_time: startTime, end_time: endTime, user_name: userName, participant_etc: joinEtc(etcText, etcCount) || null })
                .eq('id', id);
            if (error) { showToast('저장 실패: ' + error.message, 5000); return; }
            showToast('예약이 수정되었습니다.');
            await refreshAdminApprovalView();
        }

        function editMemberInfo(id) {
            const row = document.getElementById(`admin-member-row-${id}`);
            if (!row) return;
            const { name, email, phone, instruments } = row.dataset;
            row.innerHTML = `
                <div style="display:flex;flex-direction:column;gap:8px;padding:6px 0;width:100%">
                    <div style="display:flex;gap:6px;flex-wrap:wrap">
                        <input id="em-name-${id}" value="${escapeHtml(name)}" placeholder="이름" style="height:32px;padding:0 8px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit;flex:1;min-width:80px">
                        <input id="em-phone-${id}" value="${escapeHtml(phone)}" placeholder="전화번호" style="height:32px;padding:0 8px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit;flex:1;min-width:110px">
                        <input id="em-email-${id}" value="${escapeHtml(email)}" placeholder="이메일" style="height:32px;padding:0 8px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit;flex:2;min-width:140px">
                    </div>
                    <input id="em-inst-${id}" value="${escapeHtml(instruments)}" placeholder="세션 (쉼표로 구분, 예: 기타, 보컬)" style="height:32px;padding:0 8px;border:1px solid var(--wds-gray-300);border-radius:4px;font-size:0.82rem;font-family:inherit;width:100%;box-sizing:border-box">
                    <label style="display:flex;align-items:center;gap:6px;font-size:0.82rem;color:var(--wds-gray-700);min-height:32px;cursor:pointer">
                        <input type="checkbox" id="em-hidden-${id}" ${isHiddenMember((state.allMembers || []).find(x => x.id === id)) ? 'checked' : ''} style="width:18px;height:18px;margin:0">
                        멤버 목록에서 숨김 <span style="color:var(--wds-gray-500)">(중복·옛 계정)</span>
                    </label>
                    <div style="display:flex;gap:6px">
                        <button class="gaa-btn gaa-btn-sm gaa-btn-primary" type="button" onclick="saveMemberEdit('${id}')">저장</button>
                        <button class="gaa-btn gaa-btn-xs gaa-btn-secondary" type="button" onclick="cancelMemberEdit()">취소</button>
                    </div>
                </div>`;
        }

        function cancelMemberEdit() {
            const memberList = document.getElementById('memberList');
            if (memberList) renderAdminMemberListEl(memberList);
            else render();
        }

        async function saveMemberEdit(id) {
            const name = document.getElementById(`em-name-${id}`)?.value.trim();
            const phone = document.getElementById(`em-phone-${id}`)?.value.trim();
            const email = document.getElementById(`em-email-${id}`)?.value.trim();
            const instruments = document.getElementById(`em-inst-${id}`)?.value.trim();
            if (!name) { showToast('이름을 입력해주세요.'); return; }
            const hidden = !!document.getElementById(`em-hidden-${id}`)?.checked;
            const cur = (state.allMembers || []).find(x => x.id === id);
            const payload = { name, phone, email, instruments };
            if (!cur || isHiddenMember(cur) !== hidden) payload.hidden = hidden; // 바뀔 때만 보낸다(컬럼 없는 DB 에서도 일반 수정은 그대로)
            let { error } = await supabaseClient.from('profiles').update(payload).eq('id', id);
            if (error && 'hidden' in payload && /hidden/.test(error.message || '')) { // 마이그레이션(20261110_profile_hidden) 전
                delete payload.hidden;
                ({ error } = await supabaseClient.from('profiles').update(payload).eq('id', id));
                if (!error) showToast('숨김 설정은 저장되지 않았습니다. supabase/migrations/20261110_profile_hidden.sql 실행 후 다시 시도해주세요.', 6000);
            }
            if (error) { showToast('저장 실패: ' + error.message, 5000); return; }
            if (cur && 'hidden' in payload) { cur.hidden = hidden; const cm = (state.cachedMembers || []).find(x => x.id === id); if (cm) cm.hidden = hidden; }
            const m = (state.allMembers || []).find(x => x.id === id);
            if (m) { m.name = name; m.phone = phone || ''; m.email = email || ''; m.instruments = instruments || ''; }
            const memberList = document.getElementById('memberList');
            if (memberList) renderAdminMemberListEl(memberList);
            else render();
        }

        // 가입 승인 — 활동 조사(반기)가 있으면 구분·세션을 같이 정한다(2026-12-30): 승인 → 시트에서 고르면 승인과 배치를 한 번에.
        //   place: undefined = 아직 안 물어봄(시트를 띄움) / null = 구분 없이 승인 / {category, session, sub} = 승인 + 배치
        async function approveMember(id, place) {
            if (_memberActionInflight.has(id)) return;
            if (place === undefined && state.activity && state.activity.term && canApproveRes()) return gtApproveSheet(id);
            _memberActionInflight.add(id);
            try {
                const { error } = await supabaseClient.from('profiles').update({ status: 'approved' }).eq('id', id);
                if (error) { showToast('승인 실패: ' + error.message, 5000); return; }
                if (place) {
                    const out = await _actPlace([{ profile_id: id, ...place }]);
                    if (out && out.ok) { showToast('승인하고 활동 구분을 정했습니다.'); gtActLoad(); }
                    else showToast('승인은 됐지만 활동 구분은 저장하지 못했습니다. 관리자 › 활동 조사에서 배치해주세요.', 5000);
                }
                state.paging.adminMemberPending = 0;
                const fresh = await fetchMembers(); state.allMembers = fresh;
                const el = document.getElementById('memberList');
                if (el) renderAdminMemberListEl(el); else render();
            } finally {
                _memberActionInflight.delete(id);
            }
        }

        async function rejectMember(id) {
            if (_memberActionInflight.has(id)) return;
            if (!confirm('이 회원의 가입을 거절하시겠습니까?')) return;
            _memberActionInflight.add(id);
            try {
                const { error } = await supabaseClient.from('profiles').update({ status: 'rejected' }).eq('id', id);
                if (error) { showToast('거절 실패: ' + error.message, 5000); return; }
                state.paging.adminMemberApproved = 0;
                const fresh = await fetchMembers(); state.allMembers = fresh;
                const el = document.getElementById('memberList');
                if (el) renderAdminMemberListEl(el); else render();
            } finally {
                _memberActionInflight.delete(id);
            }
        }

        async function updateMemberRole(id, role) {
            const { error } = await supabaseClient.from('profiles').update({ role }).eq('id', id);
            if (error) { showToast('권한 변경 실패: ' + error.message, 5000); return; }
            const m = (state.allMembers || []).find(x => x.id === id); if (m) m.role = role;
        }

        // 멤버에게 보내는 푸시(2026-11-30): 내 예약 승인·거절('res') · 새 공지('notice') · 새 합주 일정('schedule'). 실패해도 본 작업엔 영향 없음.
        //   전체 발송은 서버가 한 번에 일부만 보내므로 more 가 끝날 때까지 이어 부른다(최대 20번).
        async function _memberPush(kind, payload = {}) {
            try {
                let offset = 0;
                for (let i = 0; i < 20; i++) {
                    const out = await _gwAction('member_push', { kind, ...payload, offset });
                    if (!out || out.down || !out.ok || !out.more) break;
                    offset = out.next;
                }
            } catch (e) { console.warn('멤버 푸시 실패:', e); }
        }

        // --- 예약 승인/거절 ---
        async function approveReservation(id) {
            const { error } = await supabaseClient.from('reservations').update({ status: 'approved' }).eq('id', id);
            if (error) showToast('승인 실패: ' + error.message);
            else { _memberPush('res', { reservation_id: id }); await fetchReservations(); renderGatheOAdmin(); }
        }

        async function rejectReservation(id) {
            if (!confirm('이 예약을 거절하시겠습니까?')) return;
            const { error } = await supabaseClient.from('reservations').update({ status: 'rejected' }).eq('id', id);
            if (error) showToast('거절 실패: ' + error.message);
            else { _memberPush('res', { reservation_id: id }); await fetchReservations(); renderGatheOAdmin(); }
        }

        // --- 공지사항 ---
        let notices = [];

        async function fetchNotices() {
            if (!supabaseClient) return;
            const { data, error } = await supabaseClient.from('notices').select('*').order('created_at', { ascending: false });
            if (!error) { notices = data; renderNotices(); gtHomeRefresh(); }
        }

        function renderScheduleBanner() {
            const banner = document.getElementById('schedule_banner');
            if (!banner) return;
            const today = new Date().toLocaleDateString('en-CA');
            const now = new Date();
            const upcoming = (state.schedules || [])
                .filter(s => s.date >= today && s.show_banner
                    && !(s.signup_close && now > new Date(s.signup_close))) // 신청 마감 지나면 배너 제외
                .sort((a, b) => a.date.localeCompare(b.date) || (a.start_time||'').localeCompare(b.start_time||''));
            // Group by date
            const dateMap = {};
            upcoming.forEach(s => {
                if (!dateMap[s.date]) dateMap[s.date] = [];
                dateMap[s.date].push(s);
            });
            const dates = Object.keys(dateMap).sort().slice(0, 2);
            if (dates.length === 0) {
                banner.classList.add('hidden');
                banner.innerHTML = '';
                gtHomeRefresh();
                return;
            }
            const isToday = (d) => d === today;
            const fmtDate = (d) => {
                const [y,m,day] = d.split('-');
                const days = ['일','월','화','수','목','금','토'];
                const dow = new Date(d).getDay();
                return `${parseInt(m)}/${parseInt(day)}(${days[dow]})`;
            };
            const items = dates.map(date => {
                const entries = dateMap[date];
                const groupNames = [...new Set(entries.map(e => e.group_name).filter(Boolean))];
                const timeRange = entries.length > 0 ? `${entries[0].start_time || ''}${entries[entries.length-1].end_time ? ' ~ ' + entries[entries.length-1].end_time : ''}` : '';
                const groupsLabel = groupNames.length > 0
                    ? escapeHtml(groupNames[0])
                    : [...new Set(entries.map(e => e.team_name).filter(Boolean))].slice(0,1).map(g => escapeHtml(g)).join('');
                return `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;background:linear-gradient(135deg,#667eea 0%,#764ba2 100%);border-radius:var(--wds-radius-m);color:#fff;margin-bottom:8px;cursor:pointer" onclick="openScheduleForDate('${date}')">
                    <div style="min-width:0;flex:1">
                        <span style="font-size:0.7rem;font-weight:700;background:rgba(255,255,255,0.25);padding:2px 8px;border-radius:10px;margin-right:8px">${isToday(date)?'오늘':fmtDate(date)}</span>
                        ${groupsLabel ? `<span style="font-size:0.82rem;font-weight:600">${groupsLabel}</span>` : ''}
                        ${timeRange ? `<span style="font-size:0.78rem;opacity:0.85;margin-left:6px">${timeRange}</span>` : ''}
                    </div>
                    <span style="font-size:0.78rem;font-weight:600;background:rgba(255,255,255,0.2);padding:4px 10px;border-radius:8px;flex-shrink:0">보기 →</span>
                </div>`;
            }).join('');
            banner.innerHTML = items;
            gtHomeRefresh(); // 배너 자체는 숨김(홈 카드가 대신) — 데이터 갱신만 홈에 반영
            // 신청 마감 시각이 지나면 새로고침 없이도 자동으로 배너가 내려가도록 주기적 재렌더
            if (!window._scheduleBannerTimer) {
                window._scheduleBannerTimer = setInterval(() => {
                    const b = document.getElementById('schedule_banner');
                    if (!b) return;
                    renderScheduleBanner();
                }, 60000);
            }
        }

        function openScheduleForDate(date) {
            const today = new Date().toLocaleDateString('en-CA');
            state.scheduleFilter = date < today ? 'past' : 'upcoming';
            state.scheduleEditorDate = date;
            (state.schedOpen || (state.schedOpen = {}))[date] = true; // 접혀 있던 날짜도 펼쳐서 보여 준다
            setGatheOTab('member');
            setMemberTab('schedule');
            gtFocus('#schedDay-' + date); // 해당 날짜 카드로(2026-10-19) — 일정표가 그려지길 기다렸다가 스크롤·강조
        }

        // 공지는 홈 탭 카드(renderGatheoHome)가 보여준다(2026-10-15). 옛 #notice_container 에 관리자 편집 마크업까지 그리면
        // 관리자 탭 목록과 같은 id(notice-edit-title-…)·클래스(.notice-view-…)가 숨은 채 겹쳐 [수정]이 숨은 쪽을 토글하고 [저장]이
        // 숨은 입력값을 읽는 버그가 있었다 — 여기선 아무것도 그리지 않고 홈만 갱신한다.
        function renderNotices() {
            const container = document.getElementById('notice_container');
            if (container) { container.innerHTML = ''; container.classList.add('hidden'); }
            gtHomeRefresh();
        }

        function renderAdminNotices() {
            const list = document.getElementById('adminNoticeList');
            if (!list) return;
            if (!notices || notices.length === 0) { list.innerHTML = '<p style="color:var(--wds-gray-500);font-size:0.9rem">등록된 공지가 없습니다.</p>'; return; }
            list.innerHTML = notices.map(n => {
                const date = new Date(n.created_at).toLocaleDateString('ko-KR');
                const safeTitle = n.title.replace(/</g,'&lt;').replace(/"/g,'&quot;');
                const safeContent = (n.content||'').replace(/</g,'&lt;').replace(/"/g,'&quot;');
                return `<div class="my-res-item" style="margin-bottom:8px" id="notice-row-${n.id}">
                    <div class="notice-view-${n.id}">
                        <div style="margin-bottom:4px"><strong>${n.title.replace(/</g,'&lt;')}</strong> <span style="font-size:0.8rem;color:var(--wds-gray-500)">${date}</span></div>
                        <div style="font-size:0.85rem;color:var(--wds-gray-600);margin-bottom:6px;white-space:pre-wrap">${(n.content||'').replace(/</g,'&lt;')}</div>
                        <div style="display:flex;gap:6px">
                            <button class="gaa-btn gaa-btn-xs gaa-btn-primary" type="button" onclick="toggleNoticeEdit('${n.id}')">수정</button>
                            <button class="gaa-btn gaa-btn-xs gaa-btn-danger" type="button" onclick="deleteNotice('${n.id}')">삭제</button>
                        </div>
                    </div>
                    <div class="notice-edit-${n.id}" style="display:none">
                        <input id="notice-edit-title-${n.id}" type="text" value="${safeTitle}" style="width:100%;margin-bottom:6px;padding:6px 8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.9rem;box-sizing:border-box">
                        <textarea id="notice-edit-content-${n.id}" style="width:100%;height:80px;margin-bottom:6px;padding:6px 8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.85rem;resize:vertical;box-sizing:border-box">${safeContent}</textarea>
                        <div style="display:flex;gap:6px">
                            <button class="gaa-btn gaa-btn-xs gaa-btn-primary" type="button" onclick="updateNotice('${n.id}')">저장</button>
                            <button class="gaa-btn gaa-btn-xs gaa-btn-secondary" type="button" onclick="toggleNoticeEdit('${n.id}')">취소</button>
                        </div>
                    </div>
                </div>`;
            }).join('');
        }

        function toggleNoticeEdit(id) {
            const viewEl = document.querySelector(`.notice-view-${id}`);
            const editEl = document.querySelector(`.notice-edit-${id}`);
            if (!viewEl || !editEl) return;
            const isEditing = editEl.style.display !== 'none';
            viewEl.style.display = isEditing ? '' : 'none';
            editEl.style.display = isEditing ? 'none' : '';
        }

        async function updateNotice(id) {
            const titleEl = document.getElementById(`notice-edit-title-${id}`);
            const contentEl = document.getElementById(`notice-edit-content-${id}`);
            const title = titleEl ? titleEl.value.trim() : '';
            const content = contentEl ? contentEl.value.trim() : '';
            if (!title || !content) { showToast('제목과 내용을 입력해주세요.'); return; }
            const { error } = await supabaseClient.from('notices').update({ title, content }).eq('id', id);
            if (error) { showToast('수정 실패: ' + error.message, 5000); return; }
            const idx = notices.findIndex(n => String(n.id) === String(id));
            if (idx !== -1) notices[idx] = { ...notices[idx], title, content };
            renderAdminNotices();
            renderNotices();
        }

        async function postNotice() {
            const title = document.getElementById('noticeTitle').value.trim();
            const content = document.getElementById('noticeContent').value.trim();
            if (!title || !content) { showToast('제목과 내용을 입력해주세요.'); return; }
            const { error } = await supabaseClient.from('notices').insert([{ title, content }]);
            if (error) { showToast('공지 등록 실패: ' + error.message, 5000); return; }
            _memberPush('notice', { title });
            document.getElementById('noticeTitle').value = '';
            document.getElementById('noticeContent').value = '';
            await fetchNotices();
            renderAdminNotices();
        }

        async function deleteNotice(id) {
            if (!confirm('공지사항을 삭제하시겠습니까?')) return;
            const { error } = await supabaseClient.from('notices').delete().eq('id', id);
            if (error) { showToast('삭제 실패: ' + error.message); return; }
            await fetchNotices();
            renderAdminNotices();
        }

        // --- Comments ---
        async function fetchComments() {
            if (!supabaseClient) return;
            const { data, error } = await supabaseClient
                .from('comments')
                .select('*')
                .order('created_at', { ascending: false });
            if (!error) { state.comments = data || []; renderComments(data); gtHomeRefresh(); }
        }

        function toggleBoardWriteForm() {
            const form = document.getElementById('boardWriteForm');
            if (form) { const show = form.style.display === 'none'; form.style.display = show ? 'block' : 'none'; }
        }

        function renderComments(comments) {
            const list = document.getElementById('commentList');
            if (!comments || comments.length === 0) {
                list.innerHTML = '<div style="text-align:center;padding:32px;color:var(--wds-gray-400);font-size:0.9rem">아직 게시글이 없습니다. 첫 글을 작성해보세요!</div>';
                return;
            }
            const likedKey = state.user ? 'liked_' + state.user.kakaoId : '';
            const liked = likedKey ? (() => { try { return JSON.parse(localStorage.getItem(likedKey) || '[]'); } catch(e) { return []; } })() : [];

            // 고정 글(관리자가 📌, comments.pinned) 먼저 — 고정한 순(pinned_at) 뒤 최신순
            const parents = comments.filter(c => !c.parent_id).sort((a,b) => {
                const pa = a.pinned ? 1 : 0, pb = b.pinned ? 1 : 0;
                if (pa !== pb) return pb - pa;
                if (pa && pb) return new Date(b.pinned_at || b.created_at) - new Date(a.pinned_at || a.created_at);
                return new Date(b.created_at) - new Date(a.created_at);
            });
            const replyMap = {};
            comments.filter(c => c.parent_id).forEach(c => {
                (replyMap[c.parent_id] = replyMap[c.parent_id] || []).push(c);
            });
            Object.keys(replyMap).forEach(p => replyMap[p].sort((a,b) => new Date(a.created_at) - new Date(b.created_at)));

            // isExpandParent: 접힌 행을 펼친 본문 — 제목·작성자·날짜는 바로 위 행에 이미
            // 보이므로 반복하지 않고, 전체 작성일시만 액션 줄 오른쪽에 작게 표시한다.
            const renderItem = (c, isReply, parentComment, isExpandParent) => {
                const date = new Date(c.created_at).toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
                const isMine = state.user && state.user.kakaoId === c.kakao_id;
                const isLiked = liked.includes(String(c.id));
                const likesCount = c.likes || 0;
                let canDelete = false;
                if (state.user) {
                    if (isMine) canDelete = true;
                    else if (!isReply && isSuper()) canDelete = true;
                    else if (isReply && parentComment && state.user.kakaoId === parentComment.kakao_id) canDelete = true;
                    else if (isReply && isSuper()) canDelete = true;
                }
                // 답글은 제목 없음. 게시글은 제목/본문 분리
                const { title, body } = isReply ? { title: '', body: String(c.content || '').replace(/\x1F/g, '') } : parseBoardPost(c.content);
                const titleHtml = (!isReply && !isExpandParent && title) ? `<div class="board-post-title">${escapeHtml(title)}</div>` : '';
                const authorHtml = isExpandParent ? '' : `<div class="comment-author">${_gtAvatarOf(_gtMemberByKakao(c.kakao_id), c.user_name)}<div><div class="comment-author-name">${escapeHtml(c.user_name)}</div><div class="comment-author-date">${date}</div></div></div>`;
                const footDateHtml = isExpandParent ? `<span class="comment-date-foot">${date}</span>` : '';
                const canEdit = isMine && !isReply;
                return `
                    <div class="comment-item${isReply ? ' comment-reply' : ''}" id="comment-wrap-${c.id}">
                        <div style="flex:1;min-width:0">
                            ${authorHtml}
                            <div id="comment-view-${c.id}">
                                ${titleHtml}
                                <div class="comment-content">${escapeHtml(body)}</div>
                            </div>
                            <div id="comment-edit-${c.id}" class="hidden" style="margin-top:6px">
                                <input type="text" id="edit-title-${c.id}" value="${escapeHtml(title)}" placeholder="제목"
                                    style="width:100%;height:38px;padding:0 10px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-size:0.9rem;font-weight:600;font-family:inherit;outline:none;box-sizing:border-box;margin-bottom:6px">
                                <textarea id="edit-body-${c.id}" style="width:100%;min-height:80px;padding:8px;border:1px solid var(--wds-gray-300);border-radius:var(--wds-radius-s);font-family:inherit;font-size:0.9rem;resize:vertical;box-sizing:border-box">${escapeHtml(body)}</textarea>
                                <div style="display:flex;gap:6px;margin-top:6px;justify-content:flex-end">
                                    <button class="gaa-btn gaa-btn-sm gaa-btn-secondary" type="button" onclick="cancelEditComment('${c.id}')">취소</button>
                                    <button class="gaa-btn gaa-btn-sm gaa-btn-primary" type="button" onclick="saveEditComment('${c.id}')">저장</button>
                                </div>
                            </div>
                            <div class="comment-actions">
                                <button class="like-btn ${isLiked ? 'liked' : ''}" onclick="likeComment('${c.id}')">${isLiked ? '♥' : '♡'} 좋아요 ${likesCount}</button>
                                ${!isReply ? `<button class="reply-btn" onclick="toggleReplyForm('${c.id}')">답글 달기</button>` : ''}
                                ${canEdit ? `<button class="reply-btn" onclick="startEditComment('${c.id}')">수정</button>` : ''}
                                ${!isReply ? `<button class="reply-btn" onclick="copyBoardPostLink('${c.id}')">🔗 링크 복사</button>` : ''}
                                ${(!isReply && isAdminUser()) ? `<button class="reply-btn" onclick="togglePinComment('${c.id}', ${c.pinned ? 'false' : 'true'})">${c.pinned ? '📌 고정 해제' : '📌 상단 고정'}</button>` : ''}
                                ${footDateHtml}
                            </div>
                            ${!isReply ? `<div id="reply-form-${c.id}" class="reply-form hidden">
                                <textarea id="replyInput-${c.id}" placeholder="답글을 입력하세요..."></textarea>
                                <button type="button" onclick="postReply('${c.id}')">답글 등록</button>
                            </div>` : ''}
                        </div>
                        ${canDelete ? `<button class="comment-delete-btn" onclick="deleteComment('${c.id}')">삭제</button>` : ''}
                    </div>`;
            };

            const rows = parents.map(p => {
                const replies = replyMap[p.id] || [];
                const { title, body } = parseBoardPost(p.content);
                const bodyOneLine = body.replace(/\s+/g, ' ').trim();
                const displayTitle = title || bodyOneLine.slice(0, 40) || '(제목 없음)';
                const shortDate = new Date(p.created_at).toLocaleDateString('ko-KR', { month:'2-digit', day:'2-digit' });
                return `<div class="board-row-wrap${p.pinned ? ' pinned' : ''}">
                    <div class="board-row" onclick="toggleBoardPost('${p.id}')">
                        <div class="board-row-head">
                            <span class="board-row-chevron" id="board-chevron-${p.id}">▾</span>
                            ${p.pinned ? '<span class="board-row-pin" title="상단 고정">📌</span>' : ''}
                            <span class="board-row-title">${escapeHtml(displayTitle)}</span>
                            ${replies.length>0?`<span class="board-row-replies">답글 ${replies.length}</span>`:''}
                        </div>
                        <div class="board-row-meta">
                            <span class="board-row-author">${escapeHtml(p.user_name)}</span>
                            <span>${shortDate}</span>
                            <span class="board-row-likes">♥ ${p.likes||0}</span>
                        </div>
                    </div>
                    <div id="board-post-${p.id}" class="hidden board-post-expand">
                        ${renderItem(p, false, null, true)}
                        ${replies.length > 0 ? `<div class="reply-toggle" onclick="toggleReplies('${p.id}')"><span id="reply-toggle-text-${p.id}">▾ 답글 ${replies.length}개 보기</span></div><div class="comment-replies hidden" id="replies-${p.id}">${replies.map(r => renderItem(r, true, p)).join('')}</div>` : ''}
                    </div>
                </div>`;
            }).join('');
            list.innerHTML = rows;
        }

        function toggleReplyForm(parentId) {
            const form = document.getElementById('reply-form-' + parentId);
            if (form) form.classList.toggle('hidden');
        }

        function toggleReplies(parentId) {
            const repliesEl = document.getElementById('replies-' + parentId);
            const toggleEl = document.getElementById('reply-toggle-text-' + parentId);
            if (!repliesEl || !toggleEl) return;
            const willHide = !repliesEl.classList.contains('hidden');
            repliesEl.classList.toggle('hidden');
            const count = repliesEl.querySelectorAll('.comment-reply').length;
            toggleEl.textContent = willHide ? `▾ 답글 ${count}개 보기` : `▴ 답글 ${count}개 접기`;
        }

        function toggleBoardPost(id) {
            const el = document.getElementById('board-post-' + id);
            if (el) {
                const opened = el.classList.toggle('hidden') === false;
                const chevron = document.getElementById('board-chevron-' + id);
                if (chevron) chevron.classList.toggle('open', opened);
                const row = el.previousElementSibling;
                if (row && row.classList.contains('board-row')) row.classList.toggle('active', opened);
            }
        }

        async function postReply(parentId) {
            if (!state.user) { showToast('로그인이 필요합니다.'); return; }
            const input = document.getElementById('replyInput-' + parentId);
            const content = input.value.trim();
            if (!content) { showToast('답글 내용을 입력해주세요.'); return; }
            const { error } = await supabaseClient.from('comments').insert([{
                kakao_id: state.user.kakaoId, user_name: state.user.nickname, content, parent_id: parentId
            }]);
            if (error) {
                console.error('답글 등록 실패(parent_id 컬럼 확인):', error); showToast('답글을 등록하지 못했습니다. 잠시 후 다시 시도해주세요. 계속되면 운영진에게 알려주세요.', 5000);
                return;
            }
            input.value = '';
            fetchComments();
        }

        async function postComment() {
            if (!state.user) { showToast('로그인이 필요합니다.'); return; }
            const input = document.getElementById('commentInput');
            const rawContent = input.value.trim();
            const titleVal = (document.getElementById('boardTitleInput') || {}).value?.trim() || '';
            const markErr = (el) => { if (!el) return; el.classList.add('gt-field-err'); el.focus(); };
            if (!titleVal) { showToast('제목을 입력해주세요.'); markErr(document.getElementById('boardTitleInput')); return; }
            if (!rawContent) { showToast('내용을 입력해주세요.'); markErr(input); return; }
            // 본문에 구분자(\x1F)가 섞여 글이 깨지는 것 방지
            const content = `\x1F${titleVal.replace(/\x1F/g, '')}\x1F\n${rawContent.replace(/\x1F/g, '')}`;

            const { error } = await supabaseClient
                .from('comments')
                .insert([{ kakao_id: state.user.kakaoId, user_name: state.user.nickname, content }]);

            if (error) {
                showToast('댓글 등록 실패: ' + error.message);
            } else {
                input.value = '';
                const ti = document.getElementById('boardTitleInput'); if (ti) ti.value = '';
                const wf = document.getElementById('boardWriteForm'); if (wf) wf.style.display = 'none';
                fetchComments();
            }
        }

        async function likeComment(id) {
            if (!state.user) { showToast('로그인이 필요합니다.'); return; }
            const likedKey = 'liked_' + state.user.kakaoId;
            const liked = (() => { try { return JSON.parse(localStorage.getItem(likedKey) || '[]'); } catch(e) { return []; } })();
            const sid = String(id);
            const alreadyLiked = liked.includes(sid);

            const { data: comment, error: selErr } = await supabaseClient.from('comments').select('likes').eq('id', id).single();
            if (selErr) {
                console.error('좋아요 실패(likes 컬럼 확인):', selErr); showToast('좋아요를 반영하지 못했습니다. 잠시 후 다시 시도해주세요.', 4000);
                return;
            }
            const current = comment ? (comment.likes || 0) : 0;
            const newCount = alreadyLiked ? Math.max(0, current - 1) : current + 1;
            const { error: updErr } = await supabaseClient.from('comments').update({ likes: newCount }).eq('id', id);
            if (updErr) {
                showToast('좋아요 업데이트 실패: ' + updErr.message);
                return;
            }

            const newLiked = alreadyLiked ? liked.filter(x => x !== sid) : [...liked, sid];
            localStorage.setItem(likedKey, JSON.stringify(newLiked));
            fetchComments();
        }

        // --- 자동 로그아웃 ---
        let inactivityTimer = null;
        let warnTimer = null;
        const INACTIVITY_MS = 5 * 60 * 1000;

        function showToast(msg, duration = 3500) {
            const t = document.getElementById('auto-toast');
            if (!t) return;
            t.textContent = msg;
            t.style.opacity = '1';
            setTimeout(() => { t.style.opacity = '0'; }, duration);
        }

        // 로그아웃 1분 전 경고 배너 — 남은 초 카운트다운 + [연장] 버튼.
        // 어떤 활동이든(연장 버튼 포함) resetInactivityTimer를 타므로 배너가 떠 있던 중의
        // 활동은 '연장'으로 안내한다.
        let warnCountdownId = null;
        function showLogoutWarning(deadline) {
            hideLogoutWarning();
            const el = document.createElement('div');
            el.id = 'logout-warn-banner';
            el.style.cssText = 'position:fixed;left:50%;bottom:88px;transform:translateX(-50%) translateZ(0);will-change:transform;z-index:10000;background:rgba(28,28,30,0.94);color:#fff;padding:11px 12px 11px 18px;border-radius:14px;display:flex;align-items:center;gap:14px;font-size:0.88rem;box-shadow:0 6px 20px rgba(0,0,0,0.28);white-space:nowrap';
            el.innerHTML = `<span>⚠️ <strong id="logoutWarnSec">60</strong>초 후 자동 로그아웃됩니다</span>
                <button class="gaa-btn gaa-btn-sm gaa-btn-primary" style="flex:none" type="button" onclick="extendSession()">연장</button>`;
            document.body.appendChild(el);
            warnCountdownId = setInterval(() => {
                const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
                const s = document.getElementById('logoutWarnSec');
                if (s) s.textContent = left;
            }, 1000);
        }

        function hideLogoutWarning() {
            clearInterval(warnCountdownId);
            warnCountdownId = null;
            document.getElementById('logout-warn-banner')?.remove();
        }

        function extendSession() {
            resetInactivityTimer(); // 배너 제거 + 연장 안내 + 타이머 리셋
        }

        function resetInactivityTimer() {
            if (!state.user) return;
            clearTimeout(inactivityTimer);
            clearTimeout(warnTimer);
            if (document.getElementById('logout-warn-banner')) {
                hideLogoutWarning();
                showToast('로그인이 연장되었습니다.');
            }
            warnTimer = setTimeout(() => showLogoutWarning(Date.now() + 60000), INACTIVITY_MS - 60000);
            inactivityTimer = setTimeout(async () => {
                hideLogoutWarning();
                showToast('자동 로그아웃되었습니다.');
                await handleLogout();
            }, INACTIVITY_MS);
        }

        function startInactivityWatcher() {
            ['mousemove', 'mousedown', 'keypress', 'scroll', 'touchstart', 'click'].forEach(ev => {
                document.addEventListener(ev, resetInactivityTimer, true);
            });
            resetInactivityTimer();
        }

        function stopInactivityWatcher() {
            clearTimeout(inactivityTimer);
            clearTimeout(warnTimer);
            inactivityTimer = null;
            warnTimer = null;
            hideLogoutWarning();
        }

        async function deleteComment(id) {
            if (!confirm('댓글을 삭제하시겠습니까?')) return;
            const { data, error } = await supabaseClient
                .from('comments')
                .delete()
                .eq('id', id)
                .select();
            if (error) {
                showToast('삭제 실패: ' + error.message);
                return;
            }
            if (!data || data.length === 0) {
                console.error('게시글 삭제 0건 — 권한·정책 확인'); showToast('삭제하지 못했습니다. 본인이 쓴 글인지 확인해주세요. 계속되면 운영진에게 알려주세요.', 5000);
                return;
            }
            fetchComments();
        }

        // 게시글 링크 복사 — 카톡 공지에 붙이는 딥링크(/gatheo/board/<id> = #gatheo/board/<id>, 로그인 뒤 이 글로 복귀).
        // 경로형(2026-11-05): 카톡·인스타 인앱이 #해시를 버려도 열리도록 — functions/_middleware.js 가 셸을 내고 해시 라우트로 바꾼다.
        function copyBoardPostLink(id) {
            const url = location.origin + '/gatheo/board/' + id;
            const done = () => showToast('글 링크를 복사했습니다. 로그인이 필요한 멤버도 이 링크로 바로 글을 볼 수 있어요.');
            if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => gaaCopySheet(url));
            else gaaCopySheet(url);
        }

        // 게시글 상단 고정/해제(관리자, 2026-10-29) — comments.pinned/pinned_at(마이그레이션 20261029_comments_pinned.sql)
        async function togglePinComment(id, pin) {
            if (!isAdminUser()) return;
            const { data, error } = await supabaseClient.from('comments')
                .update({ pinned: !!pin, pinned_at: pin ? new Date().toISOString() : null }).eq('id', id).select('id');
            if (error) {
                console.error('고정 실패:', error);
                const col = /pinned/.test(error.message || '') && /column|schema/i.test(error.message || '');
                showToast(col ? '고정 기능을 쓰려면 DB 마이그레이션(20261029_comments_pinned.sql)이 필요합니다.' : '고정 상태를 바꾸지 못했습니다. 잠시 후 다시 시도해주세요.');
                return;
            }
            if (!data || !data.length) { showToast('고정 권한이 없습니다.'); return; }
            showToast(pin ? '📌 글을 상단에 고정했습니다.' : '고정을 해제했습니다.');
            fetchComments();
        }

        function startEditComment(id) {
            document.getElementById('comment-view-' + id)?.classList.add('hidden');
            document.getElementById('comment-edit-' + id)?.classList.remove('hidden');
        }
        function cancelEditComment(id) {
            document.getElementById('comment-edit-' + id)?.classList.add('hidden');
            document.getElementById('comment-view-' + id)?.classList.remove('hidden');
        }
        async function saveEditComment(id) {
            const titleEl = document.getElementById('edit-title-' + id);
            const bodyEl = document.getElementById('edit-body-' + id);
            const titleVal = (titleEl?.value || '').trim();
            const bodyVal = (bodyEl?.value || '').trim();
            if (!titleVal) { showToast('제목을 입력해주세요.'); return; }
            if (!bodyVal) { showToast('내용을 입력해주세요.'); return; }
            const content = `\x1F${titleVal.replace(/\x1F/g, '')}\x1F\n${bodyVal.replace(/\x1F/g, '')}`;
            const { error } = await supabaseClient.from('comments').update({ content }).eq('id', id);
            if (error) { showToast('수정 실패: ' + error.message); return; }
            fetchComments();
        }

        function applyTheme(theme) {
            const isDark = theme === 'dark';
            document.body.classList.toggle('dark', isDark);
            const label = isDark ? '☀️' : '🌙';
            const b = document.getElementById('themeToggleBtnLanding');
            const d = document.getElementById('themeToggleBtnBand');
            // 포털·커뮤니티·멤버 페이지 버튼(themeToggleBtnPortal/Community/themeToggleBtn)은 SVG 달/해 아이콘을 CSS(body.dark)로 바꾼다 — textContent 를 쓰면 아이콘이 지워진다
            if (b) b.textContent = label;
            if (d) d.textContent = label;
        }

        function toggleTheme() {
            const next = document.body.classList.contains('dark') ? 'light' : 'dark';
            try { localStorage.setItem('gaa_theme', next); } catch (e) {}
            applyTheme(next);
        }

        // ═══════════ 활동 구분 · 반기 조사(2026-12-30) ═══════════
        //   멤버가 적는 「희망」(answer)과 운영진이 정하는 「확정 배치」(category·session·sub)는 따로 — 서버 /gatheo-api act_*.
        //   state.activity = { term, mine, board[], mgr, sup, missing } — 배치표(board)는 확정된 뒤에만 멤버에게 내려온다(세션장 이상은 항상).
        const ACT_CATS = [['regular', '정기'], ['free', '자유·휴식'], ['beginner', '비기너']];
        const ACT_PER_TEAM = { '보컬': 1, '기타': 2, '베이스': 1, '키보드': 1, '드럼': 1 };
        function actLabel(row) {
            if (!row || !row.category) return '';
            return row.category === 'free' ? (row.sub === 'rest' ? '휴식' : '자유') : (row.category === 'regular' ? '정기' : '비기너');
        }
        function actAnswerText(a) {
            if (!a) return '미응답';
            if (!a.active) return '비활동 · 복귀 ' + ({ yes: '예정', maybe: '미정', no: '안 함' }[a.back] || '미정');
            const out = [];
            if (a.beginner) out.push(a.graduate ? '비기너 졸업' : '비기너 유지');
            if (a.kind) out.push(a.kind === 'free' ? '자유만' : '정기 희망');
            if (a.change) out.push('세션 변경 희망' + (a.want_session ? ' → ' + a.want_session : '') + (a.to_beginner ? ' · 비기너 합류' : ''));
            return out.join(' · ') || '활동';
        }
        // 응답대로라면 어디에 놓일지(운영진의 「응답대로 채우기」가 쓴다 — 세션 변경 희망자는 사람이 보고 정하도록 채우지 않는다)
        function actSuggest(m, a) {
            const ses = _teamSessionOf(m);
            if (!a || !TEAM_SESSIONS.includes(ses)) return null;
            if (!a.active) return { category: 'free', sub: 'rest', session: ses };
            if (a.change) return null;
            if (a.beginner && !a.graduate) return { category: 'beginner', session: ses };
            if (a.kind === 'free') return { category: 'free', sub: 'free', session: ses };
            return { category: 'regular', session: ses };
        }
        function actOpen(t) { return !!t && t.status === 'open' && !(t.closes_on && new Date().toLocaleDateString('en-CA') > String(t.closes_on)); }
        function actStatusChip(t) {
            if (!t) return '';
            if (t.status === 'confirmed') return '<span class="status-badge sm status-approved">확정</span>';
            if (actOpen(t)) return `<span class="status-badge sm status-info">조사 중${t.closes_on ? ' · ~' + (+String(t.closes_on).slice(5, 7)) + '/' + (+String(t.closes_on).slice(8, 10)) : ''}</span>`;
            return '<span class="status-badge sm status-neutral">조사 마감 · 배치 중</span>';
        }
        async function gtActLoad() {
            const who = state.user && state.user.kakaoId;
            if (!who) return null;
            let out = null;
            try { out = await _gwAction('act_state'); } catch (e) { console.warn('act_state 실패:', e); }
            if (!state.user || state.user.kakaoId !== who) return null; // 그사이 로그아웃·계정 전환
            state.activity = out && out.ok ? out : null;
            return state.activity;
        }
        function gtActRowOf(profileId) {
            const a = state.activity;
            if (!a || !a.term || !Array.isArray(a.board)) return null;
            return a.board.find(r => String(r.profile_id) === String(profileId)) || null;
        }
        // 멤버 목록의 구분 칩 — 확정된 뒤에만
        function gtActChip(m) {
            const a = state.activity;
            if (!a || !a.term || a.term.status !== 'confirmed') return '';
            const r = gtActRowOf(m.id); const l = actLabel(r);
            if (!l) return '';
            const cls = r.category === 'regular' ? 'status-info' : (r.category === 'beginner' ? 'status-pending' : 'status-neutral');
            return ` <span class="status-badge sm ${cls} act-mchip">${l}</span>`;
        }
        // 마이 목록 줄
        function gtActRowHTML() {
            const a = state.activity;
            if (!a || !a.term) return '';
            const mine = a.mine || null;
            const placed = a.term.status === 'confirmed' ? actLabel(mine) : '';
            const r = placed ? `${placed}${mine.session ? ' · ' + mine.session : ''}` : (mine && mine.answer ? (actOpen(a.term) ? '응답 완료' : '배치 중') : (actOpen(a.term) ? '조사 응답하기' : '미응답'));
            return `<button type="button" id="gtActRow" onclick="gtMypageSub('act')"><span class="ic">📋</span>활동 구분<span class="r">${escapeHtml(a.term.title)} · ${escapeHtml(r)}</span></button>`;
        }
        // 접속했을 때 한 번(브라우저를 연 동안) — 조사가 열려 있고 아직 응답하지 않은 멤버에게
        function gtActPromptOnce() {
            const who = state.user && state.user.kakaoId;
            gtActLoad().then(a => {
                if (!a || !a.term || !actOpen(a.term) || (a.mine && a.mine.answer)) return;
                try { if (sessionStorage.getItem('gaa_act_prompt') === a.term.id) return; } catch (_) {}
                setTimeout(() => {
                    const main = document.getElementById('main-content');
                    if (!state.user || state.user.kakaoId !== who || !main || main.classList.contains('hidden')) return;
                    if (document.getElementById('gtSheet') || document.querySelector('.modal-overlay:not(.hidden)')) return; // 다른 창이 떠 있으면 다음 접속 때
                    try { sessionStorage.setItem('gaa_act_prompt', a.term.id); } catch (_) {}
                    gtActSheet();
                }, 3200);
            }).catch(() => {});
        }
        function _actRadio(name, opts, cur) {
            return `<div class="act-opts">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}"${String(cur) === String(v) ? ' checked' : ''} onchange="gtActFormSync()"><span>${l}</span></label>`).join('')}</div>`;
        }
        function gtActSheet() {
            const a = state.activity; if (!a || !a.term) return;
            if (!actOpen(a.term)) { showToast('조사가 마감됐어요. 변경은 세션장에게 말씀해주세요.'); return; }
            const v = (a.mine && a.mine.answer) || {};
            const has = !!(a.mine && a.mine.answer);
            const yn = [['y', '예'], ['n', '아니오']];
            const b = (x) => has && x != null ? (x ? 'y' : 'n') : '';
            const me = _gtMe(); const ses = me ? _teamSessionOf(me) : '';
            gtSheetOpen(`📋 ${a.term.title} 활동 조사`, `<div id="gtActForm" class="act-form">
                <p class="act-lead">${escapeHtml((state.user && state.user.name) || '')}${TEAM_SESSIONS.includes(ses) ? ' · ' + ses : ''} — 다음 반기 팀 구성을 위해 모든 멤버가 응답해 주세요.${a.term.closes_on ? ` (~${+String(a.term.closes_on).slice(5, 7)}/${+String(a.term.closes_on).slice(8, 10)})` : ''}</p>
                <div class="act-q"><b>${escapeHtml(a.term.title)}에 활동하시나요?</b><small>세션 모임 등 부분 참여 포함</small>${_actRadio('actActive', yn, b(v.active))}</div>
                <div class="act-q" data-if="active"><b>지금 비기너팀 소속인가요?</b>${_actRadio('actBeg', yn, b(v.beginner))}</div>
                <div class="act-q" data-if="beg"><b>비기너를 졸업할 의향이 있나요?</b>${_actRadio('actGrad', yn, b(v.graduate))}</div>
                <div class="act-q" data-if="nobeg"><b>다른 세션으로 옮기거나 비기너로 합류할 의사가 있나요?</b>${_actRadio('actChange', yn, b(v.change))}</div>
                <div class="act-q" data-if="change"><b>희망 세션</b><small>세션은 그대로 두고 비기너로만 옮기려면 비워 두세요</small>
                    <select id="actWant" class="act-sel"><option value="">지금 세션 그대로</option>${TEAM_SESSIONS.map(s => `<option${v.want_session === s ? ' selected' : ''}>${s}</option>`).join('')}</select>
                    <label class="act-check"><input type="checkbox" id="actToBeg"${v.to_beginner ? ' checked' : ''}><span>비기너팀으로 옮길 의향이 있어요</span></label></div>
                <div class="act-q" data-if="kind"><b>어떤 유형으로 참여하시나요?</b>${_actRadio('actKind', [['regular', '정기팀 <em>여건이 되면 자유합주 병행</em>'], ['free', '자유합주만 <em>정기 공연 참여 제한</em>']], has ? (v.kind || '') : '')}</div>
                <div class="act-q" data-if="inactive"><b>쉬는 이유 <i>선택</i></b><small>세션장 이상 운영진만 봅니다</small><textarea id="actReason" class="act-ta" maxlength="200" rows="2">${escapeHtml(v.reason || '')}</textarea></div>
                <div class="act-q" data-if="inactive"><b>다음 반기에 복귀할 의향이 있나요?</b>${_actRadio('actBack', [['yes', '예'], ['maybe', '미정'], ['no', '아니오']], has && !v.active ? (v.back || '') : '')}</div>
                <div class="act-q"><b>요청·건의 <i>선택</i></b><textarea id="actNote" class="act-ta" maxlength="300" rows="2">${escapeHtml(v.note || '')}</textarea></div>
                <div id="gtActResult" style="font-size:0.88rem;text-align:center;min-height:22px;padding:2px 0"></div>
                <button type="button" class="gaa-btn gaa-btn-primary gaa-btn-block" id="gtActSubmit" onclick="gtActSubmit(this)">${has ? '응답 수정' : '응답 제출'}</button></div>`);
            gtActFormSync();
        }
        function _actVal(name) { const el = document.querySelector(`#gtActForm input[name="${name}"]:checked`); return el ? el.value : ''; }
        function gtActFormSync() {
            const f = document.getElementById('gtActForm'); if (!f) return;
            const act = _actVal('actActive'), beg = _actVal('actBeg'), grad = _actVal('actGrad'), chg = _actVal('actChange');
            const on = { active: act === 'y', beg: act === 'y' && beg === 'y', nobeg: act === 'y' && beg === 'n', change: act === 'y' && beg === 'n' && chg === 'y',
                kind: act === 'y' && (beg === 'n' || (beg === 'y' && grad === 'y')), inactive: act === 'n' };
            f.querySelectorAll('[data-if]').forEach(el => { el.hidden = !on[el.dataset.if]; });
            const r = document.getElementById('gtActResult'); if (r) r.textContent = '';
        }
        async function gtActSubmit(btn) {
            const res = document.getElementById('gtActResult');
            const showErr = (msg) => { if (res) { res.textContent = msg; res.style.color = '#e74c3c'; } };
            if (btn && btn.disabled) return;
            const act = _actVal('actActive'), beg = _actVal('actBeg'), grad = _actVal('actGrad'), chg = _actVal('actChange'), kind = _actVal('actKind'), back = _actVal('actBack');
            if (!act) return showErr('활동 여부를 골라주세요.');
            const ans = { active: act === 'y', note: (document.getElementById('actNote') || {}).value || '' };
            if (ans.active) {
                if (!beg) return showErr('비기너팀 소속 여부를 골라주세요.');
                ans.beginner = beg === 'y';
                if (ans.beginner) { if (!grad) return showErr('비기너 졸업 의향을 골라주세요.'); ans.graduate = grad === 'y'; }
                else { if (!chg) return showErr('세션 변경·비기너 합류 의사를 골라주세요.'); ans.change = chg === 'y'; }
                if (ans.change) { ans.want_session = (document.getElementById('actWant') || {}).value || ''; ans.to_beginner = !!(document.getElementById('actToBeg') || {}).checked;
                    if (!ans.want_session && !ans.to_beginner) return showErr('희망 세션을 고르거나 비기너 합류에 체크해주세요.'); }
                if (!ans.beginner || ans.graduate) { if (!kind) return showErr('참여 유형을 골라주세요.'); ans.kind = kind; }
            } else {
                if (!back) return showErr('복귀 의향을 골라주세요.');
                ans.back = back; ans.reason = (document.getElementById('actReason') || {}).value || '';
            }
            btn.disabled = true;
            let out = null;
            try { out = await _gwAction('act_answer', { term_id: state.activity.term.id, answer: ans }, { interactive: true }); } catch (e) { console.error('act_answer 실패:', e); }
            btn.disabled = false;
            if (!out || !out.ok) return showErr((out && out.message) || '저장하지 못했습니다. 잠시 후 다시 시도해주세요.');
            gtSheetClose(); showToast('응답이 저장됐어요. 고맙습니다!');
            await gtActLoad();
            if (state.gatheoTab === 'mypage') { if (state.mypageSub === 'act') renderMypageSubView(); else renderMypagePanel(); }
        }
        async function gtActSetSub(sub) {
            const a = state.activity; if (!a || !a.term) return;
            let out = null;
            try { out = await _gwAction('act_sub', { term_id: a.term.id, sub }, { interactive: true }); } catch (e) { console.error('act_sub 실패:', e); }
            if (!out || !out.ok) { showToast((out && out.message) || '바꾸지 못했습니다. 잠시 후 다시 시도해주세요.', 4000); return; }
            showToast(sub === 'rest' ? '휴식으로 바꿨어요.' : '자유합주로 바꿨어요.');
            await gtActLoad(); renderMypageSubView();
        }
        // 세션 × 구분 배치표 — 멤버 공개용과 운영진용(이름을 눌러 옮기기) 공용
        function gtActBoardHTML(opts = {}) {
            const a = state.activity; if (!a || !a.term) return '';
            const byId = {}; (state.cachedMembers || []).forEach(m => { byId[String(m.id)] = m; });
            const teams = a.term.teams || {};
            const myId = a.mine ? String(a.mine.profile_id) : '';
            const cell = (ses, cat) => (a.board || []).filter(r => r.category === cat && r.session === ses && byId[String(r.profile_id)])
                .sort((x, y) => ((x.sub === 'rest') - (y.sub === 'rest')) || String(byId[x.profile_id].name).localeCompare(String(byId[y.profile_id].name), 'ko'));
            const chip = (r) => { const m = byId[String(r.profile_id)]; const cls = 'act-chip' + (r.sub === 'rest' ? ' rest' : '') + (String(r.profile_id) === myId ? ' me' : '');
                return opts.admin ? `<button type="button" class="${cls}" onclick="gtActMoveSheet('${r.profile_id}')">${escapeHtml(m.name)}</button>` : `<span class="${cls}">${escapeHtml(m.name)}</span>`; };
            const head = ACT_CATS.map(([k, l]) => `<div class="act-h">${l}${k !== 'free' && teams[k] ? `<small>${teams[k]}팀</small>` : ''}</div>`).join('');
            const rows = TEAM_SESSIONS.map(ses => `<div class="act-s">${ses}</div>` + ACT_CATS.map(([k]) => {
                const list = cell(ses, k); const quota = k !== 'free' && teams[k] ? teams[k] * ACT_PER_TEAM[ses] : 0;
                return `<div class="act-c">${quota ? `<span class="act-n${list.length > quota ? ' over' : ''}">${list.length}/${quota}</span>` : (list.length ? `<span class="act-n">${list.length}</span>` : '')}${list.map(chip).join('') || '<span class="act-none">—</span>'}</div>`;
            }).join('')).join('');
            return `<div class="act-board" id="gtActBoard"><div class="act-h"></div>${head}${rows}</div><p class="act-legend">흐린 이름 = 휴식${opts.admin ? ' · 이름을 누르면 옮길 수 있어요' : ''}</p>`;
        }
        // 마이 › 활동 구분
        function gtActMyHTML() {
            const a = state.activity;
            if (!a || !a.term) return '<div class="gt-card" style="margin-top:0;font-size:0.9rem;color:var(--wds-gray-600)">진행 중인 활동 조사가 없습니다.</div>';
            const t = a.term, mine = a.mine || null, open = actOpen(t), conf = t.status === 'confirmed';
            const placed = conf ? actLabel(mine) : '';
            return `<div class="gt-card" style="margin-top:0" id="gtActMy">
                    <div class="act-my-head"><b>${escapeHtml(t.title)}</b>${actStatusChip(t)}</div>
                    <div class="act-kv"><span>내 응답</span><b>${escapeHtml(actAnswerText(mine && mine.answer))}</b></div>
                    <div class="act-kv"><span>확정 구분</span><b>${placed ? `${placed} · ${escapeHtml(mine.session || '')}` : (conf ? '배치되지 않았어요 — 세션장에게 문의' : '아직 확정 전이에요')}</b></div>
                    ${conf && mine && mine.category === 'free' ? `<div class="act-kv"><span>자유·휴식</span><div class="gt-att-seg" style="margin:0"><button type="button" class="${mine.sub !== 'rest' ? 'on' : ''}" onclick="gtActSetSub('free')">자유합주</button><button type="button" class="${mine.sub === 'rest' ? 'on' : ''}" onclick="gtActSetSub('rest')">휴식</button></div></div>` : ''}
                    ${open ? `<button type="button" class="gaa-btn gaa-btn-sm gaa-btn-primary" style="margin-top:12px" onclick="gtActSheet()">${mine && mine.answer ? '응답 수정' : '조사 응답하기'}</button>` : ''}
                    <p class="act-note">${conf ? '자유합주 ↔ 휴식은 여기서 직접 바꿀 수 있어요. 정기·비기너가 걸린 변경은 세션장에게 말씀해주세요.' : (open ? '응답은 마감 전까지 고칠 수 있어요. 최종 구분은 운영진이 정해 공개합니다.' : '조사가 마감됐어요. 운영진이 배치를 정하면 여기에 공개됩니다.')}</p>
                </div>
                ${conf ? `<div class="gt-card"><div class="act-my-head"><b>확정 배치표</b></div>${gtActBoardHTML()}</div>` : ''}`;
        }

        // ── 운영진: 관리자 › 「📋 활동 조사」 ──
        function _actTargets() { return (state.cachedMembers || []).filter(m => m.status === 'approved' && !isHiddenMember(m)); }
        async function renderAdminActivitySection(container) {
            container.innerHTML = '<p style="text-align:center;padding:30px 0;color:var(--wds-gray-500);font-size:0.9rem">불러오는 중…</p>';
            const a = await gtActLoad();
            if (state.adminTab !== 'activity' || !container.isConnected) return;
            if (!a) { container.innerHTML = '<div class="gt-card">활동 조사를 불러오지 못했습니다. 잠시 후 다시 열어주세요.</div>'; return; }
            if (a.missing) { container.innerHTML = '<div class="gt-card" style="font-size:0.9rem;line-height:1.6">활동 조사 표가 아직 없습니다.<br>운영 총괄이 Supabase SQL Editor 에서 <code>20261230_activity_survey.sql</code> 을 실행하면 여기에 조사 화면이 나옵니다.</div>'; return; }
            const t = a.term, sup = isSuper();
            const now = new Date(), y = now.getFullYear() + (now.getMonth() >= 6 ? 1 : 0), half = now.getMonth() >= 6 ? 1 : 2;
            const nid = t ? null : `${y}-${half}`;
            const termForm = (cur) => `<div class="act-term-form" id="actTermForm">
                    <label>반기<select id="actTermId" class="act-sel" ${cur ? 'disabled' : ''}>${(cur ? [cur.id] : [nid, `${half === 1 ? y : y + 1}-${half === 1 ? 2 : 1}`]).map(id => `<option value="${id}">${id.slice(0, 4)} ${id.endsWith('1') ? '상반기' : '하반기'}</option>`).join('')}</select></label>
                    <label>제목<input type="text" id="actTermTitle" class="act-in" maxlength="40" value="${escapeHtml(cur ? cur.title : `${String(nid).slice(0, 4)} ${String(nid).endsWith('1') ? '상반기' : '하반기'}`)}"></label>
                    <label>응답 마감일<input type="date" id="actTermClose" class="act-in" value="${cur && cur.closes_on ? cur.closes_on : ''}"></label>
                    <label>정기 팀 수<input type="number" id="actTermReg" class="act-in" min="0" max="12" value="${cur && cur.teams ? cur.teams.regular : 4}"></label>
                    <label>비기너 팀 수<input type="number" id="actTermBeg" class="act-in" min="0" max="12" value="${cur && cur.teams ? cur.teams.beginner : 2}"></label>
                    <button type="button" class="gaa-btn gaa-btn-sm gaa-btn-primary" onclick="gtActTermSave(this${cur ? '' : ", 'open'"})">${cur ? '설정 저장' : '조사 열기'}</button>
                </div>`;
            if (!t) { container.innerHTML = `<div class="gt-card"><div class="act-my-head"><b>활동 조사</b></div>${sup ? `<p class="act-note" style="margin:0 0 10px">아직 연 조사가 없습니다. 조사를 열면 멤버가 접속할 때 응답 창이 뜹니다.</p>${termForm(null)}` : '<p class="act-note">아직 연 조사가 없습니다. 운영 총괄이 열 수 있어요.</p>'}<div id="actAdminResult" class="act-res"></div></div>`; return; }
            const targets = _actTargets();
            const rowOf = {}; (a.board || []).forEach(r => { rowOf[String(r.profile_id)] = r; });
            const answered = targets.filter(m => rowOf[m.id] && rowOf[m.id].answer), placed = targets.filter(m => rowOf[m.id] && rowOf[m.id].category);
            const noAns = targets.filter(m => !(rowOf[m.id] && rowOf[m.id].answer));
            const need = targets.filter(m => { const r = rowOf[m.id]; return r && r.answer && (!r.category || (r.answer.change && !r.placed_at)); }).filter(m => !rowOf[m.id].category);
            const fillable = need.filter(m => actSuggest(m, rowOf[m.id].answer));
            const unplacedNoAns = noAns.filter(m => !(rowOf[m.id] && rowOf[m.id].category));
            const line = (m) => { const r = rowOf[m.id]; return `<div class="act-line"><div><b>${escapeHtml(m.name)}</b> <small>${escapeHtml(_teamSessionOf(m))}</small><div class="act-line-sub">${escapeHtml(actAnswerText(r && r.answer))}${r && r.answer && r.answer.reason ? ' — ' + escapeHtml(r.answer.reason) : ''}${r && r.answer && r.answer.note ? `<br>요청: ${escapeHtml(r.answer.note)}` : ''}</div></div><button type="button" class="gaa-btn gaa-btn-xs gaa-btn-secondary" onclick="gtActMoveSheet('${m.id}')">${r && r.category ? actLabel(r) : '배치'}</button></div>`; };
            const conf = t.status === 'confirmed', open = actOpen(t);
            container.innerHTML = `<div class="gt-card" id="actAdmin">
                    <div class="act-my-head"><b>${escapeHtml(t.title)} 활동 조사</b>${actStatusChip(t)}</div>
                    <div class="act-tiles"><div><b>${targets.length}</b><span>대상</span></div><div><b>${answered.length}</b><span>응답</span></div><div><b>${noAns.length}</b><span>미응답</span></div><div><b>${placed.length}</b><span>배치</span></div></div>
                    ${sup ? `<details class="gt-edit-fold" id="actTermFold"><summary>조사 설정</summary>${termForm(t)}</details>
                    <div class="act-acts">
                        ${conf ? `<button type="button" class="gaa-btn gaa-btn-sm gaa-btn-secondary" onclick="gtActConfirm(false, this)">확정 취소(다시 비공개)</button>`
                            : `<button type="button" class="gaa-btn gaa-btn-sm gaa-btn-secondary" onclick="gtActTermSave(this, '${t.status === 'open' ? 'closed' : 'open'}')">${t.status === 'open' ? '조사 마감' : '조사 다시 열기'}</button>
                               <button type="button" class="gaa-btn gaa-btn-sm gaa-btn-primary" onclick="gtActConfirm(true, this)">확정 · 멤버에게 공개</button>`}
                    </div>` : `<p class="act-note">${conf ? '확정되어 멤버 전체에게 공개 중입니다.' : '배치는 세션장도 할 수 있고, 확정·공개는 운영 총괄이 합니다.'}</p>`}
                    <div id="actAdminResult" class="act-res"></div>
                </div>
                <div class="gt-card"><div class="act-my-head"><b>배치표</b>${fillable.length ? `<button type="button" class="gaa-btn gaa-btn-xs gaa-btn-secondary" id="actFillBtn" onclick="gtActFill(this)">응답대로 채우기 (${fillable.length}명)</button>` : ''}</div>${gtActBoardHTML({ admin: true })}</div>
                <div class="gt-card"><div class="act-my-head"><b>협의 필요 ${need.length}명</b></div>
                    <p class="act-note" style="margin-top:0">응답했지만 아직 배치하지 않은 멤버입니다. 세션 변경·비기너 합류 희망자는 자동으로 채우지 않아요.</p>
                    ${need.map(line).join('') || '<p class="act-none-p">없습니다.</p>'}</div>
                <div class="gt-card"><details class="gt-stat-zero"${noAns.length && noAns.length <= 12 ? ' open' : ''}><summary>미응답 ${noAns.length}명${unplacedNoAns.length !== noAns.length ? ` (그중 미배치 ${unplacedNoAns.length}명)` : ''}</summary>
                    <button type="button" class="gaa-btn gaa-btn-xs gaa-btn-secondary" style="margin:8px 0" onclick="gtActCopyNoAns()">이름 복사</button>
                    ${noAns.map(line).join('') || '<p class="act-none-p">전원 응답했습니다.</p>'}</details></div>
                <div class="gt-card"><details class="gt-stat-zero"><summary>응답 전체 ${answered.length}명</summary>${answered.map(line).join('')}</details></div>`;
        }
        function _actAdminMsg(msg, ok) { const r = document.getElementById('actAdminResult'); if (r) { r.textContent = msg; r.style.color = ok ? '#00b894' : '#e74c3c'; } else showToast(msg, 4000); }
        async function gtActTermSave(btn, status) {
            if (!isSuper() || (btn && btn.disabled)) return;
            const g = (id) => (document.getElementById(id) || {}).value;
            const payload = { id: g('actTermId'), title: (g('actTermTitle') || '').trim(), closes_on: g('actTermClose') || null, teams: { regular: g('actTermReg'), beginner: g('actTermBeg') } };
            if (status) payload.status = status;
            if (!payload.title) return _actAdminMsg('제목을 적어주세요.');
            if (status === 'closed' && !confirm('조사를 마감할까요?\n마감하면 멤버는 응답을 고칠 수 없습니다. (다시 열 수 있어요)')) return;
            btn.disabled = true;
            let out = null;
            try { out = await _gwAction('act_term_save', payload, { interactive: true }); } catch (e) { console.error('act_term_save 실패:', e); }
            btn.disabled = false;
            if (!out || !out.ok) return _actAdminMsg((out && out.message) || '저장하지 못했습니다.');
            showToast(status === 'closed' ? '조사를 마감했습니다.' : (status === 'open' ? '조사를 열었습니다.' : '저장했습니다.'));
            renderGatheOAdmin();
        }
        async function gtActConfirm(on, btn) {
            if (!isSuper() || (btn && btn.disabled)) return;
            // 확정하면 정기·비기너 멤버는 배치표의 세션이 메인 세션(프로필 세션의 첫 번째)이 된다 — 누가 바뀌는지 미리 보여 준다(자유·휴식은 그대로)
            const byId = {}; (state.cachedMembers || []).forEach(m => { byId[String(m.id)] = m; });
            const moves = on ? (state.activity.board || []).filter(r => (r.category === 'regular' || r.category === 'beginner') && r.session && byId[String(r.profile_id)])
                .map(r => { const m = byId[String(r.profile_id)]; const cur = String(m.instruments || '').split(',')[0].trim(); return cur === r.session ? null : `${m.name}: ${cur || '없음'} → ${r.session}`; }).filter(Boolean) : [];
            const moveText = moves.length ? `\n\n메인 세션이 바뀌는 멤버 ${moves.length}명\n${moves.slice(0, 12).join('\n')}${moves.length > 12 ? `\n외 ${moves.length - 12}명` : ''}\n(원래 세션은 부세션으로 남습니다)` : '';
            if (!confirm(on ? `지금 배치표를 확정할까요?\n확정하면 멤버 전체가 배치표를 볼 수 있고, 멤버 목록에 구분이 표시됩니다.${moveText}` : '확정을 취소할까요?\n배치표가 다시 멤버에게 보이지 않게 됩니다. (바뀐 메인 세션은 되돌아가지 않습니다)')) return;
            btn.disabled = true;
            let out = null;
            try { out = await _gwAction('act_confirm', { term_id: state.activity.term.id, confirmed: on }, { interactive: true }); } catch (e) { console.error('act_confirm 실패:', e); }
            btn.disabled = false;
            if (!out || !out.ok) return _actAdminMsg((out && out.message) || '처리하지 못했습니다.');
            showToast(on ? `확정했습니다. 멤버에게 공개됩니다.${out.sessions_changed ? ` 메인 세션 ${out.sessions_changed}명 변경.` : ''}${out.sessions_left ? ` ${out.sessions_left}명은 아직 — 확정을 한 번 더 눌러주세요.` : ''}` : '확정을 취소했습니다.', 5000);
            if (on && out.sessions_changed) { try { state.cachedMembers = (await fetchMembers() || []).filter(m => m.status === 'approved'); } catch (_) {} }
            renderGatheOAdmin();
        }
        async function _actPlace(items) {
            let out = null;
            try { out = await _gwAction('act_place', { term_id: state.activity.term.id, items }, { interactive: true }); } catch (e) { console.error('act_place 실패:', e); }
            return out;
        }
        async function gtActFill(btn) {
            const a = state.activity; if (!a || !a.term || (btn && btn.disabled)) return;
            const rowOf = {}; (a.board || []).forEach(r => { rowOf[String(r.profile_id)] = r; });
            const items = _actTargets().map(m => { const r = rowOf[m.id]; if (!r || !r.answer || r.category) return null; const s = actSuggest(m, r.answer); return s ? { profile_id: m.id, ...s } : null; }).filter(Boolean);
            if (!items.length) return;
            if (!confirm(`응답대로 ${items.length}명을 배치표에 채울까요?\n이미 배치한 멤버는 건드리지 않습니다.`)) return;
            btn.disabled = true;
            const out = await _actPlace(items);
            btn.disabled = false;
            if (!out || !out.ok) return _actAdminMsg((out && out.message) || '채우지 못했습니다.');
            showToast(`${items.length}명을 채웠습니다.`);
            renderGatheOAdmin();
        }
        function gtActMoveSheet(pid) {
            const a = state.activity; if (!a || !a.term || !canApproveRes()) return;
            const m = (state.cachedMembers || []).find(x => String(x.id) === String(pid)); if (!m) return;
            const r = gtActRowOf(pid) || {};
            const sug = actSuggest(m, r.answer) || {};
            const curCat = r.category ? (r.category === 'free' ? (r.sub === 'rest' ? 'rest' : 'free') : r.category) : '';
            const curSes = r.session || (r.answer && r.answer.want_session) || sug.session || (TEAM_SESSIONS.includes(_teamSessionOf(m)) ? _teamSessionOf(m) : '');
            gtSheetOpen(`${m.name} 배치`, `<div class="act-form" id="actMove">
                <p class="act-lead">프로필 세션 ${escapeHtml(_teamSessionOf(m))} · 응답: ${escapeHtml(actAnswerText(r.answer))}</p>
                <div class="act-q"><b>구분</b>${`<div class="act-opts">${[['', '미배치'], ['regular', '정기'], ['free', '자유'], ['rest', '휴식'], ['beginner', '비기너']].map(([v, l]) => `<label><input type="radio" name="actMoveCat" value="${v}"${curCat === v ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>`}</div>
                <div class="act-q"><b>세션</b><select id="actMoveSes" class="act-sel"><option value="">선택</option>${TEAM_SESSIONS.map(s => `<option${curSes === s ? ' selected' : ''}>${s}</option>`).join('')}</select></div>
                <div id="actMoveResult" style="font-size:0.88rem;text-align:center;min-height:22px;padding:2px 0"></div>
                <button type="button" class="gaa-btn gaa-btn-primary gaa-btn-block" onclick="gtActMoveSave('${m.id}', this)">저장</button></div>`);
        }
        async function gtActMoveSave(pid, btn) {
            const res = document.getElementById('actMoveResult');
            const showErr = (msg) => { if (res) { res.textContent = msg; res.style.color = '#e74c3c'; } };
            if (btn && btn.disabled) return;
            const el = document.querySelector('#actMove input[name="actMoveCat"]:checked'); const v = el ? el.value : '';
            const ses = (document.getElementById('actMoveSes') || {}).value || '';
            if (v && !ses) return showErr('세션을 골라주세요.');
            const item = { profile_id: pid, category: v === 'rest' ? 'free' : (v || null), session: ses, sub: v === 'rest' ? 'rest' : 'free' };
            btn.disabled = true;
            const out = await _actPlace([item]);
            btn.disabled = false;
            if (!out || !out.ok) return showErr((out && out.message) || '저장하지 못했습니다.');
            gtSheetClose(); showToast('저장했습니다.');
            renderGatheOAdmin();
        }
        function gtActCopyNoAns() {
            const a = state.activity; if (!a) return;
            const done = new Set((a.board || []).filter(r => r.answer).map(r => String(r.profile_id)));
            const names = _actTargets().filter(m => !done.has(String(m.id))).map(m => m.name).join(', ');
            if (!names) return;
            (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(names) : Promise.reject()).then(() => showToast('미응답 멤버 이름을 복사했어요.')).catch(() => gaaCopySheet(names, '미응답 멤버'));
        }

        function gtApproveSheet(id) {
            const m = (state.allMembers || []).find(x => String(x.id) === String(id)) || (state.cachedMembers || []).find(x => String(x.id) === String(id));
            if (!m) return approveMember(id, null);
            const ses = TEAM_SESSIONS.includes(_teamSessionOf(m)) ? _teamSessionOf(m) : '';
            gtSheetOpen(`${m.name} 가입 승인`, `<div class="act-form" id="actApprove">
                <p class="act-lead">${escapeHtml(state.activity.term.title)} 활동 구분을 같이 정합니다. 가입 때 고른 세션: ${escapeHtml(String(m.instruments || '없음'))}</p>
                <div class="act-q"><b>구분</b><div class="act-opts">${[['regular', '정기'], ['free', '자유'], ['rest', '휴식'], ['beginner', '비기너']].map(([v, l]) => `<label><input type="radio" name="actApproveCat" value="${v}"><span>${l}</span></label>`).join('')}</div></div>
                <div class="act-q"><b>세션</b><select id="actApproveSes" class="act-sel"><option value="">선택</option>${TEAM_SESSIONS.map(x => `<option${ses === x ? ' selected' : ''}>${x}</option>`).join('')}</select></div>
                <div id="actApproveResult" style="font-size:0.88rem;text-align:center;min-height:22px;padding:2px 0"></div>
                <div style="display:flex;gap:8px">
                    <button type="button" class="gaa-btn gaa-btn-secondary" style="flex:1" onclick="gtSheetClose();approveMember('${m.id}', null)">구분은 나중에</button>
                    <button type="button" class="gaa-btn gaa-btn-primary" style="flex:1" id="actApproveBtn" onclick="gtApproveGo('${m.id}')">승인</button>
                </div></div>`);
        }
        function gtApproveGo(id) {
            const res = document.getElementById('actApproveResult');
            const showErr = (msg) => { if (res) { res.textContent = msg; res.style.color = '#e74c3c'; } };
            const el = document.querySelector('#actApprove input[name="actApproveCat"]:checked'); const v = el ? el.value : '';
            const ses = (document.getElementById('actApproveSes') || {}).value || '';
            if (!v) return showErr('구분을 골라주세요. 아직 모르면 「구분은 나중에」를 누르세요.');
            if (!ses) return showErr('세션을 골라주세요.');
            gtSheetClose();
            approveMember(id, { category: v === 'rest' ? 'free' : v, session: ses, sub: v === 'rest' ? 'rest' : 'free' });
        }

        // ══════════ 게더링 운영 도구 3종(2026-12-30) — 행사 신청 · 팀 배정 도우미 · 당일 시간표 ══════════
        //   서버 /gatheo-api 의 mev_* · tdr_* · rs_* (표: 20261230_member_ops.sql). 읽기는 멤버, 만들기·배정은 세션장 이상.
        const OPS_KINDS = { gather: '집합', rehearsal: '리허설', show: '공연', booth: '부스', etc: '기타' };
        const OPS_DRAFT_STEPS = { leads: '보컬 카드 작성', picks: '지망 선택', assign: '배정 중', done: '배정 완료' };
        const opsToday = () => new Date().toLocaleDateString('en-CA');
        const opsName = (id) => { const m = (state.cachedMembers || []).find(x => String(x.id) === String(id)); return m ? m.name : '(탈퇴한 멤버)'; };
        const opsIsChief = (id) => { const m = (state.cachedMembers || []).find(x => String(x.id) === String(id)); return !!m && m.role === '세션장'; }; // 정기팀 팀장 = 세션장
        // 그 팀의 팀장: 운영진이 정한 사람(draft.leaders[번호]) → 없으면 팀원 중 세션장 → 없으면 없음. ids = 보컬 먼저·세션 순
        const opsTeamLeader = (dr, no, ids) => { const pick = dr && dr.leaders && dr.leaders[no] ? String(dr.leaders[no]) : ''; const list = (ids || []).map(String);
            return (pick && list.includes(pick) ? pick : '') || list.find(opsIsChief) || ''; };
        const opsWon = (n) => (Number(n) > 0 ? Number(n).toLocaleString('ko-KR') + '원' : '무료');
        const opsDday = (d) => { if (!d) return null; return Math.round((new Date(d + 'T00:00:00') - new Date(opsToday() + 'T00:00:00')) / 86400000); };
        function opsMsg(out, fallback) { return (out && out.message) || (out && out.down ? '아직 준비 중인 기능입니다. 운영진에게 문의해주세요.' : fallback || '처리하지 못했습니다. 잠시 후 다시 시도해주세요.'); }
        async function gtOpsLoad() {
            const who = state.user && state.user.kakaoId; if (!who) return null;
            const get = async (a) => { try { const o = await _gwAction(a); return o && o.ok && !o.missing ? o : null; } catch (e) { console.warn(a + ' 실패:', e); return null; } };
            const [ev, dr, rs] = await Promise.all([get('mev_list'), get('tdr_state'), get('rs_list')]);
            if (!state.user || state.user.kakaoId !== who) return null;
            state.ops = { ev, dr, rs };
            gtHomeRefresh();
            return state.ops;
        }
        async function gtOpsReload() {
            await gtOpsLoad();
            if (state.gatheoTab === 'admin' && state.adminTab === 'opsm') { const c = document.getElementById('opsAdmin'); if (c && c.parentNode) renderAdminOpsmSection(c.parentNode); }
            else if (['ev', 'draft', 'sheet'].includes(state.mypageSub)) renderMypageSubView();
        }
        const mevClosed = (e) => e.status !== 'open' || (e.deadline && opsToday() > String(e.deadline));
        const mevWhen = (e) => [e.event_date ? _gtFmtDate(e.event_date) : '', e.time_text || ''].filter(Boolean).join(' ') || '일정 미정';
        function _opsSheets() { const t = opsToday(); return ((state.ops && state.ops.rs && state.ops.rs.sheets) || []).filter(s => s.status === 'published' && String(s.event_date) >= t).sort((a, b) => String(a.event_date).localeCompare(String(b.event_date))); }
        function _opsDraftTodo() {
            const d = state.ops && state.ops.dr; if (!d || !d.draft || !d.mine) return '';
            if (d.draft.status === 'leads' && d.mine.is_lead && !(d.mine.genre && d.mine.artists)) return '보컬 카드를 작성해주세요';
            if (d.draft.status === 'picks' && !d.mine.is_lead && !(d.mine.picks || []).length) return '1~3지망을 골라주세요';
            return '';
        }
        // 홈 카드: 신청 받는 행사 · 내가 할 일이 있는 팀 배정 · 7일 안의 시간표
        function gtOpsHomeHTML() {
            const o = state.ops; if (!o) return '';
            const out = [];
            ((o.ev && o.ev.events) || []).filter(e => !mevClosed(e)).slice(0, 2).forEach(e => {
                const mine = o.ev.mine && o.ev.mine[e.id];
                out.push(`<button type="button" class="gt-card ops-home" onclick="gtMypageSub('ev')"><span class="gt-chip ${mine ? 'ok' : 'wn'}">${mine ? '신청함' : '신청 받는 중'}</span><b>${escapeHtml(e.title)}</b><small>${escapeHtml(mevWhen(e))}${e.deadline ? ` · ${_gtFmtDate(e.deadline)}까지 신청` : ''}</small><i>›</i></button>`);
            });
            const todo = _opsDraftTodo();
            if (todo) out.push(`<button type="button" class="gt-card ops-home" onclick="gtMypageSub('draft')"><span class="gt-chip wn">할 일</span><b>${escapeHtml(o.dr.draft.title)}</b><small>${todo}${o.dr.draft.deadline ? ` · ${_gtFmtDate(o.dr.draft.deadline)}까지` : ''}</small><i>›</i></button>`);
            _opsSheets().filter(s => opsDday(s.event_date) <= 7).slice(0, 1).forEach(s => {
                const d = opsDday(s.event_date);
                out.push(`<button type="button" class="gt-card ops-home" onclick="state.opsSheetId='${s.id}';gtMypageSub('sheet')"><span class="gt-chip ok">${d === 0 ? '오늘' : 'D-' + d}</span><b>${escapeHtml(s.title)}</b><small>당일 시간표 · ${_gtFmtDate(s.event_date)}${s.place ? ' · ' + escapeHtml(s.place) : ''}</small><i>›</i></button>`);
            });
            return out.length ? `<div id="gtOpsHome">${out.join('')}</div>` : '';
        }
        function gtOpsRowsHTML() {
            const o = state.ops; if (!o) return '';
            const rows = [];
            const evs = (o.ev && o.ev.events) || [];
            if (evs.length) { const open = evs.filter(e => !mevClosed(e)).length; rows.push(`<button type="button" id="gtEvRow" onclick="gtMypageSub('ev')"><span class="ic">🎉</span>행사 신청<span class="r">${open ? `신청 받는 중 ${open}` : '지난 행사'}</span></button>`); }
            if (o.dr && o.dr.draft && (o.dr.mine || o.dr.draft.status === 'done')) rows.push(`<button type="button" id="gtDraftRow" onclick="gtMypageSub('draft')"><span class="ic">🎸</span>팀 배정<span class="r">${escapeHtml(o.dr.draft.title)} · ${OPS_DRAFT_STEPS[o.dr.draft.status]}</span></button>`);
            const sh = _opsSheets();
            if (sh.length) rows.push(`<button type="button" id="gtSheetRow" onclick="state.opsSheetId='${sh[0].id}';gtMypageSub('sheet')"><span class="ic">🗓️</span>당일 시간표<span class="r">${escapeHtml(sh[0].title)} · ${_gtFmtDate(sh[0].event_date)}</span></button>`);
            return rows.join('');
        }

        // ── ① 행사 신청(멤버) ──
        function gtEvListHTML() {
            const o = state.ops && state.ops.ev; const evs = (o && o.events) || [];
            if (!evs.length) return '<div class="gt-card" style="text-align:center;color:var(--wds-gray-500);font-size:0.88rem">지금 신청 받는 행사가 없어요</div>';
            return `<div id="gtEvList">${evs.map(e => {
                const mine = o.mine && o.mine[e.id]; const closed = mevClosed(e); const cnt = (o.counts && o.counts[e.id]) || 0;
                const full = e.capacity && cnt >= e.capacity && !mine;
                const ans = mine ? Object.entries(mine.form_data || {}).filter(([, v]) => v !== '' && v !== false).map(([k, v]) => `${escapeHtml(k)}: ${v === true ? '예' : escapeHtml(String(v))}`).join(' · ') : '';
                return `<div class="gt-card ops-ev" data-id="${e.id}">
                    <div class="gt-row"><span class="gt-chip ${closed ? '' : 'ok'}">${closed ? '신청 마감' : '신청 받는 중'}</span>${mine ? '<span class="gt-chip ok">신청함</span>' : ''}</div>
                    <h3>${escapeHtml(e.title)}</h3>
                    <dl class="ops-kv"><dt>일시</dt><dd>${escapeHtml(mevWhen(e))}</dd>${e.place ? `<dt>장소</dt><dd>${escapeHtml(e.place)}</dd>` : ''}<dt>참가비</dt><dd>${opsWon(e.fee)}</dd>${e.deadline ? `<dt>신청 마감</dt><dd>${_gtFmtDate(e.deadline)}</dd>` : ''}<dt>신청</dt><dd>${cnt}명${e.capacity ? ` / 정원 ${e.capacity}명` : ''}</dd></dl>
                    ${e.descr ? `<p class="ops-desc">${escapeHtml(e.descr)}</p>` : ''}
                    ${mine ? `<div class="ops-mine">${ans ? `<div>${ans}</div>` : ''}${e.fee > 0 ? `<div>참가비 ${mine.paid_at ? '<b class="ok">입금 확인됨</b>' : '<b class="wn">입금 확인 전</b>'}</div>` : ''}</div>` : ''}
                    ${closed ? '' : `<div class="ops-acts">${mine ? `<button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-sm" onclick="gtEvSheet('${e.id}')">신청 내용 수정</button><button type="button" class="gaa-btn gaa-btn-ghost-danger gaa-btn-sm" onclick="gtEvCancel('${e.id}')">신청 취소</button>` : `<button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" ${full ? 'disabled' : ''} onclick="gtEvSheet('${e.id}')">${full ? '정원 마감' : '신청하기'}</button>`}</div>`}
                </div>`;
            }).join('')}</div>`;
        }
        function gtEvSheet(id) {
            const o = state.ops && state.ops.ev; const e = ((o && o.events) || []).find(x => x.id === id); if (!e) return;
            const cur = ((o.mine && o.mine[id]) || {}).form_data || {};
            const fields = (e.form_fields || []).map((f, i) => {
                const v = cur[f.label]; const req = f.required ? ' <em>*</em>' : '';
                if (f.type === 'check') return `<label class="ops-check"><input type="checkbox" id="evF${i}" ${v === true ? 'checked' : ''}> <span>${escapeHtml(f.label)}${req}</span></label>`;
                if (f.type === 'select') return `<label>${escapeHtml(f.label)}${req}<select class="ops-in" id="evF${i}"><option value="">선택</option>${(f.options || []).map(x => `<option ${v === x ? 'selected' : ''}>${escapeHtml(x)}</option>`).join('')}</select></label>`;
                return `<label>${escapeHtml(f.label)}${req}<input type="text" class="ops-in" id="evF${i}" maxlength="200" value="${escapeHtml(v || '')}"></label>`;
            }).join('');
            gtSheetOpen(e.title, `<div class="ops-form" id="gtEvForm">
                <p class="ops-note">${escapeHtml(mevWhen(e))}${e.place ? ' · ' + escapeHtml(e.place) : ''} · 참가비 ${opsWon(e.fee)}</p>
                ${fields || '<p class="ops-note">추가로 적을 내용은 없어요. 아래 버튼을 누르면 신청됩니다.</p>'}
                <div id="gtEvResult" class="ops-result"></div>
                <button type="button" class="gaa-btn gaa-btn-primary gaa-btn-block" id="gtEvSubmit" onclick="gtEvSubmit('${id}')">${o.mine && o.mine[id] ? '수정 저장' : '신청하기'}</button>
            </div>`);
        }
        async function gtEvSubmit(id) {
            const e = (((state.ops || {}).ev || {}).events || []).find(x => x.id === id); if (!e) return;
            const res = document.getElementById('gtEvResult'); const btn = document.getElementById('gtEvSubmit');
            const data = {};
            (e.form_fields || []).forEach((f, i) => { const el = document.getElementById('evF' + i); if (el) data[f.label] = f.type === 'check' ? el.checked : el.value.trim(); });
            const miss = (e.form_fields || []).find(f => f.required && (data[f.label] === '' || data[f.label] === false));
            if (miss) { res.textContent = `「${miss.label}」 항목을 채워주세요.`; return; }
            btn.disabled = true;
            const out = await _gwAction('mev_apply', { id, form_data: data }, { interactive: true });
            btn.disabled = false;
            if (!out || !out.ok) { res.textContent = opsMsg(out); return; }
            gtSheetClose(); showToast('신청했어요' + (e.fee > 0 ? ' — 참가비 입금은 안내를 확인해주세요' : ''));
            gtOpsReload();
        }
        async function gtEvCancel(id) {
            if (!confirm('이 행사 신청을 취소할까요?')) return;
            const out = await _gwAction('mev_cancel', { id }, { interactive: true });
            if (!out || !out.ok) return showToast(opsMsg(out), 4000);
            showToast('신청을 취소했어요'); gtOpsReload();
        }

        // ── ② 팀 배정(멤버) ──
        function _drCardHTML(l, extra) { return `<div class="ops-vcard"><b>${l.no}번${l.profile_id ? ' · ' + escapeHtml(opsName(l.profile_id)) : ''}</b><span>${l.genre ? escapeHtml(l.genre) : '<i>아직 작성 전</i>'}</span>${l.artists ? `<small>${escapeHtml(l.artists)}</small>` : ''}${extra || ''}</div>`; }
        function gtDraftHTML() {
            const d = state.ops && state.ops.dr;
            if (!d || !d.draft) return '<div class="gt-card" style="text-align:center;color:var(--wds-gray-500);font-size:0.88rem">진행 중인 팀 배정이 없어요</div>';
            const dr = d.draft, me = d.mine, leads = d.leads || [];
            const head = `<div class="gt-card" id="gtDraft"><div class="gt-row"><span class="gt-chip ${dr.status === 'done' ? 'ok' : 'wn'}">${OPS_DRAFT_STEPS[dr.status]}</span>${dr.deadline && dr.status !== 'done' ? `<small style="margin-left:auto;color:var(--wds-gray-500)">${_gtFmtDate(dr.deadline)}까지</small>` : ''}</div><h3 class="ops-h3">${escapeHtml(dr.title)}</h3>`;
            if (dr.status === 'done') {
                const byTeam = (no) => (d.teams || []).filter(t => t.team_no === no).sort((a, b) => TEAM_SESSIONS.indexOf(a.session) - TEAM_SESSIONS.indexOf(b.session));
                const myNo = me ? (me.is_lead ? me.no : me.team_no) : null;
                return head + `<p class="ops-note">팀이 정해졌어요. 팀 목록에도 등록돼 있습니다.</p>${leads.map(l => `<div class="ops-team${myNo === l.no ? ' mine' : ''}"><b>${l.no}번 팀 · ${escapeHtml(l.genre || '')}</b>${(() => { const tm = byTeam(l.no), ld = opsTeamLeader(dr, l.no, tm.map(t => t.profile_id)); return tm.map(t => `<span>${ld === String(t.profile_id) ? '👑 ' : ''}${escapeHtml(t.session)} ${escapeHtml(opsName(t.profile_id))}</span>`).join(''); })()}</div>`).join('')}</div>`;
            }
            if (!me) return head + `<p class="ops-note">이번 배정 대상이 아니에요. 참여하고 싶으면 운영진에게 말씀해주세요.</p></div>`;
            if (dr.status === 'leads') {
                if (me.is_lead) return head + `<p class="ops-note">${me.genre || me.artists ? '마이 › 음악 취향에 적어 둔 내용을 가져왔어요. 확인하고 고쳐서 저장해주세요.' : '보컬 카드를 작성해주세요.'} ${dr.hide_vocal ? '세션 멤버에게는 <b>번호·장르·아티스트만</b> 보이고 이름은 가려집니다.' : ''}</p>
                    <div class="ops-form"><label>하고 싶은 장르<input type="text" class="ops-in" id="drGenre" maxlength="30" value="${escapeHtml(me.genre || '')}" placeholder="예: 모던 록"></label>
                    <label>하고 싶은 아티스트·곡<input type="text" class="ops-in" id="drArtists" maxlength="80" value="${escapeHtml(me.artists || '')}" placeholder="예: 실리카겔, 새소년"></label>
                    <div id="drResult" class="ops-result"></div><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-block" id="drLeadBtn" onclick="gtDraftLeadSave()">저장</button></div></div>`;
                return head + `<p class="ops-note">보컬들이 카드를 작성하고 있어요. 다 모이면 지망을 고를 수 있습니다.</p><div class="ops-vcards">${leads.map(l => _drCardHTML(l)).join('')}</div></div>`;
            }
            if (dr.status === 'picks') {
                if (me.is_lead) return head + `<p class="ops-note">세션 멤버들이 지망을 고르고 있어요. 내 카드는 <b>${me.no}번</b>입니다.</p><div class="ops-vcards">${leads.map(l => _drCardHTML(l)).join('')}</div></div>`;
                const picks = me.picks || [];
                const closed = dr.deadline && opsToday() > String(dr.deadline);
                const sel = (i) => `<label>${i + 1}지망${i === 0 ? ' <em>*</em>' : ''}<select class="ops-in" id="drPick${i}"><option value="">${i === 0 ? '선택' : '없음'}</option>${leads.map(l => `<option value="${l.no}" ${picks[i] === l.no ? 'selected' : ''}>${l.no}번 · ${escapeHtml(l.genre || '')}</option>`).join('')}</select></label>`;
                return head + `<p class="ops-note">내 세션: <b>${escapeHtml(me.session)}</b> · 카드를 보고 1~3지망을 골라주세요.${dr.hide_vocal ? ' 보컬 이름은 배정이 끝난 뒤 공개됩니다.' : ''}</p><div class="ops-vcards">${leads.map(l => _drCardHTML(l)).join('')}</div>
                    ${closed ? '<p class="ops-note">지망 선택이 마감됐어요.</p>' : `<div class="ops-form">${sel(0)}${sel(1)}${sel(2)}<div id="drResult" class="ops-result"></div><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-block" id="drPickBtn" onclick="gtDraftPickSave()">${picks.length ? '지망 수정' : '지망 제출'}</button></div>`}</div>`;
            }
            return head + `<p class="ops-note">운영진이 지망을 보고 팀을 짜고 있어요. 끝나면 여기에 결과가 올라옵니다.</p></div>`;
        }
        async function gtDraftLeadSave() {
            const res = document.getElementById('drResult'); const btn = document.getElementById('drLeadBtn');
            const genre = document.getElementById('drGenre').value.trim(), artists = document.getElementById('drArtists').value.trim();
            if (!genre || !artists) { res.textContent = '장르와 아티스트를 적어주세요.'; return; }
            btn.disabled = true; const out = await _gwAction('tdr_lead', { genre, artists }, { interactive: true }); btn.disabled = false;
            if (!out || !out.ok) { res.textContent = opsMsg(out); return; }
            showToast('보컬 카드를 저장했어요'); gtOpsReload();
        }
        async function gtDraftPickSave() {
            const res = document.getElementById('drResult'); const btn = document.getElementById('drPickBtn');
            const picks = [0, 1, 2].map(i => Number(document.getElementById('drPick' + i).value) || 0).filter(Boolean);
            if (!Number(document.getElementById('drPick0').value)) { res.textContent = '1지망은 꼭 골라주세요.'; return; }
            if (new Set(picks).size !== picks.length) { res.textContent = '같은 카드를 두 번 고를 수 없어요.'; return; }
            btn.disabled = true; const out = await _gwAction('tdr_pick', { picks }, { interactive: true }); btn.disabled = false;
            if (!out || !out.ok) { res.textContent = opsMsg(out); return; }
            showToast('지망을 제출했어요'); gtOpsReload();
        }

        // ── ③ 당일 시간표(멤버) ──
        function _rsRowsHTML(s, myTeams) {
            const teamName = (id) => { const t = (state.teams || []).find(x => String(x.id) === String(id)); return t ? t.name : ''; };
            const fresh = (r) => r.ch && Date.now() - new Date(r.ch).getTime() < 72 * 3600e3;
            return (s.rows || []).map(r => { const mine = r.team_id && myTeams.has(String(r.team_id)); const tn = r.team_id ? teamName(r.team_id) : '';
                const tm = r.team_id ? (((state.teams || []).find(x => String(x.id) === String(r.team_id)) || {}).members || []).map(sl => sl.memberId ? opsName(sl.memberId) : sl.memberName).filter(Boolean).join(' · ') : '';
                return `<div class="ops-rs-row k-${r.kind}${mine ? ' mine' : ''}"><time>${r.t}${r.e ? `<small>~${r.e}</small>` : ''}</time><div><b>${escapeHtml(r.label || tn || OPS_KINDS[r.kind])}</b><span>${OPS_KINDS[r.kind]}${tn && r.label ? ' · ' + escapeHtml(tn) : ''}${r.note ? ' · ' + escapeHtml(r.note) : ''}</span>${tm ? `<span class="tm">${escapeHtml(tm)}</span>` : ''}</div>${mine ? '<em class="me">내 순서</em>' : ''}${fresh(r) ? '<em class="ch">변경</em>' : ''}</div>`; }).join('') || '<p class="ops-note">아직 적힌 일정이 없어요.</p>';
        }
        function gtRunSheetHTML() {
            const sheets = _opsSheets();
            if (!sheets.length) return '<div class="gt-card" style="text-align:center;color:var(--wds-gray-500);font-size:0.88rem">공개된 시간표가 없어요</div>';
            const s = sheets.find(x => x.id === state.opsSheetId) || sheets[0];
            const me = _gtMe(); const myTeams = new Set(_myActiveTeams(me && me.id).map(t => String(t.id)));
            const late = ((state.ops.rs.lates) || []).find(l => l.sheet_id === s.id && me && String(l.profile_id) === String(me.id));
            const d = opsDday(s.event_date);
            return `${sheets.length > 1 ? `<div class="ops-seg">${sheets.map(x => `<button type="button" class="${x.id === s.id ? 'on' : ''}" onclick="state.opsSheetId='${x.id}';renderMypageSubView()">${escapeHtml(x.title)}</button>`).join('')}</div>` : ''}
                <div class="gt-card" id="gtRunSheet"><div class="gt-row"><span class="gt-chip ok">${d === 0 ? '오늘' : 'D-' + d}</span><small style="margin-left:auto;color:var(--wds-gray-500)">${new Date(s.updated_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 수정</small></div>
                <h3 class="ops-h3">${escapeHtml(s.title)}</h3><p class="ops-note">${_gtFmtDate(s.event_date)}${s.place ? ' · ' + escapeHtml(s.place) : ''}</p>
                ${s.note ? `<p class="ops-desc">${escapeHtml(s.note)}</p>` : ''}
                <div class="ops-rs">${_rsRowsHTML(s, myTeams)}</div>
                <div class="ops-acts">${late ? `<span class="ops-late">⏰ 지각 알림 보냄 · ${escapeHtml(late.eta)} 도착 예정</span><button type="button" class="gaa-btn gaa-btn-ghost gaa-btn-sm" onclick="gtLateClear('${s.id}')">취소</button>` : `<button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-sm" id="gtLateBtn" onclick="gtLateSheet('${s.id}')">⏰ 늦어요</button>`}</div></div>`;
        }
        function gtLateSheet(id) {
            gtSheetOpen('늦어요', `<div class="ops-form"><p class="ops-note">운영진에게 알림이 갑니다.</p>
                <label>예상 도착 시간 <em>*</em><input type="text" class="ops-in" id="lateEta" maxlength="20" placeholder="예: 14:20 / 10분 늦음"></label>
                <label>한마디(선택)<input type="text" class="ops-in" id="lateNote" maxlength="80" placeholder="예: 지하철 지연"></label>
                <div id="lateResult" class="ops-result"></div><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-block" id="lateBtn" onclick="gtLateSend('${id}')">알리기</button></div>`);
        }
        async function gtLateSend(id) {
            const res = document.getElementById('lateResult'); const btn = document.getElementById('lateBtn');
            const eta = document.getElementById('lateEta').value.trim(); if (!eta) { res.textContent = '예상 도착 시간을 적어주세요.'; return; }
            btn.disabled = true; const out = await _gwAction('rs_late', { id, eta, note: document.getElementById('lateNote').value.trim() }, { interactive: true }); btn.disabled = false;
            if (!out || !out.ok) { res.textContent = opsMsg(out); return; }
            gtSheetClose(); showToast('운영진에게 알렸어요'); gtOpsReload();
        }
        async function gtLateClear(id) { const out = await _gwAction('rs_late_clear', { id }, { interactive: true }); if (!out || !out.ok) return showToast(opsMsg(out), 4000); showToast('지각 알림을 취소했어요'); gtOpsReload(); }

        // ══════════ 관리자 › 「🎉 행사·팀 배정」(세션장 이상) ══════════
        async function renderAdminOpsmSection(container) {
            if (!canApproveRes()) { container.innerHTML = '<p class="ops-note">세션장 이상만 볼 수 있습니다.</p>'; return; }
            if (!state.ops) await gtOpsLoad();
            if (!document.body.contains(container) || state.adminTab !== 'opsm') return;
            const tab = state.opsAdminTab || 'ev';
            const o = state.ops || {};
            const missing = !o.ev && !o.dr && !o.rs;
            const body = missing ? `<p class="ops-note" id="opsMissing">기능을 쓰려면 Supabase SQL Editor 에서 <b>20261230_member_ops.sql</b> 을 한 번 실행해주세요.</p>` : (tab === 'ev' ? opsAdminEvHTML() : tab === 'draft' ? opsAdminDraftHTML() : opsAdminSheetHTML());
            container.innerHTML = `<div id="opsAdmin"><div class="ops-seg">${[['ev', '🎉 행사 신청'], ['draft', '🎸 팀 배정'], ['sheet', '🗓️ 당일 시간표']].map(([k, l]) => `<button type="button" class="${tab === k ? 'on' : ''}" data-k="${k}" onclick="state.opsAdminTab='${k}';state.opsEdit=null;renderAdminOpsmSection(this.closest('#opsAdmin').parentNode)">${l}</button>`).join('')}</div>${body}</div>`;
        }
        const _opsRe = () => { const c = document.getElementById('opsAdmin'); if (c) renderAdminOpsmSection(c.parentNode); };

        // 행사(운영)
        function _evFieldRowsHTML() {
            return (state.opsEvFields || []).map((f, i) => `<div class="ops-q"><input type="text" class="ops-in" placeholder="질문 (예: 차량 지원 가능?)" maxlength="40" value="${escapeHtml(f.label || '')}" oninput="state.opsEvFields[${i}].label=this.value">
                <select class="ops-in" onchange="state.opsEvFields[${i}].type=this.value;document.getElementById('evQList').innerHTML=_evFieldRowsHTML()"><option value="text" ${f.type === 'text' ? 'selected' : ''}>글자 입력</option><option value="select" ${f.type === 'select' ? 'selected' : ''}>선택지</option><option value="check" ${f.type === 'check' ? 'selected' : ''}>체크</option></select>
                ${f.type === 'select' ? `<input type="text" class="ops-in wide" placeholder="선택지를 쉼표로 (예: 가능, 불가)" value="${escapeHtml((f.options || []).join(', '))}" oninput="state.opsEvFields[${i}].options=this.value.split(',').map(x=>x.trim()).filter(Boolean)">` : ''}
                <label class="ops-check"><input type="checkbox" ${f.required ? 'checked' : ''} onchange="state.opsEvFields[${i}].required=this.checked"> <span>필수</span></label>
                <button type="button" class="gaa-btn gaa-btn-ghost-danger gaa-btn-xs" onclick="state.opsEvFields.splice(${i},1);document.getElementById('evQList').innerHTML=_evFieldRowsHTML()">삭제</button></div>`).join('');
        }
        function opsAdminEvHTML() {
            const o = state.ops.ev || { events: [], counts: {}, apps: [] };
            const ed = state.opsEdit && state.opsEdit.kind === 'ev' ? state.opsEdit : null;
            if (ed) {
                const e = ed.id ? o.events.find(x => x.id === ed.id) || {} : {};
                return `<div class="ops-form" id="evForm"><h3 class="ops-h3">${ed.id ? '행사 수정' : '새 행사'}</h3>
                    <label>행사 이름 <em>*</em><input type="text" class="ops-in" id="evTitle" maxlength="60" value="${escapeHtml(e.title || '')}" placeholder="예: 2027 겨울 MT"></label>
                    <div class="ops-grid"><label>날짜<input type="date" class="ops-in" id="evDate" value="${e.event_date || ''}"></label><label>시간<input type="text" class="ops-in" id="evTime" maxlength="30" value="${escapeHtml(e.time_text || '')}" placeholder="예: 14:00 집합"></label>
                    <label>장소<input type="text" class="ops-in" id="evPlace" maxlength="60" value="${escapeHtml(e.place || '')}"></label><label>참가비(원)<input type="text" inputmode="numeric" class="ops-in" id="evFee" value="${e.fee || ''}" placeholder="0 = 무료"></label>
                    <label>신청 마감일<input type="date" class="ops-in" id="evDeadline" value="${e.deadline || ''}"></label><label>정원(명)<input type="text" inputmode="numeric" class="ops-in" id="evCap" value="${e.capacity || ''}" placeholder="비우면 제한 없음"></label></div>
                    <label>안내<textarea class="ops-in" id="evDescr" rows="4" maxlength="1000" placeholder="일정·준비물·입금 계좌 등">${escapeHtml(e.descr || '')}</textarea></label>
                    <div class="ops-sub">신청 때 받을 질문</div><div id="evQList">${_evFieldRowsHTML()}</div>
                    <button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-sm" onclick="state.opsEvFields.push({label:'',type:'text',required:false});document.getElementById('evQList').innerHTML=_evFieldRowsHTML()">+ 질문</button>
                    <div id="evResult" class="ops-result"></div>
                    <div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" id="evSaveBtn" onclick="opsEvSave()">저장</button><button type="button" class="gaa-btn gaa-btn-ghost gaa-btn-sm" onclick="state.opsEdit=null;_opsRe()">취소</button></div></div>`;
            }
            const view = state.opsEdit && state.opsEdit.kind === 'evapps' ? state.opsEdit.id : null;
            return `<div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" id="evNewBtn" onclick="state.opsEvFields=[];state.opsEdit={kind:'ev'};_opsRe()">+ 새 행사</button></div>
                ${o.events.length ? o.events.map(e => { const cnt = (o.counts || {})[e.id] || 0; const closed = mevClosed(e);
                    return `<div class="ops-item" data-id="${e.id}"><div class="gt-row"><b>${escapeHtml(e.title)}</b><span class="status-badge sm ${closed ? 'status-neutral' : 'status-approved'}">${closed ? '마감' : '신청 받는 중'}</span></div>
                    <small>${escapeHtml(mevWhen(e))} · 참가비 ${opsWon(e.fee)} · 신청 ${cnt}명${e.capacity ? '/' + e.capacity : ''}${e.deadline ? ` · ${_gtFmtDate(e.deadline)} 마감` : ''}</small>
                    <div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-xs" onclick="state.opsEdit=${view === e.id ? 'null' : `{kind:'evapps',id:'${e.id}'}`};_opsRe()">신청자 ${cnt}</button>
                    <button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-xs" onclick="opsEvEdit('${e.id}')">수정</button>
                    <button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-xs" onclick="opsEvToggle('${e.id}')">${e.status === 'open' ? '신청 마감' : '다시 열기'}</button>
                    <button type="button" class="gaa-btn gaa-btn-ghost-danger gaa-btn-xs" onclick="opsEvDelete('${e.id}')">삭제</button></div>
                    ${view === e.id ? opsEvAppsHTML(e) : ''}</div>`; }).join('') : '<p class="ops-note">아직 만든 행사가 없습니다.</p>'}`;
        }
        function _opsTargets() { return (state.cachedMembers || []).filter(m => m.member_type !== 'band' && !isHiddenMember(m)); }
        function opsEvAppsHTML(e) {
            const apps = ((state.ops.ev.apps) || []).filter(a => a.event_id === e.id).sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
            const ids = new Set(apps.map(a => String(a.profile_id)));
            const none = _opsTargets().filter(m => !ids.has(String(m.id)));
            const fields = e.form_fields || [];
            const paid = apps.filter(a => a.paid_at).length;
            return `<div class="ops-apps" id="evApps"><div class="ops-sub">신청 ${apps.length}명${e.fee > 0 ? ` · 입금 확인 ${paid}명 · 합계 ${opsWon(paid * e.fee)}` : ''}</div>
                ${apps.map(a => `<div class="ops-app"><b>${escapeHtml(opsName(a.profile_id))}</b><span>${fields.map(f => { const v = (a.form_data || {})[f.label]; return v === '' || v === false || v == null ? '' : `${escapeHtml(f.label)}: ${v === true ? '예' : escapeHtml(String(v))}`; }).filter(Boolean).join(' · ')}</span>${e.fee > 0 ? `<button type="button" class="gaa-btn gaa-btn-xs ${a.paid_at ? 'gaa-btn-secondary' : 'gaa-btn-primary'}" onclick="opsEvPaid('${e.id}','${a.profile_id}',${a.paid_at ? 'false' : 'true'})">${a.paid_at ? '✓ 입금 확인됨' : '입금 확인'}</button>` : ''}</div>`).join('') || '<p class="ops-note">아직 신청이 없습니다.</p>'}
                <div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-xs" onclick="opsEvCsv('${e.id}')">명단 파일 받기</button>
                <button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-xs" onclick="gaaCopySheet(${JSON.stringify(none.map(m => m.name).join(', ')).replace(/"/g, '&quot;')}, '미신청 ${none.length}명')">미신청 ${none.length}명 이름 복사</button></div></div>`;
        }
        function opsEvEdit(id) { const e = state.ops.ev.events.find(x => x.id === id); if (!e) return; state.opsEvFields = JSON.parse(JSON.stringify(e.form_fields || [])); state.opsEdit = { kind: 'ev', id }; _opsRe(); }
        async function opsEvSave() {
            const res = document.getElementById('evResult'); const btn = document.getElementById('evSaveBtn'); const v = (id) => document.getElementById(id).value.trim();
            const ed = state.opsEdit || {}; const old = ed.id ? state.ops.ev.events.find(x => x.id === ed.id) : null;
            if (!v('evTitle')) { res.textContent = '행사 이름을 적어주세요.'; return; }
            const bad = (state.opsEvFields || []).find(f => !String(f.label || '').trim() || (f.type === 'select' && !(f.options || []).length));
            if (bad) { res.textContent = '질문 이름(선택지 질문은 선택지도)을 채우거나 빈 질문을 삭제해주세요.'; return; }
            btn.disabled = true;
            const out = await _gwAction('mev_save', { id: ed.id, title: v('evTitle'), event_date: v('evDate'), time_text: v('evTime'), place: v('evPlace'), fee: v('evFee').replace(/\D/g, ''), deadline: v('evDeadline'), capacity: v('evCap').replace(/\D/g, ''), descr: v('evDescr'), form_fields: state.opsEvFields, status: old ? old.status : 'open' }, { interactive: true });
            btn.disabled = false;
            if (!out || !out.ok) { res.textContent = opsMsg(out); return; }
            state.opsEdit = null; showToast('저장했습니다');
            if (!ed.id && confirm('멤버들에게 「새 행사 신청」 푸시 알림을 보낼까요?\n(알림을 켠 멤버에게만 갑니다)')) _memberPush('event', { title: v('evTitle') });
            await gtOpsLoad(); _opsRe();
        }
        async function opsEvToggle(id) { const e = state.ops.ev.events.find(x => x.id === id); if (!e) return; const out = await _gwAction('mev_save', { ...e, status: e.status === 'open' ? 'closed' : 'open' }, { interactive: true }); if (!out || !out.ok) return showToast(opsMsg(out), 4000); await gtOpsLoad(); _opsRe(); }
        async function opsEvDelete(id) { if (!confirm('이 행사와 신청 명단을 모두 삭제할까요? 되돌릴 수 없습니다.')) return; const out = await _gwAction('mev_delete', { id }, { interactive: true }); if (!out || !out.ok) return showToast(opsMsg(out), 4000); state.opsEdit = null; await gtOpsLoad(); _opsRe(); }
        async function opsEvPaid(id, pid, paid) { const out = await _gwAction('mev_paid', { id, profile_id: pid, paid }, { interactive: true }); if (!out || !out.ok) return showToast(opsMsg(out), 4000); await gtOpsLoad(); _opsRe(); }
        function opsEvCsv(id) {
            const e = state.ops.ev.events.find(x => x.id === id); if (!e) return; const fields = e.form_fields || [];
            const q = (s) => `"${String(s == null ? '' : s).replace(/"/g, '""')}"`;
            const rows = [['이름', ...fields.map(f => f.label), '입금 확인', '신청 시각'].map(q).join(',')];
            (state.ops.ev.apps || []).filter(a => a.event_id === id).forEach(a => rows.push([opsName(a.profile_id), ...fields.map(f => { const x = (a.form_data || {})[f.label]; return x === true ? '예' : x === false ? '' : x; }), a.paid_at ? '확인' : '', new Date(a.created_at).toLocaleString('ko-KR')].map(q).join(',')));
            const url = URL.createObjectURL(new Blob(['\ufeff' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
            const a = document.createElement('a'); a.href = url; a.download = `${e.title}-신청명단.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
        }

        // 팀 배정(운영)
        const DR_PER_TEAM = { '기타': 2 }; // 그 밖의 세션은 팀당 1명
        function _drRosterDefault() {
            const a = state.activity; const rows = (a && (a.rows || a.board)) || [];
            const reg = rows.filter(r => r.category === 'regular' && TEAM_SESSIONS.includes(r.session) && (state.cachedMembers || []).some(m => String(m.id) === String(r.profile_id)));
            if (reg.length) return { src: `${a.term.title} 배치표의 정기 멤버`, list: reg.map(r => ({ profile_id: String(r.profile_id), session: r.session })) };
            return { src: '승인된 멤버 전체(메인 세션 기준)', list: _opsTargets().map(m => ({ profile_id: String(m.id), session: _teamSessionOf(m) })).filter(x => TEAM_SESSIONS.includes(x.session)) };
        }
        function _drRosterHTML() {
            const r = state.opsRoster || [];
            return TEAM_SESSIONS.map(s => { const l = r.filter(x => x.session === s); return `<div class="ops-ros"><b>${s} ${l.filter(x => !x.off).length}</b>${l.map(x => `<button type="button" class="ops-pill${x.off ? ' off' : ''}" onclick="opsRosterToggle('${x.profile_id}')">${escapeHtml(opsName(x.profile_id))}</button>`).join('')}</div>`; }).join('');
        }
        function opsRosterToggle(pid) { const x = (state.opsRoster || []).find(r => r.profile_id === pid); if (x) x.off = !x.off; const el = document.getElementById('drRoster'); if (el) el.innerHTML = _drRosterHTML(); }
        // 지망 순서대로 채운다(1지망 → 2지망 → 3지망). 자리가 없으면 남겨 둔다(운영진이 협의해 직접 배정).
        function opsDraftAuto(members) {
            const leads = members.filter(m => m.is_lead).map(m => m.no);
            const room = {}; leads.forEach(no => { room[no] = {}; });
            const cap = (s) => DR_PER_TEAM[s] || 1;
            members.filter(m => !m.is_lead && m.team_no).forEach(m => { if (room[m.team_no]) room[m.team_no][m.session] = (room[m.team_no][m.session] || 0) + 1; });
            const free = members.filter(m => !m.is_lead && !m.team_no).sort(() => Math.random() - 0.5);
            const out = [];
            for (let rank = 0; rank < 3; rank++) for (const m of free) {
                if (m._done) continue; const no = (m.picks || [])[rank]; if (!no || !room[no]) continue;
                if ((room[no][m.session] || 0) >= cap(m.session)) continue;
                room[no][m.session] = (room[no][m.session] || 0) + 1; m._done = true; out.push({ profile_id: m.profile_id, team_no: no });
            }
            free.forEach(m => { delete m._done; });
            return out;
        }
        function opsAdminDraftHTML() {
            const d = state.ops.dr || {}; const dr = d.draft; const ms = d.members || [];
            if (state.opsEdit && state.opsEdit.kind === 'drnew') {
                const def = _drRosterDefault(); if (!state.opsRoster) state.opsRoster = def.list.map(x => ({ ...x }));
                return `<div class="ops-form" id="drForm"><h3 class="ops-h3">새 팀 배정</h3>
                    <label>이름 <em>*</em><input type="text" class="ops-in" id="drTitle" maxlength="40" placeholder="예: 2027 상반기 1차 정기합주"></label>
                    <label>지망 마감일<input type="date" class="ops-in" id="drDeadline"></label>
                    <label class="ops-check"><input type="checkbox" id="drHide" checked> <span>보컬 이름 가리기 (세션 멤버는 번호·장르·아티스트만 보고 고름)</span></label>
                    <div class="ops-sub">대상 멤버 — ${escapeHtml(def.src)} · 누르면 빼기/넣기</div><div id="drRoster">${_drRosterHTML()}</div>
                    <p class="ops-note">보컬 한 명이 팀 하나가 됩니다. 보컬 카드는 각자 마이 › 음악 취향에 적어 둔 장르·아티스트로 미리 채워지고, 보컬이 고칠 수 있습니다.</p><div id="drResult" class="ops-result"></div>
                    <div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" id="drStartBtn" onclick="opsDraftCreate()">시작 · 보컬 카드 받기</button><button type="button" class="gaa-btn gaa-btn-ghost gaa-btn-sm" onclick="state.opsEdit=null;state.opsRoster=null;_opsRe()">취소</button></div></div>`;
            }
            const newBtn = `<div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" id="drNewBtn" onclick="state.opsRoster=null;state.opsEdit={kind:'drnew'};_opsRe()">+ 새 팀 배정</button></div>`;
            if (!dr) return newBtn + '<p class="ops-note">진행 중인 팀 배정이 없습니다. 보컬이 장르·아티스트 카드를 쓰고 → 세션 멤버가 1~3지망을 고르고 → 운영진이 배정하는 순서로 진행됩니다.</p>';
            const leads = ms.filter(m => m.is_lead).sort((a, b) => a.no - b.no); const sess = ms.filter(m => !m.is_lead);
            const steps = `<div class="ops-steps">${Object.entries(OPS_DRAFT_STEPS).map(([k, l], i) => `<span class="${k === dr.status ? 'on' : ''}">${i + 1}. ${l}</span>`).join('')}</div>`;
            const head = `<div class="ops-item" id="drAdmin"><div class="gt-row"><b>${escapeHtml(dr.title)}</b></div><small>${dr.deadline ? _gtFmtDate(dr.deadline) + ' 마감 · ' : ''}보컬 ${leads.length}명 · 세션 ${sess.length}명${dr.hide_vocal ? ' · 보컬 이름 가림' : ''}</small>${steps}`;
            const del = `<button type="button" class="gaa-btn gaa-btn-ghost-danger gaa-btn-xs" onclick="opsDraftDelete()">배정 삭제</button>`;
            const copy = (list, title) => `gaaCopySheet(${JSON.stringify(list.map(m => opsName(m.profile_id)).join(', ')).replace(/"/g, '&quot;')}, '${title}')`;
            if (dr.status === 'leads') {
                const todo = leads.filter(l => !(l.genre && l.artists));
                return head + `<div class="ops-vcards">${leads.map(l => _drCardHTML(l)).join('')}</div><p class="ops-note">작성 ${leads.length - todo.length}/${leads.length}</p>
                    <div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" id="drNextBtn" onclick="opsDraftStatus('picks')">지망 받기 시작</button>${todo.length ? `<button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-xs" onclick="${copy(todo, '미작성 보컬')}">미작성 ${todo.length}명 이름 복사</button>` : ''}${del}</div></div>`;
            }
            if (dr.status === 'picks') {
                const todo = sess.filter(m => !(m.picks || []).length);
                return head + `<p class="ops-note">지망 제출 ${sess.length - todo.length}/${sess.length}</p><div class="ops-vcards">${leads.map(l => _drCardHTML(l, `<small>1지망 ${sess.filter(m => (m.picks || [])[0] === l.no).length}명</small>`)).join('')}</div>
                    <div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" id="drNextBtn" onclick="opsDraftStatus('assign')">지망 마감 · 배정하기</button>${todo.length ? `<button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-xs" onclick="${copy(todo, '미제출')}">미제출 ${todo.length}명 이름 복사</button>` : ''}<button type="button" class="gaa-btn gaa-btn-ghost gaa-btn-xs" onclick="opsDraftStatus('leads')">‹ 이전 단계</button>${del}</div></div>`;
            }
            const pk = (m) => (m.picks || []).length ? (m.picks || []).join('→') : '지망 없음';
            const chip = (m, ld) => `<button type="button" class="ops-pill${m.team_no && (m.picks || [])[0] !== m.team_no ? ' alt' : ''}" title="지망 ${pk(m)}" onclick="${dr.status === 'done' ? '' : `opsDraftMove('${m.profile_id}')`}">${ld && String(m.profile_id) === ld ? '👑 ' : ''}${escapeHtml(m.session)} ${escapeHtml(opsName(m.profile_id))}<small>${pk(m)}</small></button>`;
            const board = leads.map(l => { const mine = sess.filter(m => m.team_no === l.no).sort((a, b) => TEAM_SESSIONS.indexOf(a.session) - TEAM_SESSIONS.indexOf(b.session));
                const lack = TEAM_SESSIONS.filter(s => s !== '보컬' && !mine.some(m => m.session === s));
                const all = [l, ...mine], ld = opsTeamLeader(dr, l.no, all.map(m => m.profile_id));
                const picked = dr.leaders && dr.leaders[l.no] && all.some(m => String(m.profile_id) === String(dr.leaders[l.no])) ? String(dr.leaders[l.no]) : '';
                const ldSel = dr.status === 'done' ? '' : `<label class="ops-leader">팀장<select class="ops-in" data-team="${l.no}" onchange="opsDraftLeader(${l.no}, this.value)"><option value="">자동 (세션장)</option>${all.map(m => `<option value="${m.profile_id}" ${picked === String(m.profile_id) ? 'selected' : ''}>${escapeHtml(m.is_lead ? '보컬' : m.session)} ${escapeHtml(opsName(m.profile_id))}</option>`).join('')}</select></label>`;
                return `<div class="ops-team"><b>${l.no}번 · ${ld === String(l.profile_id) ? '👑 ' : ''}보컬 ${escapeHtml(opsName(l.profile_id))} · ${escapeHtml(l.genre || '')}</b>${mine.map(m => chip(m, ld)).join('')}${lack.length ? `<small class="lack">빈 자리: ${lack.join(', ')}</small>` : ''}${!ld ? '<small class="lack nochief">팀장 없음 — 세션장이 없어요. 아래에서 지정하거나 팀장 없이 등록됩니다</small>' : ''}${ldSel}</div>`; }).join('');
            const left = sess.filter(m => !m.team_no);
            if (dr.status === 'done') return newBtn + head + board + `<p class="ops-note">배정이 끝나 멤버들에게 공개됐습니다.</p><div class="ops-acts">${del}</div></div>`;
            return head + `<p class="ops-note">이름을 누르면 팀을 옮길 수 있어요. 노란 테두리 = 1지망이 아닌 팀 · 👑 = 팀장(기본은 그 팀의 세션장, 팀마다 「팀장」 칸에서 바꿀 수 있어요).</p>${board}
                <div class="ops-team left" id="drLeft"><b>미배정 ${left.length}명</b>${left.map(chip).join('') || '<small>없음</small>'}</div>
                <div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-sm" id="drAutoBtn" onclick="opsDraftAutoRun()">지망대로 자동 배정</button><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" id="drFinishBtn" onclick="opsDraftFinish()">확정 · 팀 등록</button>
                <button type="button" class="gaa-btn gaa-btn-ghost gaa-btn-xs" onclick="opsDraftStatus('picks')">‹ 이전 단계</button>${del}</div></div>`;
        }
        async function opsDraftCreate() {
            const res = document.getElementById('drResult'); const btn = document.getElementById('drStartBtn');
            const title = document.getElementById('drTitle').value.trim(); if (!title) { res.textContent = '이름을 적어주세요.'; return; }
            const roster = (state.opsRoster || []).filter(x => !x.off).map(x => ({ profile_id: x.profile_id, session: x.session }));
            btn.disabled = true; const out = await _gwAction('tdr_save', { title, deadline: document.getElementById('drDeadline').value, hide_vocal: document.getElementById('drHide').checked, roster }, { interactive: true }); btn.disabled = false;
            if (!out || !out.ok) { res.textContent = opsMsg(out); return; }
            state.opsEdit = null; state.opsRoster = null; showToast('팀 배정을 시작했습니다 — 보컬들에게 카드 작성을 안내해주세요', 4000); await gtOpsLoad(); _opsRe();
        }
        async function opsDraftStatus(status) {
            const dr = state.ops.dr.draft;
            const out = await _gwAction('tdr_status', { draft_id: dr.id, status }, { interactive: true }); if (!out || !out.ok) return showToast(opsMsg(out), 4000);
            if (status === 'picks' && confirm('세션 멤버들에게 「팀 지망 선택」 푸시 알림을 보낼까요?\n(알림을 켠 멤버에게만 갑니다)')) _memberPush('draft', { title: dr.title });
            await gtOpsLoad(); _opsRe();
        }
        async function opsDraftAutoRun() {
            const d = state.ops.dr; const items = opsDraftAuto(JSON.parse(JSON.stringify(d.members || [])));
            if (!items.length) return showToast('지망대로 넣을 수 있는 자리가 더 없어요 — 남은 사람은 직접 배정해주세요', 4000);
            const out = await _gwAction('tdr_assign', { draft_id: d.draft.id, items }, { interactive: true }); if (!out || !out.ok) return showToast(opsMsg(out), 4000);
            showToast(`${items.length}명을 배정했습니다`); await gtOpsLoad(); _opsRe();
        }
        function opsDraftMove(pid) {
            const d = state.ops.dr; const m = (d.members || []).find(x => String(x.profile_id) === String(pid)); if (!m) return;
            const leads = d.members.filter(x => x.is_lead).sort((a, b) => a.no - b.no);
            gtSheetOpen(`${opsName(pid)} · ${m.session}`, `<div class="ops-form" id="drMove"><p class="ops-note">지망: ${(m.picks || []).length ? m.picks.map((n, i) => `${i + 1}지망 ${n}번`).join(' · ') : '제출 안 함'}</p>
                <label>팀<select class="ops-in" id="drMoveSel"><option value="">미배정</option>${leads.map(l => `<option value="${l.no}" ${m.team_no === l.no ? 'selected' : ''}>${l.no}번 · ${escapeHtml(opsName(l.profile_id))} · ${escapeHtml(l.genre || '')}</option>`).join('')}</select></label>
                <button type="button" class="gaa-btn gaa-btn-primary gaa-btn-block" id="drMoveBtn" onclick="opsDraftMoveSave('${pid}')">저장</button></div>`);
        }
        async function opsDraftMoveSave(pid) {
            const v = document.getElementById('drMoveSel').value;
            const out = await _gwAction('tdr_assign', { draft_id: state.ops.dr.draft.id, items: [{ profile_id: pid, team_no: v ? Number(v) : null }] }, { interactive: true });
            if (!out || !out.ok) return showToast(opsMsg(out), 4000);
            gtSheetClose(); await gtOpsLoad(); _opsRe();
        }
        async function opsDraftLeader(no, pid) {
            const out = await _gwAction('tdr_leader', { draft_id: state.ops.dr.draft.id, team_no: no, profile_id: pid || '' }, { interactive: true });
            if (!out || !out.ok) { showToast(opsMsg(out), 5000); return _opsRe(); }
            state.ops.dr.draft.leaders = out.leaders || {}; _opsRe();
            showToast(pid ? `${no}번 팀장: ${opsName(pid)}` : `${no}번 팀장: 자동(세션장)`);
        }
        async function opsDraftFinish() {
            const d = state.ops.dr; const left = (d.members || []).filter(m => !m.is_lead && !m.team_no).length;
            if (!confirm(`배정을 확정할까요?\n\n· 팀 목록에 팀 ${d.members.filter(m => m.is_lead).length}개가 새로 등록됩니다(팀장 = 지정한 사람, 안 정했으면 그 팀의 세션장, 없으면 팀장 없이).\n· 멤버 전체에게 결과와 보컬 이름이 공개됩니다.${left ? `\n· 미배정 ${left}명은 팀 없이 남습니다.` : ''}\n\n확정한 뒤에는 여기서 고칠 수 없고, 팀 목록에서 직접 수정합니다.`)) return;
            const btn = document.getElementById('drFinishBtn'); if (btn) btn.disabled = true;
            const out = await _gwAction('tdr_finish', { draft_id: d.draft.id }, { interactive: true });
            if (!out || !out.ok) { if (btn) btn.disabled = false; return showToast(opsMsg(out), 5000); }
            showToast(`확정했습니다 — 팀 ${out.teams_created || 0}개 등록`, 4000);
            try { if (typeof fetchTeams === 'function') await fetchTeams(); } catch (_) {}
            await gtOpsLoad(); _opsRe();
        }
        async function opsDraftDelete() {
            if (!confirm('이 팀 배정(카드·지망·배정 내용)을 삭제할까요? 이미 팀 목록에 등록된 팀은 그대로 남습니다.')) return;
            const out = await _gwAction('tdr_delete', { draft_id: state.ops.dr.draft.id }, { interactive: true }); if (!out || !out.ok) return showToast(opsMsg(out), 4000);
            await gtOpsLoad(); _opsRe();
        }

        // 당일 시간표(운영)
        function _rsEditRowsHTML() {
            const teams = (state.teams || []).filter(t => !isPastTeam(t));
            return (state.opsRsRows || []).map((r, i) => `<div class="ops-q rs"><input type="time" class="ops-in" value="${r.t || ''}" onchange="state.opsRsRows[${i}].t=this.value" aria-label="시작"><input type="time" class="ops-in" value="${r.e || ''}" onchange="state.opsRsRows[${i}].e=this.value" aria-label="끝">
                <select class="ops-in" onchange="state.opsRsRows[${i}].kind=this.value">${Object.entries(OPS_KINDS).map(([k, l]) => `<option value="${k}" ${r.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
                <select class="ops-in" onchange="state.opsRsRows[${i}].team_id=this.value"><option value="">팀 없음</option>${teams.map(t => `<option value="${t.id}" ${String(r.team_id) === String(t.id) ? 'selected' : ''}>${escapeHtml(t.name)}</option>`).join('')}</select>
                <input type="text" class="ops-in wide" maxlength="40" placeholder="내용 (예: 전체 집합, 1부 공연)" value="${escapeHtml(r.label || '')}" oninput="state.opsRsRows[${i}].label=this.value">
                <input type="text" class="ops-in wide" maxlength="80" placeholder="메모 (선택)" value="${escapeHtml(r.note || '')}" oninput="state.opsRsRows[${i}].note=this.value">
                <button type="button" class="gaa-btn gaa-btn-ghost-danger gaa-btn-xs" onclick="state.opsRsRows.splice(${i},1);document.getElementById('rsRows').innerHTML=_rsEditRowsHTML()">삭제</button></div>`).join('');
        }
        function opsAdminSheetHTML() {
            const o = state.ops.rs || { sheets: [], lates: [] };
            const ed = state.opsEdit && state.opsEdit.kind === 'rs' ? state.opsEdit : null;
            if (ed) {
                const s = ed.id ? o.sheets.find(x => x.id === ed.id) || {} : {};
                return `<div class="ops-form" id="rsForm"><h3 class="ops-h3">${ed.id ? '시간표 수정' : '새 시간표'}</h3>
                    <label>이름 <em>*</em><input type="text" class="ops-in" id="rsTitle" maxlength="60" value="${escapeHtml(s.title || '')}" placeholder="예: 3월 정기공연"></label>
                    <div class="ops-grid"><label>날짜 <em>*</em><input type="date" class="ops-in" id="rsDate" value="${s.event_date || ''}"></label><label>장소<input type="text" class="ops-in" id="rsPlace" maxlength="60" value="${escapeHtml(s.place || '')}"></label></div>
                    <label>공지(준비물·주의사항)<textarea class="ops-in" id="rsNote" rows="3" maxlength="500">${escapeHtml(s.note || '')}</textarea></label>
                    <div class="ops-sub">일정 — 시작 · 끝 · 종류 · 팀 · 내용</div><div id="rsRows">${_rsEditRowsHTML()}</div>
                    <button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-sm" id="rsFromTeams" onclick="opsRsFromTeams()">팀 목록에서 가져오기</button>
                    <button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-sm" id="rsAddRow" onclick="state.opsRsRows.push({t:'',e:'',kind:'rehearsal',label:'',team_id:'',note:''});document.getElementById('rsRows').innerHTML=_rsEditRowsHTML()">+ 줄 추가</button>
                    <p class="ops-note">공개한 뒤 고친 줄에는 멤버 화면에 「변경」 표시가 3일 동안 붙습니다. 팀을 고르면 그 팀 멤버에게 「내 순서」로 강조됩니다.</p>
                    <div id="rsResult" class="ops-result"></div>
                    <div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" id="rsPubBtn" onclick="opsRsSave('published')">${s.status === 'published' ? '저장' : '저장 · 멤버에게 공개'}</button>${s.status === 'published' ? '' : '<button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-sm" id="rsDraftBtn" onclick="opsRsSave(\'draft\')">임시 저장</button>'}<button type="button" class="gaa-btn gaa-btn-ghost gaa-btn-sm" onclick="state.opsEdit=null;_opsRe()">취소</button></div></div>`;
            }
            return `<div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-primary gaa-btn-sm" id="rsNewBtn" onclick="state.opsRsRows=[{t:'',e:'',kind:'gather',label:'전체 집합',team_id:'',note:''}];state.opsEdit={kind:'rs'};_opsRe()">+ 새 시간표</button></div>
                ${o.sheets.length ? o.sheets.map(s => { const lates = (o.lates || []).filter(l => l.sheet_id === s.id);
                    return `<div class="ops-item" data-id="${s.id}"><div class="gt-row"><b>${escapeHtml(s.title)}</b><span class="status-badge sm ${s.status === 'published' ? 'status-approved' : 'status-pending'}">${s.status === 'published' ? '공개됨' : '임시 저장'}</span></div>
                    <small>${_gtFmtDate(s.event_date)}${s.place ? ' · ' + escapeHtml(s.place) : ''} · ${(s.rows || []).length}줄</small>
                    ${lates.length ? `<div class="ops-lates">${lates.map(l => `<span>⏰ ${escapeHtml(opsName(l.profile_id))} · ${escapeHtml(l.eta)}${l.note ? ' · ' + escapeHtml(l.note) : ''}</span>`).join('')}</div>` : ''}
                    <div class="ops-acts"><button type="button" class="gaa-btn gaa-btn-secondary gaa-btn-xs" onclick="opsRsEdit('${s.id}')">수정</button><button type="button" class="gaa-btn gaa-btn-ghost-danger gaa-btn-xs" onclick="opsRsDelete('${s.id}')">삭제</button></div></div>`; }).join('') : '<p class="ops-note">아직 만든 시간표가 없습니다. 공연·행사 당일의 집합·리허설·공연 순서를 한 화면에 올리면 멤버 홈에 일주일 전부터 뜹니다.</p>'}`;
        }
        // 팀 목록의 진행 중 팀을 공연 줄로(팀 이름은 팀 칸, 연습곡은 메모) — 이미 줄이 있는 팀은 건너뛴다. 시각은 운영진이 채운다.
        function opsRsFromTeams() {
            const teams = (state.teams || []).filter(t => !isPastTeam(t));
            if (!teams.length) return showToast('팀 목록에 진행 중인 팀이 없어요');
            const have = new Set((state.opsRsRows || []).filter(r => r.kind === 'show').map(r => String(r.team_id)));
            const add = teams.filter(t => !have.has(String(t.id))).map(t => ({ t: '', e: '', kind: 'show', label: '', team_id: String(t.id),
                note: (Array.isArray(t.songs) ? t.songs : []).map(sg => (sg && (sg.title || sg.name)) || sg).filter(x => typeof x === 'string' && x).join(', ').slice(0, 80) }));
            if (!add.length) return showToast('모든 팀이 이미 들어 있어요');
            state.opsRsRows = (state.opsRsRows || []).concat(add);
            document.getElementById('rsRows').innerHTML = _rsEditRowsHTML();
            showToast(`${add.length}팀을 공연 줄로 넣었어요 — 시각을 채워주세요`, 3500);
        }
        function opsRsEdit(id) { const s = state.ops.rs.sheets.find(x => x.id === id); if (!s) return; state.opsRsRows = JSON.parse(JSON.stringify(s.rows || [])); state.opsEdit = { kind: 'rs', id }; _opsRe(); }
        async function opsRsSave(status) {
            const res = document.getElementById('rsResult'); const v = (id) => document.getElementById(id).value.trim(); const ed = state.opsEdit || {};
            if (!v('rsTitle') || !v('rsDate')) { res.textContent = '이름과 날짜를 적어주세요.'; return; }
            if ((state.opsRsRows || []).some(r => !r.t)) { res.textContent = '시작 시각이 빈 줄이 있어요. 채우거나 삭제해주세요.'; return; }
            const btn = document.getElementById('rsPubBtn'); btn.disabled = true;
            const out = await _gwAction('rs_save', { id: ed.id, title: v('rsTitle'), event_date: v('rsDate'), place: v('rsPlace'), note: v('rsNote'), rows: state.opsRsRows, status }, { interactive: true });
            btn.disabled = false;
            if (!out || !out.ok) { res.textContent = opsMsg(out); return; }
            state.opsEdit = null; showToast(status === 'published' ? '저장 · 공개했습니다' : '임시 저장했습니다');
            if (status === 'published' && (out.first_publish || out.changed > 0) && confirm(out.first_publish ? '멤버들에게 「당일 시간표」 푸시 알림을 보낼까요?\n(알림을 켠 멤버에게만 갑니다)' : `${out.changed}줄이 바뀌었습니다. 멤버들에게 「시간표가 바뀌었어요」 푸시 알림을 보낼까요?`)) _memberPush('sheet', { title: v('rsTitle'), changed: !out.first_publish });
            await gtOpsLoad(); _opsRe();
        }
        async function opsRsDelete(id) { if (!confirm('이 시간표를 삭제할까요?')) return; const out = await _gwAction('rs_delete', { id }, { interactive: true }); if (!out || !out.ok) return showToast(opsMsg(out), 4000); await gtOpsLoad(); _opsRe(); }
