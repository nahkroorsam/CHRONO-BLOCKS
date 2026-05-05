/**
 * CHRONO BLOCKS — Auth UI  (v5 — login required, no guest)
 * ==========================================================
 * Rules:
 *  - Login is mandatory. The modal cannot be dismissed.
 *  - No "PLAY AS GUEST" option anywhere.
 *  - START GAME button is disabled until user is logged in.
 *  - Logout immediately resets UI and re-opens the login modal.
 *  - Backdrop click does nothing (modal is always forced).
 */
'use strict';

/* ============================================================
   STATE
   ============================================================ */
let currentUser  = null;
let currentLbTab = 'alltime';

const LS_HI_KEY = 'chronoblocks_hi';

/* ============================================================
   DOM REFS
   ============================================================ */
const authModal    = document.getElementById('auth-modal');
const lbModal      = document.getElementById('lb-modal');
const userStatus   = document.getElementById('user-status');
const btnShowLb    = document.getElementById('btn-show-lb');
const btnLogout    = document.getElementById('btn-logout');
const btnLbClose   = document.getElementById('btn-lb-close');
const btnGoLb      = document.getElementById('btn-go-lb');
const goSaveStatus = document.getElementById('go-save-status');
const btnStart     = document.getElementById('btn-start');

/* ============================================================
   AUTH STATE LISTENER  (secondary confirmation only)
   ============================================================ */
ChronoDB.Auth.onAuthChange(async (event, session) => {
  if (event === 'SIGNED_IN' && session?.user) {
    currentUser = session.user;
    updateUserBar();
    setStartEnabled(true);
    await syncPersonalBest();
  }
  if (event === 'SIGNED_OUT') {
    // May already be null from the direct logout handler — idempotent
    currentUser = null;
    updateUserBar();
    setStartEnabled(false);
    openAuthModal();
  }
  if (event === 'TOKEN_REFRESHED' && session?.user) {
    currentUser = session.user;
  }
});

/* ============================================================
   USER BAR  — only username + leaderboard + logout when logged in
   ============================================================ */
function updateUserBar() {
  if (currentUser) {
    userStatus.textContent =
      currentUser.user_metadata?.username ||
      currentUser.email?.split('@')[0]    ||
      'PLAYER';
    userStatus.style.display = '';
    btnLogout.style.display  = '';
    btnShowLb.style.display  = '';
  } else {
    userStatus.textContent   = '';
    userStatus.style.display = 'none';
    btnLogout.style.display  = 'none';
    btnShowLb.style.display  = 'none';
  }
}

/* ============================================================
   START BUTTON GATE — disabled until logged in
   ============================================================ */
function setStartEnabled(enabled) {
  btnStart.disabled = !enabled;
  btnStart.classList.toggle('btn-gated', !enabled);
}

/* ============================================================
   AUTH MODAL  — always forced, never dismissable
   ============================================================ */
function openAuthModal(message) {
  // Reset to LOGIN tab
  document.querySelectorAll('.auth-tab[data-tab]').forEach(t => {
    t.classList.toggle('active', t.dataset.tab === 'login');
  });
  document.querySelectorAll('.auth-form').forEach(f => {
    f.classList.toggle('active', f.id === 'auth-login');
  });

  // Clear fields and errors
  document.getElementById('login-email').value    = '';
  document.getElementById('login-password').value = '';
  document.getElementById('login-error').classList.add('hidden');
  document.getElementById('signup-error').classList.add('hidden');
  document.getElementById('signup-success').classList.add('hidden');

  // Show optional context message
  let msgEl = document.getElementById('auth-context-msg');
  if (!msgEl) {
    msgEl = document.createElement('div');
    msgEl.id = 'auth-context-msg';
    msgEl.className = 'auth-context-msg';
    authModal.querySelector('.auth-box').prepend(msgEl);
  }
  if (message) {
    msgEl.textContent = message;
    msgEl.classList.remove('hidden');
  } else {
    msgEl.classList.add('hidden');
  }

  authModal.classList.remove('hidden');
}

function closeAuthModal() {
  authModal.classList.add('hidden');
  const msgEl = document.getElementById('auth-context-msg');
  if (msgEl) msgEl.classList.add('hidden');
}

// Backdrop click does NOTHING — login is required
authModal.addEventListener('click', e => e.stopPropagation());

/* ============================================================
   TAB SWITCHING
   ============================================================ */
document.querySelectorAll('.auth-tab[data-tab]').forEach(tab => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.tab;
    document.querySelectorAll('.auth-tab[data-tab]').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    document.querySelectorAll('.auth-form').forEach(f => f.classList.remove('active'));
    document.getElementById('auth-' + target).classList.add('active');
  });
});

/* ============================================================
   LOGIN
   ============================================================ */
