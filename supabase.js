/**
 * CHRONO BLOCKS — Supabase Integration (v2)
 * ==========================================
 * Fix: onAuthStateChange subscription is now stored so it cannot
 *      be garbage-collected, guaranteeing SIGNED_OUT events fire.
 * Fix: signOut uses scope:'local' so local session clears instantly
 *      even if the server-side revocation request is slow/fails.
 */
'use strict';

const SUPABASE_URL = 'https://vqhjyztklsjevlvfhcew.supabase.co';
const SUPABASE_KEY = 'sb_publishable_g9U7dIw6L8fR8trCp9iU3A_5laqb_zs';

const _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession:    true,
    autoRefreshToken:  true,
    detectSessionInUrl: true,
  }
});

/* ============================================================
   AUTH
   ============================================================ */
const Auth = (() => {

  // CRITICAL FIX: store the subscription object so it is never
  // garbage-collected. A discarded subscription stops firing in v2.
  let _authSubscription = null;

  async function getUser() {
    const { data: { user } } = await _supabase.auth.getUser();
    return user;
  }

  /** Get session synchronously from local storage (no network call) */
  function getSessionSync() {
    return _supabase.auth.getSession();
  }

  async function signUp(email, password, username) {
    const { data, error } = await _supabase.auth.signUp({
      email,
      password,
      options: { data: { username } },
    });
    return { user: data?.user ?? null, error };
  }

  async function signIn(email, password) {
    const { data, error } = await _supabase.auth.signInWithPassword({ email, password });
    return { user: data?.user ?? null, error };
  }

  /**
   * CRITICAL FIX: scope:'local' clears the local session immediately.
   * Default 'global' scope tries a server round-trip first — if that
   * stalls or errors, the local state never clears → stuck "LOGGING OUT".
   */
  async function signOut() {
    const { error } = await _supabase.auth.signOut({ scope: 'local' });
    return { error };
  }

  function onAuthChange(callback) {
    // Store subscription — prevents garbage collection
    const { data } = _supabase.auth.onAuthStateChange(callback);
    _authSubscription = data;   // { subscription: { unsubscribe() } }
    return _authSubscription;
  }

  async function getProfile(userId = null) {
    let uid = userId;
    if (!uid) {
      const user = await getUser();
      if (!user) return { profile: null, error: 'Not logged in' };
      uid = user.id;
    }
    const { data, error } = await _supabase
      .from('profiles').select('*').eq('id', uid).single();
    return { profile: data, error };
  }

  async function updateProfile({ username, avatar_url } = {}) {
    const user = await getUser();
    if (!user) return { error: 'Not logged in' };
    const updates = {};
    if (username)   updates.username   = username;
    if (avatar_url) updates.avatar_url = avatar_url;
    const { error } = await _supabase
      .from('profiles').update(updates).eq('id', user.id);
    return { error };
  }

  return { getUser, getSessionSync, signUp, signIn, signOut, onAuthChange, getProfile, updateProfile };
})();

/* ============================================================
   SCORES
   ============================================================ */
const Scores = (() => {

  async function save(state) {
    const user = await Auth.getUser();
    if (!user) return { score: null, error: 'Not logged in — score not saved' };

    const payload = {
      user_id:      user.id,
      score:        state.score,
      level:        state.level,
      lines:        state.lines,
      difficulty:   state.difficulty,
      best_combo:   state.bestCombo  ?? state.stats?.maxCombo  ?? 0,
      warp_count:   state.stats?.warpCount  ?? 0,
      nuke_count:   state.stats?.nukeCount  ?? 0,
      pieces_i:     state.stats?.I          ?? 0,
      pieces_o:     state.stats?.O          ?? 0,
      pieces_t:     state.stats?.T          ?? 0,
      pieces_s:     state.stats?.S          ?? 0,
      pieces_z:     state.stats?.Z          ?? 0,
      pieces_j:     state.stats?.J          ?? 0,
      pieces_l:     state.stats?.L          ?? 0,
      total_clears: state.stats?.totalClears ?? 0,
    };

    const { data, error } = await _supabase
      .from('scores').insert(payload).select().single();

    if (!error) await Achievements.checkAndAward(state, data);

    return { score: data, error };
  }

  async function myScores(limit = 10, difficulty = null) {
    const user = await Auth.getUser();
    if (!user) return { scores: [], error: 'Not logged in' };
    let q = _supabase.from('scores').select('*')
      .eq('user_id', user.id).order('score', { ascending: false }).limit(limit);
    if (difficulty) q = q.eq('difficulty', difficulty);
    const { data, error } = await q;
    return { scores: data ?? [], error };
  }

  async function myPersonalBests() {
    const user = await Auth.getUser();
    if (!user) return { bests: {}, error: 'Not logged in' };
    const { data, error } = await _supabase
      .from('personal_bests').select('*').eq('user_id', user.id);
    const bests = {};
    (data ?? []).forEach(row => { bests[row.difficulty] = row; });
    return { bests, error };
  }

  return { save, myScores, myPersonalBests };
})();

/* ============================================================
   LEADERBOARD
   ============================================================ */
