/**
 * CHRONO BLOCKS — A Tetris-Inspired Puzzle Game
 * =============================================
 * Unique Mechanic 1: TIME WARP — Rewind the last 5 board states (3 charges, recharges over time)
 * Unique Mechanic 2: ENERGY SYSTEM — Line clears charge an energy meter; full energy = NUKE power-up
 *
 * Architecture:
 *   - GameState   : pure data + logic
 *   - Renderer    : all canvas drawing
 *   - InputHandler: keyboard + touch
 *   - AudioEngine : web audio API synth sounds
 *   - ParticleSystem: visual fx
 *   - UI          : DOM updates
 */

'use strict';

/* ============================================================
   CONSTANTS
   ============================================================ */
const COLS = 10;
const ROWS = 20;
const CELL = 32; // base cell size (CSS var overrides visually)

const TETROMINOES = {
  I: { shape: [[1,1,1,1]], color: '#00e5ff', glow: 'rgba(0,229,255,0.6)' },
  O: { shape: [[1,1],[1,1]], color: '#ffea00', glow: 'rgba(255,234,0,0.6)' },
  T: { shape: [[0,1,0],[1,1,1]], color: '#d500f9', glow: 'rgba(213,0,249,0.6)' },
  S: { shape: [[0,1,1],[1,1,0]], color: '#00e676', glow: 'rgba(0,230,118,0.6)' },
  Z: { shape: [[1,1,0],[0,1,1]], color: '#ff1744', glow: 'rgba(255,23,68,0.6)' },
  J: { shape: [[1,0,0],[1,1,1]], color: '#2979ff', glow: 'rgba(41,121,255,0.6)' },
  L: { shape: [[0,0,1],[1,1,1]], color: '#ff6d00', glow: 'rgba(255,109,0,0.6)' },
};

const PIECE_TYPES = Object.keys(TETROMINOES);

const DIFF_SETTINGS = {
  easy:   { startSpeed: 900, speedIncrement: 60, pointsMult: 0.7 },
  normal: { startSpeed: 700, speedIncrement: 80, pointsMult: 1.0 },
  hard:   { startSpeed: 450, speedIncrement: 100, pointsMult: 1.5 },
};

const LINE_SCORES    = [0, 100, 300, 500, 800]; // 0-4 lines
const LINE_NAMES     = ['', 'SINGLE', 'DOUBLE', 'TRIPLE', 'TETRIS'];
const WARP_HISTORY   = 6;  // how many states to keep
const WARP_MAX       = 3;  // max charges
const WARP_RECHARGE  = 18000; // ms to recharge 1 charge
const COMBO_TIMEOUT  = 3500;  // ms to reset combo
const ENERGY_PER_LINE = [0, 15, 25, 40, 60]; // energy per clear (0-4 lines)
const ENERGY_MAX     = 100;

/* ============================================================
   UTILITIES
   ============================================================ */
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function rand(a, b) { return Math.floor(Math.random() * (b - a + 1)) + a; }

function deepClone(obj) {
  if (Array.isArray(obj)) return obj.map(deepClone);
  if (obj && typeof obj === 'object') {
    const o = {};
    for (const k in obj) o[k] = deepClone(obj[k]);
    return o;
  }
  return obj;
}

function rotateMatrix(mat) {
  const rows = mat.length, cols = mat[0].length;
  return Array.from({ length: cols }, (_, c) =>
    Array.from({ length: rows }, (_, r) => mat[rows - 1 - r][c])
  );
}

/* ============================================================
   AUDIO ENGINE  (Web Audio API — no files needed)
   ============================================================ */
const AudioEngine = (() => {
  let ctx = null;
  let enabled = true;
  let masterGain;

  function init() {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = ctx.createGain();
      masterGain.gain.value = 0.3;
      masterGain.connect(ctx.destination);
    } catch(e) { ctx = null; }
  }

  function resume() {
    if (ctx && ctx.state === 'suspended') ctx.resume();
  }

  function note(freq, dur, type = 'square', vol = 0.2) {
    if (!ctx || !enabled) return;
    const osc  = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type      = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(gain); gain.connect(masterGain);
    osc.start(); osc.stop(ctx.currentTime + dur);
  }

  function chord(freqs, dur, type, vol) {
    freqs.forEach(f => note(f, dur, type, vol));
  }

  return {
    init, resume,
    toggle() { enabled = !enabled; return enabled; },
    isEnabled() { return enabled; },

    move()     { note(220, 0.04, 'square', 0.08); },
    rotate()   { note(440, 0.05, 'triangle', 0.12); },
    drop()     { note(110, 0.1, 'sawtooth', 0.15); },
    land()     { note(180, 0.12, 'square', 0.1); },
    clear1()   { chord([440,550,660], 0.25, 'triangle', 0.15); },
    clear2()   { chord([440,550,660,880], 0.3, 'triangle', 0.2); },
    clear3()   { chord([550,660,880,1100], 0.35, 'triangle', 0.22); },
    clear4()   { chord([660,880,1100,1320], 0.5, 'triangle', 0.25); },
    combo()    { note(880, 0.08, 'square', 0.15); },
    warp()     {
      [400,300,200,150].forEach((f,i) => {
        setTimeout(() => note(f, 0.12, 'sawtooth', 0.18), i * 60);
      });
    },
    powerup()  {
      [220,330,440,660,880].forEach((f,i) => {
        setTimeout(() => note(f, 0.1, 'triangle', 0.2), i * 50);
      });
    },
    levelup()  {
      [330,440,550,660,880].forEach((f,i) => {
        setTimeout(() => note(f, 0.15, 'triangle', 0.2), i * 60);
      });
    },
    gameover() {
      [440,330,220,165,110].forEach((f,i) => {
        setTimeout(() => note(f, 0.3, 'sawtooth', 0.2), i * 120);
      });
    },
  };
})();