document.getElementById('btn-login').addEventListener('click', async () => {
  const email    = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl    = document.getElementById('login-error');
  errEl.classList.add('hidden');

  if (!email || !password) {
    errEl.textContent = 'PLEASE FILL ALL FIELDS';
    errEl.classList.remove('hidden');
    return;
  }

  const btn = document.getElementById('btn-login');
  btn.querySelector('.btn-text').textContent = 'LOGGING IN...';
  btn.disabled = true;

  const { user, error } = await ChronoDB.Auth.signIn(email, password);

  btn.querySelector('.btn-text').textContent = 'LOGIN';
  btn.disabled = false;

  if (error) {
    errEl.textContent = error.message?.toUpperCase() || 'LOGIN FAILED';
    errEl.classList.remove('hidden');
  } else {
    // Set state immediately — don't wait for onAuthChange
    currentUser = user;
    updateUserBar();
    setStartEnabled(true);
    closeAuthModal();
    await syncPersonalBest();
  }
});

/* ============================================================
   SIGNUP
   ============================================================ */
document.getElementById('btn-signup').addEventListener('click', async () => {
  const username = document.getElementById('signup-username').value.trim();
  const email    = document.getElementById('signup-email').value.trim();
  const password = document.getElementById('signup-password').value;
  const errEl    = document.getElementById('signup-error');
  const okEl     = document.getElementById('signup-success');
  errEl.classList.add('hidden');
  okEl.classList.add('hidden');

  if (!username || !email || !password) {
    errEl.textContent = 'PLEASE FILL ALL FIELDS';
    errEl.classList.remove('hidden');
    return;
  }
  if (password.length < 6) {
    errEl.textContent = 'PASSWORD MUST BE AT LEAST 6 CHARACTERS';
    errEl.classList.remove('hidden');
    return;
  }

  const btn = document.getElementById('btn-signup');
  btn.querySelector('.btn-text').textContent = 'CREATING...';
  btn.disabled = true;

  const { user, error } = await ChronoDB.Auth.signUp(email, password, username);

  btn.querySelector('.btn-text').textContent = 'CREATE ACCOUNT';
  btn.disabled = false;

  if (error) {
    errEl.textContent = error.message?.toUpperCase() || 'SIGNUP FAILED';
    errEl.classList.remove('hidden');
  } else {
    okEl.classList.remove('hidden');
    // If email confirmation disabled (instant login)
    if (user?.confirmed_at || user?.email_confirmed_at) {
      currentUser = user;
      updateUserBar();
      setStartEnabled(true);
      setTimeout(() => closeAuthModal(), 1200);
    }
    // Otherwise they'll confirm email → onAuthChange SIGNED_IN fires
  }
});

/* ============================================================
   LOGOUT  — immediate UI update, signOut in background
   ============================================================ */
btnLogout.addEventListener('click', () => {
  // 1. Update UI immediately — no waiting
  currentUser = null;
  updateUserBar();
  setStartEnabled(false);
  openAuthModal();

  // 2. Revoke session in background
  ChronoDB.Auth.signOut().catch(e => {
    console.warn('[ChronoBlocks] Background signOut error:', e);
  });
});

/* ============================================================
   LEADERBOARD
   ============================================================ */
btnShowLb.addEventListener('click', () => openLeaderboard());
btnLbClose.addEventListener('click', () => lbModal.classList.add('hidden'));
if (btnGoLb) btnGoLb.addEventListener('click', () => openLeaderboard());

lbModal.addEventListener('click', e => {
  if (e.target === lbModal) lbModal.classList.add('hidden');
});

document.querySelectorAll('.auth-tab[data-lbtab]').forEach(tab => {
  tab.addEventListener('click', () => {
    currentLbTab = tab.dataset.lbtab;
    document.querySelectorAll('.auth-tab[data-lbtab]').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    loadLeaderboard(currentLbTab);
  });
});

async function openLeaderboard() {
  lbModal.classList.remove('hidden');
  await loadLeaderboard(currentLbTab);
}