const Leaderboard = (() => {

  async function getGlobal(limit = 25) {
    const { data, error } = await _supabase
      .from('leaderboard_alltime').select('*')
      .order('rank', { ascending: true }).limit(limit);
    return { entries: data ?? [], error };
  }

  async function getByDifficulty(difficulty, limit = 25) {
    const { data, error } = await _supabase
      .from('leaderboard_by_difficulty').select('*')
      .eq('difficulty', difficulty).order('rank', { ascending: true }).limit(limit);
    return { entries: data ?? [], error };
  }

  async function myRank() {
    const user = await Auth.getUser();
    if (!user) return { rank: null, error: 'Not logged in' };
    const { data, error } = await _supabase
      .from('leaderboard_alltime').select('rank')
      .eq('user_id', user.id).order('rank', { ascending: true }).limit(1).single();
    return { rank: data?.rank ?? null, error };
  }

  return { getGlobal, getByDifficulty, myRank };
})();

/* ============================================================
   ACHIEVEMENTS
   ============================================================ */
const Achievements = (() => {

  async function getAll() {
    const { data, error } = await _supabase
      .from('achievements').select('*').order('points', { ascending: true });
    return { achievements: data ?? [], error };
  }

  async function getUnlocked() {
    const user = await Auth.getUser();
    if (!user) return { unlocked: [], error: 'Not logged in' };
    const { data, error } = await _supabase
      .from('user_achievements')
      .select('achievement_id, unlocked_at, achievements(*)')
      .eq('user_id', user.id);
    return { unlocked: data ?? [], error };
  }

  async function award(ids) {
    const user = await Auth.getUser();
    if (!user || !ids.length) return { error: null };
    const rows = ids.map(id => ({ user_id: user.id, achievement_id: id }));
    const { data, error } = await _supabase
      .from('user_achievements')
      .upsert(rows, { onConflict: 'user_id,achievement_id', ignoreDuplicates: true })
      .select('achievement_id');
    return { awarded: (data ?? []).map(r => r.achievement_id), error };
  }

  async function checkAndAward(state, savedScore) {
    const toAward = [];
    const user = await Auth.getUser();
    if (user) {
      const { count } = await _supabase
        .from('scores').select('*', { count: 'exact', head: true }).eq('user_id', user.id);
      if (count === 1) toAward.push('first_game');
    }
    if (state.score >= 10000)  toAward.push('score_10k');
    if (state.score >= 50000)  toAward.push('score_50k');
    if (state.score >= 100000) toAward.push('score_100k');
    if (state.level >= 10)     toAward.push('level_10');
    if (state.lines >= 100)    toAward.push('100_lines');
    const maxCombo = state.bestCombo ?? state.stats?.maxCombo ?? 0;
    if (maxCombo >= 5)  toAward.push('combo_5');
    if (maxCombo >= 10) toAward.push('combo_10');
    const warpCount = state.stats?.warpCount ?? 0;
    if (warpCount >= 10) toAward.push('warp_master');
    if (state.difficulty === 'hard') toAward.push('hard_mode');
    const s = state.stats ?? {};
    if (s.I>0&&s.O>0&&s.T>0&&s.S>0&&s.Z>0&&s.J>0&&s.L>0) toAward.push('all_pieces');
    if (toAward.length > 0) {
      const { awarded } = await award(toAward);
      return awarded;
    }
    return [];
  }

  return { getAll, getUnlocked, award, checkAndAward };
})();

/* ============================================================
   SESSIONS
   ============================================================ */
const Sessions = (() => {

  async function save(state, sessionId = null) {
    const user = await Auth.getUser();
    if (!user) return { sessionId: null, error: 'Not logged in' };
    const payload = {
      user_id: user.id, difficulty: state.difficulty, score: state.score,
      level: state.level, lines: state.lines, combo: state.combo,
      best_combo: state.bestCombo ?? 0, energy: state.energy ?? 0,
      warp_charges: state.warpCharges ?? 3, board_state: state.board,
      bag: state.bag, hold_piece: state.hold,
      status: state.gameOver ? 'completed' : 'active',
    };
    let result;
    if (sessionId) {
      result = await _supabase.from('game_sessions')
        .update(payload).eq('id', sessionId).eq('user_id', user.id).select('id').single();
    } else {
      result = await _supabase.from('game_sessions').insert(payload).select('id').single();
    }
    return { sessionId: result.data?.id ?? null, error: result.error };
  }

  async function loadLatest() {
    const user = await Auth.getUser();
    if (!user) return { session: null, error: 'Not logged in' };
    const { data, error } = await _supabase.from('game_sessions').select('*')
      .eq('user_id', user.id).eq('status', 'active')
      .order('updated_at', { ascending: false }).limit(1).single();
    return { session: data ?? null, error };
  }

  async function abandon(sessionId) {
    const user = await Auth.getUser();
    if (!user) return { error: 'Not logged in' };
    const { error } = await _supabase.from('game_sessions')
      .update({ status: 'abandoned' }).eq('id', sessionId).eq('user_id', user.id);
    return { error };
  }

  return { save, loadLatest, abandon };
})();

/* ============================================================
   EXPORT
   ============================================================ */
window.ChronoDB = { Auth, Scores, Leaderboard, Achievements, Sessions };
console.log('[ChronoBlocks] Supabase v2 integration loaded ✓');