/* ============================================================
   PARTICLE SYSTEM
   ============================================================ */
const ParticleSystem = (() => {
  let canvas, ctx, particles = [];

  function init(c) {
    canvas = c;
    ctx    = c.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
    loop();
  }

  function resize() {
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
  }

  function loop() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const now = performance.now();
    particles = particles.filter(p => now < p.expiry);
    particles.forEach(p => {
      const age = now - p.birth;
      const life = p.expiry - p.birth;
      const t = age / life;
      ctx.save();
      ctx.globalAlpha = (1 - t) * p.alpha;
      ctx.fillStyle   = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur  = 6;
      ctx.beginPath();
      ctx.arc(
        p.x + p.vx * age * 0.001,
        p.y + p.vy * age * 0.001 + 0.5 * p.gravity * age * age * 0.000001,
        p.size * (1 - t * 0.5), 0, Math.PI * 2
      );
      ctx.fill();
      ctx.restore();
    });
    requestAnimationFrame(loop);
  }

  function burst(x, y, color, count = 20) {
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const speed = rand(50, 200);
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 80,
        size: rand(2, 5),
        color,
        alpha: rand(6, 10) / 10,
        birth: now,
        expiry: now + rand(600, 1200),
      });
    }
  }

  function lineClear(boardX, boardY, cellW, rowY) {
    const cx = boardX + cellW * COLS / 2;
    const cy = boardY + rowY;
    burst(cx, cy, '#00e5ff', 35);
    burst(cx - cellW * 3, cy, '#d500f9', 15);
    burst(cx + cellW * 3, cy, '#ff6d00', 15);
  }

  function warpEffect(boardX, boardY, boardW, boardH) {
    for (let i = 0; i < 40; i++) {
      burst(
        boardX + Math.random() * boardW,
        boardY + Math.random() * boardH,
        '#b388ff', 3
      );
    }
  }

  function powerupEffect(boardX, boardY, boardW, boardH) {
    for (let r = 0; r < ROWS; r++) {
      setTimeout(() => {
        const cy = boardY + (r + 0.5) * (boardH / ROWS);
        burst(boardX + boardW/2, cy, '#00e676', 12);
      }, r * 25);
    }
  }

  return { init, burst, lineClear, warpEffect, powerupEffect };
})();

/* ============================================================
   PIECE CLASS
   ============================================================ */
class Piece {
  constructor(type) {
    this.type   = type;
    this.def    = TETROMINOES[type];
    this.shape  = deepClone(this.def.shape);
    this.color  = this.def.color;
    this.glow   = this.def.glow;
    this.x      = Math.floor((COLS - this.shape[0].length) / 2);
    this.y      = 0;
  }

  rotate(board) {
    const rotated = rotateMatrix(this.shape);
    const kicks   = [0, -1, 1, -2, 2]; // wall kick offsets
    for (const kick of kicks) {
      if (!collides(board, rotated, this.x + kick, this.y)) {
        this.shape = rotated;
        this.x    += kick;
        return true;
      }
    }
    return false;
  }

  clone() {
    const p = new Piece(this.type);
    p.shape = deepClone(this.shape);
    p.x     = this.x;
    p.y     = this.y;
    return p;
  }
}

function collides(board, shape, px, py) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = px + c, ny = py + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function ghostY(board, shape, px, py) {
  let gy = py;
  while (!collides(board, shape, px, gy + 1)) gy++;
  return gy;
}

/* ============================================================
   RENDERER
   ============================================================ */