async function loadLeaderboard(tab) {
  const wrap = document.getElementById('lb-table-wrap');
  wrap.innerHTML = '<div class="lb-loading">LOADING...</div>';

  let entries = [], fetchError = null;
  try {
    const result = tab === 'alltime'
      ? await ChronoDB.Leaderboard.getGlobal(25)
      : await ChronoDB.Leaderboard.getByDifficulty(tab, 25);
    entries    = result.entries ?? [];
    fetchError = result.error  ?? null;
  } catch (e) {
    fetchError = e;
  }

  if (fetchError) {
    console.error('[ChronoBlocks] Leaderboard error:', fetchError);
    wrap.innerHTML = '<div class="lb-loading">COULD NOT LOAD — TRY AGAIN</div>';
    return;
  }
  if (!entries.length) {
    wrap.innerHTML = '<div class="lb-loading">NO SCORES YET — BE THE FIRST!</div>';
    return;
  }

  const myId = currentUser?.id;
  wrap.innerHTML =
    '<table class="lb-table"><thead><tr>' +
    '<th>#</th><th>PLAYER</th><th>SCORE</th><th>LVL</th><th>DIFF</th>' +
    '</tr></thead><tbody>' +
    entries.map((e, i) =>
      '<tr class="' + (e.user_id === myId ? 'lb-me' : '') + '">' +
      '<td class="lb-rank">'  + (e.rank ?? i + 1) + '</td>' +
      '<td class="lb-name">'  + escHtml(e.username) + '</td>' +
      '<td class="lb-score">' + Number(e.score).toLocaleString() + '</td>' +
      '<td>' + e.level + '</td>' +
      '<td class="lb-diff lb-diff-' + e.difficulty + '">' + e.difficulty.toUpperCase() + '</td>' +
      '</tr>'
    ).join('') +
    '</tbody></table>';
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

/* ============================================================
   PERSONAL BEST SYNC
   ============================================================ */
async function syncPersonalBest() {
  if (!currentUser) return;
  try {
    const { bests } = await ChronoDB.Scores.myPersonalBests();
    let best = 0;
    Object.values(bests).forEach(b => { if (b.score > best) best = b.score; });
    if (best > 0) {
      const stored = parseInt(localStorage.getItem(LS_HI_KEY) || '0', 10);
      if (best > stored) {
        localStorage.setItem(LS_HI_KEY, best);
        const el = document.getElementById('hs-value');
        if (el) el.textContent = String(best).padStart(6, '0');
        const hi = document.getElementById('hiscore-display');
        if (hi) hi.textContent = best;
      }
    }
  } catch (e) {
    console.warn('[ChronoBlocks] syncPersonalBest failed:', e);
  }
}

/* ============================================================
   GAME HOOK — score save on game over
   ============================================================ */
(function hookScreens() {
  const interval = setInterval(() => {
    if (typeof Screens !== 'undefined' && typeof Screens.show === 'function') {
      const origShow = Screens.show.bind(Screens);
      Screens.show = async function(id) {
        origShow(id);
        if (id === 'gameover') await saveScore();
      };
      clearInterval(interval);
    }
  }, 100);
})();

async function saveScore() {
  // Always verify from local cache — never trust in-memory variable alone.
  // Fixes race: currentUser can still be null if the async session restore
  // hadn't completed before the user finished their first game.
  const liveUser = currentUser ?? (await ChronoDB.Auth.getUser());
  if (!liveUser) {
    goSaveStatus.textContent = '';
    return;
  }
  // Keep in-memory state in sync
  if (!currentUser) { currentUser = liveUser; updateUserBar(); setStartEnabled(true); }
  goSaveStatus.textContent = 'SAVING SCORE...';
  goSaveStatus.style.color = 'var(--accent-cyan, #00e5ff)';
  try {
    if (typeof GameState === 'undefined') return;
    const s = GameState.get();
    const payload = {
      score: s.score, level: s.level, lines: s.lines,
      difficulty: s.difficulty, bestCombo: s.bestCombo ?? 0,
      stats: {
        I: s.stats?.I ?? 0, O: s.stats?.O ?? 0, T: s.stats?.T ?? 0,
        S: s.stats?.S ?? 0, Z: s.stats?.Z ?? 0, J: s.stats?.J ?? 0,
        L: s.stats?.L ?? 0, totalClears: s.stats?.totalClears ?? 0,
        warpCount: s.stats?.warpCount ?? 0, nukeCount: 0,
        maxCombo: s.stats?.maxCombo ?? 0,
      },
    };
    const { error } = await ChronoDB.Scores.save(payload);
    if (error) {
      console.error('[ChronoBlocks] Score save error:', error);
      goSaveStatus.textContent = 'COULD NOT SAVE SCORE';
      goSaveStatus.style.color = 'var(--accent-red, #ff4444)';
    } else {
      goSaveStatus.textContent = '✓ SCORE SAVED TO LEADERBOARD';
      goSaveStatus.style.color = 'var(--accent-green, #00ff88)';
      await syncPersonalBest();
    }
  } catch (e) {
    console.error('[ChronoBlocks] Score save exception:', e);
  }
}

/* ============================================================
   INIT — check existing session on page load
   ============================================================ */
(async function init() {
  // Start gated — no one can play until logged in
  setStartEnabled(false);
  updateUserBar();

  try {
    const { data: { session } } = await ChronoDB.Auth.getSessionSync();
    if (session?.user) {
      currentUser = session.user;
      updateUserBar();
      setStartEnabled(true);
      syncPersonalBest();
      // Modal stays hidden — user is already logged in
    } else {
      // No session → show login modal, cannot be dismissed
      openAuthModal();
    }
  } catch (e) {
    console.warn('[ChronoBlocks] Session restore failed:', e);
    openAuthModal();
  }
})();