const Renderer = (() => {
  let canvas, ctx, cellSize;
  let nextCanvas, nextCtx, holdCanvas, holdCtx;

  function init(gameCanvas, nc, hc) {
    canvas     = gameCanvas;
    ctx        = gameCanvas.getContext('2d');
    nextCanvas = nc; nextCtx = nc.getContext('2d');
    holdCanvas = hc; holdCtx = hc.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }

  function resize() {
    // Compute cell size to fit viewport
    const availH = Math.min(window.innerHeight * 0.92, 680);
    const availW = Math.min(window.innerWidth * 0.5, 400);
    cellSize = Math.floor(Math.min(availH / ROWS, availW / COLS));
    cellSize = Math.max(cellSize, 20);
    canvas.width  = cellSize * COLS;
    canvas.height = cellSize * ROWS;
  }

  function getCell() { return cellSize; }
  function getBoardRect() {
    const r = canvas.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  }

  /* ---- Draw a single filled cell ---- */
  function drawCell(c, x, y, color, glow, alpha = 1) {
    const s = cellSize;
    const px = x * s, py = y * s;
    c.save();
    c.globalAlpha = alpha;

    // Glow
    c.shadowColor = glow || color;
    c.shadowBlur  = 8;

    // Fill with gradient
    const grad = c.createLinearGradient(px, py, px + s, py + s);
    grad.addColorStop(0, lighten(color, 0.2));
    grad.addColorStop(1, darken(color, 0.2));
    c.fillStyle = grad;
    c.fillRect(px + 1, py + 1, s - 2, s - 2);

    // Inner highlight
    c.shadowBlur = 0;
    c.strokeStyle = lighten(color, 0.4);
    c.lineWidth   = 1;
    c.strokeRect(px + 1.5, py + 1.5, s - 3, s - 3);

    c.restore();
  }

  function lighten(hex, amt) { return shiftColor(hex, amt); }
  function darken(hex, amt)  { return shiftColor(hex, -amt); }

  function shiftColor(hex, amt) {
    let r = parseInt(hex.slice(1,3),16);
    let g = parseInt(hex.slice(3,5),16);
    let b = parseInt(hex.slice(5,7),16);
    r = clamp(Math.round(r + 255*amt), 0, 255);
    g = clamp(Math.round(g + 255*amt), 0, 255);
    b = clamp(Math.round(b + 255*amt), 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  /* ---- Draw grid ---- */
  function drawGrid() {
    ctx.strokeStyle = 'rgba(26,37,64,0.35)';
    ctx.lineWidth   = 1;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        ctx.strokeRect(c * cellSize, r * cellSize, cellSize, cellSize);
      }
    }
  }

  /* ---- Full frame render ---- */
  function render(state) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // Background
    ctx.fillStyle = '#090d18';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    drawGrid();

    // Locked board cells
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const cell = state.board[r][c];
        if (cell) drawCell(ctx, c, r, cell.color, cell.glow);
      }
    }

    // Ghost piece
    if (state.current && !state.gameOver) {
      const gy = ghostY(state.board, state.current.shape, state.current.x, state.current.y);
      if (gy !== state.current.y) {
        state.current.shape.forEach((row, r) => {
          row.forEach((v, c) => {
            if (!v) return;
            const s = cellSize;
            const px = (state.current.x + c) * s;
            const py = (gy + r) * s;
            ctx.save();
            ctx.strokeStyle = state.current.color;
            ctx.globalAlpha = 0.25;
            ctx.lineWidth   = 1;
            ctx.strokeRect(px + 1, py + 1, s - 2, s - 2);
            ctx.restore();
          });
        });
      }
    }

    // Active piece
    if (state.current && !state.gameOver) {
      state.current.shape.forEach((row, r) => {
        row.forEach((v, c) => {
          if (!v) return;
          drawCell(ctx,
            state.current.x + c,
            state.current.y + r,
            state.current.color,
            state.current.glow
          );
        });
      });
    }

    // Warp flash overlay (subtle purple tint)
    if (state.warpFlashing) {
      ctx.save();
      ctx.fillStyle = 'rgba(179,136,255,0.12)';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }
  }

  /* ---- Render next-piece preview ---- */
  function renderNext(queue) {
    const c = nextCtx;
    c.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
    c.fillStyle = '#050810';
    c.fillRect(0, 0, nextCanvas.width, nextCanvas.height);

    const previewSize = Math.floor(nextCanvas.width / 5);
    let offsetY = 4;

    queue.forEach((type, idx) => {
      const def   = TETROMINOES[type];
      const shape = def.shape;
      const cols  = shape[0].length;
      const rows  = shape.length;
      const startX = Math.floor((nextCanvas.width / previewSize - cols) / 2);
      const alpha  = 1 - idx * 0.2;

      shape.forEach((row, r) => {
        row.forEach((v, col) => {
          if (!v) return;
          const px = (startX + col) * previewSize;
          const py = offsetY + r * previewSize;
          c.save();
          c.globalAlpha = alpha;
          c.shadowColor = def.glow;
          c.shadowBlur  = 6;
          const g = c.createLinearGradient(px, py, px+previewSize, py+previewSize);
          g.addColorStop(0, lighten(def.color, 0.15));
          g.addColorStop(1, darken(def.color, 0.15));
          c.fillStyle = g;
          c.fillRect(px + 1, py + 1, previewSize - 2, previewSize - 2);
          c.restore();
        });
      });
      offsetY += rows * previewSize + 12;
    });
  }

  /* ---- Render hold piece ---- */
  function renderHold(type, canUse) {
    const c = holdCtx;
    c.clearRect(0, 0, holdCanvas.width, holdCanvas.height);
    c.fillStyle = '#050810';
    c.fillRect(0, 0, holdCanvas.width, holdCanvas.height);

    if (!type) return;
    const def   = TETROMINOES[type];
    const shape = def.shape;
    const size  = Math.floor(holdCanvas.width / 5);
    const startX = Math.floor((holdCanvas.width  / size - shape[0].length) / 2);
    const startY = Math.floor((holdCanvas.height / size - shape.length)    / 2);

    shape.forEach((row, r) => {
      row.forEach((v, col) => {
        if (!v) return;
        const px = (startX + col) * size;
        const py = (startY + r)   * size;
        c.save();
        c.globalAlpha = canUse ? 1 : 0.3;
        c.shadowColor = def.glow;
        c.shadowBlur  = 6;
        const g = c.createLinearGradient(px, py, px+size, py+size);
        g.addColorStop(0, lighten(def.color, 0.15));
        g.addColorStop(1, darken(def.color, 0.15));
        c.fillStyle = g;
        c.fillRect(px + 1, py + 1, size - 2, size - 2);
        c.restore();
      });
    });
  }

  /* ---- Line clear flash ---- */
  function flashRows(rows) {
    const br = canvas.getBoundingClientRect();
    rows.forEach(r => {
      const el = document.createElement('div');
      el.className = 'line-flash';
      el.style.cssText = `
        position:fixed;
        left:${br.left}px; width:${br.width}px;
        top:${br.top + r * cellSize}px; height:${cellSize}px;
      `;
      document.body.appendChild(el);
      el.addEventListener('animationend', () => el.remove());
    });
  }

  return { init, render, renderNext, renderHold, flashRows, getCell, getBoardRect };
})();

/* ============================================================
   GAME STATE
   ============================================================ */
const GameState = (() => {
  let state;

  function createBoard() {
    return Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  }

  function createBag() {
    // 7-bag randomiser
    const bag = [...PIECE_TYPES];
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    return bag;
  }

  function getNextPiece(s) {
    if (s.bag.length < 4) s.bag.push(...createBag());
    return s.bag.shift();
  }

  function init(difficulty) {
    const bag  = [...createBag(), ...createBag()];
    const diff = DIFF_SETTINGS[difficulty] || DIFF_SETTINGS.normal;

    state = {
      board:          createBoard(),
      bag,
      current:        null,
      queue:          [],       // next 3
      hold:           null,
      holdUsed:       false,

      score:          0,
      hiScore:        loadHiScore(),
      level:          1,
      lines:          0,
      combo:          0,
      comboTimer:     0,
      bestCombo:      0,

      // Warp mechanic
      warpCharges:    WARP_MAX,
      warpRecharge:   0,        // ms toward next charge
      warpHistory:    [],       // array of board snapshots
      warpFlashing:   false,

      // Energy mechanic
      energy:         0,
      powerupReady:   false,

      // Game flow
      difficulty,
      diff,
      dropInterval:   diff.startSpeed,
      dropTimer:      0,
      lastTime:       0,
      paused:         false,
      gameOver:       false,
      started:        false,

      // Stats
      stats: { I:0, O:0, T:0, S:0, Z:0, J:0, L:0, totalClears:0, maxCombo:0, warpCount:0 },
    };

    // Fill queue
    state.queue = [getNextPiece(state), getNextPiece(state), getNextPiece(state)];
    spawnPiece(state);
    return state;
  }

  function spawnPiece(s) {
    const type  = s.queue.shift();
    s.queue.push(getNextPiece(s));
    s.current   = new Piece(type);
    s.holdUsed  = false;
    s.stats[type]++;

    // Save warp snapshot BEFORE new piece lands
    saveWarpSnapshot(s);

    if (collides(s.board, s.current.shape, s.current.x, s.current.y)) {
      s.gameOver = true;
      s.current  = null;
    }
  }

  function saveWarpSnapshot(s) {
    s.warpHistory.unshift({
      board:  deepClone(s.board),
      score:  s.score,
      level:  s.level,
      lines:  s.lines,
      energy: s.energy,
      combo:  s.combo,
      queue:  [...s.queue],
    });
    if (s.warpHistory.length > WARP_HISTORY) s.warpHistory.pop();
  }

  function tryMove(dx, dy) {
    const s = state;
    if (!s.current || s.paused || s.gameOver) return false;
    if (!collides(s.board, s.current.shape, s.current.x + dx, s.current.y + dy)) {
      s.current.x += dx;
      s.current.y += dy;
      return true;
    }
    return false;
  }

  function tryRotate() {
    const s = state;
    if (!s.current || s.paused || s.gameOver) return false;
    return s.current.rotate(s.board);
  }

  function hardDrop() {
    const s = state;
    if (!s.current || s.paused || s.gameOver) return;
    let dropped = 0;
    while (!collides(s.board, s.current.shape, s.current.x, s.current.y + 1)) {
      s.current.y++;
      dropped++;
    }
    s.score += dropped * 2;
    lock();
  }

  function softDrop() {
    if (!tryMove(0, 1)) lock();
  }

  function lock() {
    const s = state;
    if (!s.current) return;

    // Place piece on board
    s.current.shape.forEach((row, r) => {
      row.forEach((v, c) => {
        if (!v) return;
        const by = s.current.y + r;
        const bx = s.current.x + c;
        if (by >= 0) s.board[by][bx] = { color: s.current.color, glow: s.current.glow };
      });
    });

    // Check line clears
    const fullRows = [];
    for (let r = ROWS - 1; r >= 0; r--) {
      if (s.board[r].every(cell => cell !== null)) fullRows.push(r);
    }

    if (fullRows.length > 0) {
      clearLines(fullRows);
    } else {
      // No clear = reset combo
      if (s.combo > 0 && performance.now() > s.comboTimer) {
        s.combo = 0;
      }
      spawnPiece(s);
    }
  }

  function clearLines(rows) {
    const s  = state;
    const n  = rows.length;

    // Sort descending so we remove from bottom up
    rows.sort((a, b) => b - a);
    rows.forEach(r => {
      s.board.splice(r, 1);
      s.board.unshift(Array(COLS).fill(null));
    });

    s.lines += n;
    s.stats.totalClears++;

    // Combo
    s.combo++;
    s.comboTimer = performance.now() + COMBO_TIMEOUT;
    if (s.combo > s.stats.maxCombo) {
      s.stats.maxCombo = s.combo;
      s.bestCombo = s.combo;
    }

    // Score
    const base  = (LINE_SCORES[n] || 0) * s.level;
    const multi = s.diff.pointsMult;
    const bonus  = s.combo > 1 ? Math.floor(50 * (s.combo - 1) * s.level) : 0;
    const earned = Math.round((base + bonus) * multi);
    s.score += earned;

    // Energy
    s.energy = Math.min(ENERGY_MAX, s.energy + ENERGY_PER_LINE[n]);
    s.powerupReady = (s.energy >= ENERGY_MAX);

    // Level
    const prevLevel = s.level;
    s.level = Math.floor(s.lines / 10) + 1;
    s.dropInterval = Math.max(80, s.diff.startSpeed - (s.level - 1) * s.diff.speedIncrement);

    spawnPiece(s);

    return { rows, n, earned, bonus, prevLevel, newLevel: s.level };
  }

  function useHold() {
    const s = state;
    if (!s.current || s.holdUsed || s.paused || s.gameOver) return false;
    const type = s.current.type;
    if (s.hold) {
      s.queue.unshift(s.hold);
    } else {
      s.queue.unshift(getNextPiece(s));
    }
    s.hold    = type;
    s.holdUsed = true;
    spawnPiece(s);
    return true;
  }

  function useWarp() {
    const s = state;
    if (s.warpCharges <= 0 || s.paused || s.gameOver) return false;
    if (s.warpHistory.length === 0) return false;

    const snap = s.warpHistory.shift();
    s.board  = snap.board;
    s.score  = snap.score;
    s.level  = snap.level;
    s.lines  = snap.lines;
    s.energy = snap.energy;
    s.combo  = snap.combo;
    s.queue  = snap.queue;
    s.dropInterval = Math.max(80, s.diff.startSpeed - (s.level-1) * s.diff.speedInterval);

    s.warpCharges--;
    s.warpFlashing = true;
    s.stats.warpCount++;
    setTimeout(() => { s.warpFlashing = false; }, 600);
    spawnPiece(s);
    return true;
  }

  function usePowerup() {
    const s = state;
    if (!s.powerupReady || s.paused || s.gameOver) return false;

    // NUKE — clear the bottom 4 rows
    const nukeRows = [ROWS-1, ROWS-2, ROWS-3, ROWS-4];
    nukeRows.forEach(r => {
      s.board.splice(r, 1);
      s.board.unshift(Array(COLS).fill(null));
    });

    s.energy = 0;
    s.powerupReady = false;
    s.score += 400 * s.level;
    return nukeRows;
  }

  function update(delta) {
    const s = state;
    if (s.paused || s.gameOver || !s.current) return;

    // Drop timer
    s.dropTimer += delta;
    if (s.dropTimer >= s.dropInterval) {
      s.dropTimer = 0;
      if (!tryMove(0, 1)) lock();
    }

    // Warp recharge
    if (s.warpCharges < WARP_MAX) {
      s.warpRecharge += delta;
      if (s.warpRecharge >= WARP_RECHARGE) {
        s.warpRecharge = 0;
        s.warpCharges++;
      }
    }

    // Combo decay timer
    if (s.combo > 0 && performance.now() > s.comboTimer) {
      s.combo = 0;
    }
  }

  function loadHiScore() {
    return parseInt(localStorage.getItem('chronoblocks_hi') || '0', 10);
  }
  function saveHiScore(score) {
    localStorage.setItem('chronoblocks_hi', score);
  }

  function get() { return state; }

  return { init, get, tryMove, tryRotate, hardDrop, softDrop, useHold, useWarp, usePowerup, update, saveHiScore };
})();

/* ============================================================
   UI LAYER
   ============================================================ */
const UI = (() => {
  const els = {};

  function init() {
    const ids = [
      'score-display','hiscore-display','level-display','lines-display',
      'combo-display','combo-bar','warp-charges','warp-recharge-bar',
      'energy-bar','energy-label-inner','btn-powerup','powerup-name',
      'stats-list','hs-value','score-popups',
      'go-score','go-level','go-lines','go-combo','go-newrecord',
    ];
    ids.forEach(id => { els[id] = document.getElementById(id); });
  }

  function update(state) {
    if (!state) return;

    // Score (animated bump)
    const scoreEl = els['score-display'];
    const newScore = state.score.toString();
    if (scoreEl.textContent !== newScore) {
      scoreEl.textContent = newScore;
      scoreEl.classList.remove('bump');
      void scoreEl.offsetWidth;
      scoreEl.classList.add('bump');
    }

    els['hiscore-display'].textContent = Math.max(state.score, state.hiScore);
    els['level-display'].textContent   = state.level;
    els['lines-display'].textContent   = state.lines;

    // Combo
    const combo = state.combo;
    els['combo-display'].textContent   = `×${combo || 1}`;
    // Combo bar decays
    if (combo > 0) {
      const remaining = Math.max(0, state.comboTimer - performance.now());
      const pct = remaining / COMBO_TIMEOUT;
      els['combo-bar'].style.transform = `scaleX(${pct})`;
    } else {
      els['combo-bar'].style.transform = 'scaleX(0)';
    }

    // Warp
    const charges = els['warp-charges'];
    [...charges.children].forEach((el, i) => {
      el.classList.toggle('filled', i < state.warpCharges);
    });
    const rechargePct = state.warpCharges < WARP_MAX
      ? (state.warpRecharge / WARP_RECHARGE) * 100 : 0;
    els['warp-recharge-bar'].style.width = rechargePct + '%';

    // Energy
    const ePct = (state.energy / ENERGY_MAX) * 100;
    els['energy-bar'].style.width = ePct + '%';
    els['energy-label-inner'].textContent = Math.round(ePct) + '%';
    const btn = els['btn-powerup'];
    if (state.powerupReady) {
      btn.classList.remove('disabled');
      els['powerup-name'].textContent = '⚡ NUKE [X]';
      btn.style.animation = 'combo-pulse 0.8s ease-in-out infinite';
    } else {
      btn.classList.add('disabled');
      els['powerup-name'].textContent = 'CHARGE';
      btn.style.animation = '';
    }

    // Stats
    const s = state.stats;
    els['stats-list'].innerHTML = Object.entries({
      'CLEARS': s.totalClears,
      'MAX COMBO': s.maxCombo,
      'WARPS': s.warpCount,
    }).map(([k,v]) => `<div>${k}<span>${v}</span></div>`).join('');
  }

  function showPopup(text, x, y, color = '#00e5ff', size = 18) {
    const el = document.createElement('div');
    el.className = 'score-popup';
    el.textContent = text;
    el.style.cssText = `left:${x}px;top:${y}px;color:${color};font-size:${size}px;
      text-shadow:0 0 8px ${color};`;
    els['score-popups'].appendChild(el);
    el.addEventListener('animationend', () => el.remove());
  }

  function updateHiScore(score) {
    els['hs-value'].textContent = score.toString().padStart(6, '0');
  }

  function showGameOver(state, isNewRecord) {
    els['go-score'].textContent = state.score;
    els['go-level'].textContent = state.level;
    els['go-lines'].textContent = state.lines;
    els['go-combo'].textContent = state.bestCombo;
    els['go-newrecord'].classList.toggle('hidden', !isNewRecord);
  }

  return { init, update, showPopup, updateHiScore, showGameOver };
})();

/* ============================================================
   SCREEN MANAGER
   ============================================================ */
const Screens = (() => {
  const screens = {};
  function init() {
    ['start','game','gameover'].forEach(id => {
      screens[id] = document.getElementById(`screen-${id}`);
    });
  }
  function show(id) {
    Object.values(screens).forEach(s => s.classList.remove('active'));
    if (screens[id]) screens[id].classList.add('active');
  }
  return { init, show };
})();

/* ============================================================
   MAIN GAME CONTROLLER
   ============================================================ */
const Game = (() => {
  let animId    = null;
  let difficulty = 'normal';
  let soundEnabled = true;
  let lastLineClearResult = null;

  function init() {
    AudioEngine.init();
    Screens.init();
    UI.init();

    // Canvas init
    const gc = document.getElementById('game-canvas');
    const nc = document.getElementById('next-canvas');
    const hc = document.getElementById('hold-canvas');
    Renderer.init(gc, nc, hc);
    ParticleSystem.init(document.getElementById('particle-canvas'));

    // Warp flash overlay
    const wf = document.createElement('div');
    wf.id = 'warp-flash';
    document.body.appendChild(wf);

    // High score on start
    UI.updateHiScore(parseInt(localStorage.getItem('chronoblocks_hi') || '0', 10));

    // Difficulty buttons
    document.querySelectorAll('.diff-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.diff-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        difficulty = btn.dataset.diff;
        AudioEngine.resume();
      });
    });

    // Start button
    document.getElementById('btn-start').addEventListener('click', startGame);
    document.getElementById('btn-restart').addEventListener('click', startGame);
    document.getElementById('btn-menu').addEventListener('click', () => {
      stopLoop();
      Screens.show('start');
    });
    document.getElementById('btn-pause').addEventListener('click', togglePause);
    document.getElementById('btn-resume').addEventListener('click', togglePause);
    document.getElementById('btn-sound').addEventListener('click', toggleSound);
    document.getElementById('btn-powerup').addEventListener('click', () => {
      AudioEngine.resume();
      activatePowerup();
    });

    // Keyboard
    document.addEventListener('keydown', handleKey);

    // Touch controls
    setupTouchControls();

    Screens.show('start');
  }

  function startGame() {
    stopLoop();
    AudioEngine.resume();
    GameState.init(difficulty);
    lastLineClearResult = null;
    Screens.show('game');
    requestAnimationFrame(loop);
  }

  function stopLoop() {
    if (animId) { cancelAnimationFrame(animId); animId = null; }
  }

  function loop(ts) {
    const state = GameState.get();
    if (!state) return;

    const delta = ts - (state.lastTime || ts);
    state.lastTime = ts;

    GameState.update(delta);

    Renderer.render(state);
    Renderer.renderNext(state.queue);
    Renderer.renderHold(state.hold, !state.holdUsed);
    UI.update(state);

    // Warp flash DOM
    document.getElementById('warp-flash').classList.toggle('active', !!state.warpFlashing);

    if (state.gameOver) {
      handleGameOver(state);
      return;
    }

    animId = requestAnimationFrame(loop);
  }

  function handleGameOver(state) {
    AudioEngine.gameover();
    const newRecord = state.score > state.hiScore;
    if (newRecord) {
      GameState.saveHiScore(state.score);
      UI.updateHiScore(state.score);
    }
    UI.showGameOver(state, newRecord);
    setTimeout(() => Screens.show('gameover'), 800);
  }

  function handleKey(e) {
    const state = GameState.get();
    if (!state) return;
    AudioEngine.resume();

    // Start screen spacebar
    if (Screens && document.getElementById('screen-start').classList.contains('active')) {
      if (e.code === 'Space') { e.preventDefault(); startGame(); }
      return;
    }

    if (state.gameOver) return;

    switch (e.code) {
      case 'ArrowLeft':
        e.preventDefault();
        if (GameState.tryMove(-1, 0)) AudioEngine.move();
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (GameState.tryMove(1, 0)) AudioEngine.move();
        break;
      case 'ArrowDown':
        e.preventDefault();
        GameState.softDrop();
        break;
      case 'ArrowUp':
        e.preventDefault();
        if (GameState.tryRotate()) AudioEngine.rotate();
        break;
      case 'Space':
        e.preventDefault();
        AudioEngine.drop();
        GameState.hardDrop();
        afterLock(state);
        break;
      case 'KeyC':
      case 'ShiftLeft':
        e.preventDefault();
        GameState.useHold();
        break;
      case 'KeyZ':
        e.preventDefault();
        activateWarp();
        break;
      case 'KeyX':
        e.preventDefault();
        activatePowerup();
        break;
      case 'KeyP':
      case 'Escape':
        e.preventDefault();
        togglePause();
        break;
      case 'KeyM':
        e.preventDefault();
        toggleSound();
        break;
    }
  }

  function afterLock(state) {
    // Called immediately after hardDrop — check if lines were cleared
    // Lines are cleared synchronously in hardDrop → lock → clearLines
    // We handle visual feedback in the next frame via lastLineClearResult
  }

  // Patch GameState.clearLines to emit events
  const origUpdate = GameState.update.bind(GameState);

  // We'll intercept clear lines results by monkey-patching at a higher level
  // Instead, we observe state changes:
  let prevLines = 0;
  let prevScore = 0;

  const origRender = Renderer.render.bind(Renderer);
  Renderer.render = function(state) {
    // Check if lines cleared this frame
    if (state && !state.paused && !state.gameOver) {
      if (state.lines > prevLines) {
        const cleared = state.lines - prevLines;
        onLinesCleared(state, cleared);
      }
      if (state.level > Math.floor(prevLines / 10) + 1) {
        AudioEngine.levelup();
      }
      prevLines = state.lines;
      prevScore = state.score;
    }
    origRender(state);
  };

  function onLinesCleared(state, n) {
    // Sound
    const soundFns = [null, AudioEngine.clear1, AudioEngine.clear2, AudioEngine.clear3, AudioEngine.clear4];
    if (soundFns[n]) soundFns[n]();
    if (state.combo > 1) AudioEngine.combo();

    // Particles
    const br = Renderer.getBoardRect();
    const cell = Renderer.getCell();

    // Flash effect and particles for each cleared row
    // We can't easily get exact row indices here since board was already modified
    // So we approximate by doing a general board-center burst
    for (let i = 0; i < n; i++) {
      ParticleSystem.lineClear(br.x, br.y, cell, br.h / 2 + (i - n/2) * cell * 2);
    }

    // Score popup
    const earned = state.score - prevScore;
    if (earned > 0) {
      const cx = br.x + br.w / 2;
      const cy = br.y + br.h / 2;
      UI.showPopup(`+${earned}`, cx - 30, cy, '#00e5ff', 20);
    }

    // Line name popup
    const name = LINE_NAMES[n];
    if (name) {
      const cx = br.x + br.w / 2;
      const cy = br.y + br.h / 2 + 30;
      const colors = ['','#8ab0d0','#00e676','#d500f9','#ffea00'];
      UI.showPopup(name, cx - name.length * 5, cy, colors[n], 16);
    }

    // Combo popup
    if (state.combo > 1) {
      const br2 = Renderer.getBoardRect();
      UI.showPopup(`COMBO ×${state.combo}!`, br2.x + 10, br2.y + br2.h * 0.3, '#ff6d00', 18);
    }

    // Tetris special
    if (n === 4) {
      const br2 = Renderer.getBoardRect();
      UI.showPopup('⚡ TETRIS!', br2.x + br2.w/2 - 40, br2.y + br2.h * 0.4, '#ffea00', 22);
    }
  }

  function activateWarp() {
    const state = GameState.get();
    if (!state || state.warpCharges <= 0) {
      // Flash red warp section
      document.querySelector('.warp-section').style.borderColor = '#ff1744';
      setTimeout(() => document.querySelector('.warp-section').style.borderColor = '', 300);
      return;
    }
    if (GameState.useWarp()) {
      AudioEngine.warp();
      const br = Renderer.getBoardRect();
      ParticleSystem.warpEffect(br.x, br.y, br.w, br.h);
      UI.showPopup('⏪ TIME WARP', br.x + br.w/2 - 50, br.y + 50, '#b388ff', 20);
      prevLines = GameState.get().lines;
      prevScore = GameState.get().score;
    }
  }

  function activatePowerup() {
    const state = GameState.get();
    if (!state || !state.powerupReady) return;
    const rows = GameState.usePowerup();
    if (rows) {
      AudioEngine.powerup();
      const br = Renderer.getBoardRect();
      ParticleSystem.powerupEffect(br.x, br.y, br.w, br.h);
      UI.showPopup('💥 NUKE!', br.x + br.w/2 - 30, br.y + 80, '#00e676', 24);
      prevLines = GameState.get().lines;
      prevScore = GameState.get().score;
    }
  }

  function togglePause() {
    const state = GameState.get();
    if (!state || state.gameOver) return;
    state.paused = !state.paused;
    document.getElementById('overlay-pause').classList.toggle('hidden', !state.paused);
    if (!state.paused) {
      state.lastTime = performance.now();
      animId = requestAnimationFrame(loop);
    }
  }

  function toggleSound() {
    soundEnabled = AudioEngine.toggle();
    document.getElementById('btn-sound').textContent = soundEnabled ? '🔊' : '🔇';
  }

  function setupTouchControls() {
    // Create touch control overlay
    const tc = document.createElement('div');
    tc.id = 'touch-controls';
    tc.innerHTML = `
      <div class="touch-row">
        <button class="touch-btn" id="tc-hold">HOLD</button>
        <button class="touch-btn wide" id="tc-rotate">↑ ROTATE</button>
        <button class="touch-btn warp" id="tc-warp">⏪</button>
      </div>
      <div class="touch-row">
        <button class="touch-btn" id="tc-left">←</button>
        <button class="touch-btn wide" id="tc-drop">⬇ DROP</button>
        <button class="touch-btn" id="tc-right">→</button>
      </div>
      <div class="touch-row">
        <button class="touch-btn energy" id="tc-powerup">⚡ NUKE</button>
        <button class="touch-btn wide" id="tc-harddrop">HARD DROP</button>
        <button class="touch-btn" id="tc-pause">⏸</button>
      </div>
    `;
    document.body.appendChild(tc);

    const bindings = {
      'tc-left':     () => { AudioEngine.resume(); if(GameState.tryMove(-1,0)) AudioEngine.move(); },
      'tc-right':    () => { AudioEngine.resume(); if(GameState.tryMove(1,0))  AudioEngine.move(); },
      'tc-rotate':   () => { AudioEngine.resume(); if(GameState.tryRotate())   AudioEngine.rotate(); },
      'tc-drop':     () => { AudioEngine.resume(); GameState.softDrop(); },
      'tc-harddrop': () => { AudioEngine.resume(); AudioEngine.drop(); GameState.hardDrop(); },
      'tc-hold':     () => { AudioEngine.resume(); GameState.useHold(); },
      'tc-warp':     () => { AudioEngine.resume(); activateWarp(); },
      'tc-powerup':  () => { AudioEngine.resume(); activatePowerup(); },
      'tc-pause':    () => { AudioEngine.resume(); togglePause(); },
    };

    Object.entries(bindings).forEach(([id, fn]) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('touchstart', e => { e.preventDefault(); fn(); }, { passive: false });
        el.addEventListener('mousedown',  e => { e.preventDefault(); fn(); });
      }
    });

    // Swipe detection on game canvas
    let touchStartX, touchStartY, touchStartTime;
    const gc = document.getElementById('game-canvas');

    gc.addEventListener('touchstart', e => {
      touchStartX    = e.touches[0].clientX;
      touchStartY    = e.touches[0].clientY;
      touchStartTime = Date.now();
    }, { passive: true });

    gc.addEventListener('touchend', e => {
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      const dt = Date.now() - touchStartTime;
      const absDx = Math.abs(dx), absDy = Math.abs(dy);

      if (dt < 250 && absDx < 10 && absDy < 10) {
        // Tap = rotate
        if (GameState.tryRotate()) AudioEngine.rotate();
      } else if (absDy > absDx && dy > 40) {
        // Swipe down = hard drop
        AudioEngine.drop(); GameState.hardDrop();
      }
    }, { passive: true });
  }

  return { init };
})();

/* ============================================================
   BOOTSTRAP
   ============================================================ */
window.addEventListener('DOMContentLoaded', () => Game.init());
