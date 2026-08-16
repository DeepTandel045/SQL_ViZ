// ============================================================
//  SQL JOIN Visualizer — app.js
//  Data, state, table editor, query display, venn diagram
// ============================================================

'use strict';

// ─────────────────────────────────────────────
//  🌟 MAGICAL AUDIO ENGINE
// ─────────────────────────────────────────────
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
let soundEnabled = true;

function playMagicPop() {
  if (!soundEnabled || audioCtx.state === 'suspended') return;
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();

  osc.type = 'sine';
  osc.frequency.setValueAtTime(800, audioCtx.currentTime); // High pitch start
  osc.frequency.exponentialRampToValueAtTime(1200, audioCtx.currentTime + 0.1);

  gainNode.gain.setValueAtTime(0.08, audioCtx.currentTime);
  gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);

  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);

  osc.start();
  osc.stop(audioCtx.currentTime + 0.15);
}

function playCompletionChime() {
  if (!soundEnabled || audioCtx.state === 'suspended') return;
  const osc = audioCtx.createOscillator();
  const gainNode = audioCtx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(440, audioCtx.currentTime); // A4
  osc.frequency.setValueAtTime(554.37, audioCtx.currentTime + 0.1); // C#5
  osc.frequency.setValueAtTime(659.25, audioCtx.currentTime + 0.2); // E5

  gainNode.gain.setValueAtTime(0, audioCtx.currentTime);
  gainNode.gain.linearRampToValueAtTime(0.1, audioCtx.currentTime + 0.1);
  gainNode.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 1.0);

  osc.connect(gainNode);
  gainNode.connect(audioCtx.destination);

  osc.start();
  osc.stop(audioCtx.currentTime + 1.0);
}

function toggleSound(btn) {
  soundEnabled = !soundEnabled;
  if (soundEnabled) {
    btn.textContent = 'ON 🎵';
    btn.style.background = 'var(--emerald)';
    btn.style.color = 'var(--bg-layer1)';
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } else {
    btn.textContent = 'OFF 🔇';
    btn.style.background = 'rgba(255,255,255,0.1)';
    btn.style.color = 'rgba(255,255,255,0.5)';
  }
}

// ─────────────────────────────────────────────
//  DEFAULT TABLE DATA
// ─────────────────────────────────────────────
const DEFAULT_TABLES = {
  1: {
    name: 'employees',
    columns: ['id', 'name', 'dept_id'],
    joinKey: 'dept_id',
    rows: [
      [1, 'Aarav', 10],
      [2, 'Priya', 20],
      [3, 'Rohan', 10],
      [4, 'Sneha', 30],
      [5, 'Vikram', 40],
    ]
  },
  2: {
    name: 'departments',
    columns: ['dept_id', 'dept_name', 'location'],
    joinKey: 'dept_id',
    rows: [
      [10, 'Engineering', 'Bangalore'],
      [20, 'Marketing', 'Mumbai'],
      [30, 'HR', 'Delhi'],
      [50, 'Finance', 'Hyderabad'],
    ]
  }
};

// ─────────────────────────────────────────────
//  APP STATE
// ─────────────────────────────────────────────
const state = {
  tables: {
    1: JSON.parse(JSON.stringify(DEFAULT_TABLES[1])),
    2: JSON.parse(JSON.stringify(DEFAULT_TABLES[2]))
  },
  currentJoin: 'INNER',
  opMode: 'JOIN',          // 'JOIN' | 'QUERY' | 'SET'
  currentQueryOp: 'WHERE',
  currentSetOp: 'UNION',
  queryParams: {
    whereCol: '', whereOp: '=', whereVal: '',
    orderByCol: '', orderByDir: 'ASC',
    groupByCol: '', aggFunc: 'COUNT', aggCol: '',
    havingOp: '>', havingVal: '1',
    limitN: 3, offsetN: 0,
    distinctCol: '',
  },
  speed: 3,
  editingTable: null,
};

// ─────────────────────────────────────────────
//  SPEED MAPPING  (ms delay per step)
// ─────────────────────────────────────────────
const SPEED_MAP = {
  1: { ms: 2200, label: 'Very Slow' },
  2: { ms: 1400, label: 'Slow' },
  3: { ms: 850, label: 'Normal' },
  4: { ms: 450, label: 'Fast' },
  5: { ms: 180, label: 'Very Fast' },
};

function getStepDelay() { return SPEED_MAP[state.speed].ms; }

// ─────────────────────────────────────────────
//  FONT SCALE CONTROL
// ─────────────────────────────────────────────
function initFontScale() {
  const saved = localStorage.getItem('fontScale');
  const scale = saved ? parseFloat(saved) : 1;
  applyFontScale(scale);
  const slider = document.getElementById('fontScaleSlider');
  if (slider) slider.value = scale;
}

function updateFontScale(scale) {
  scale = parseFloat(scale);
  applyFontScale(scale);
  localStorage.setItem('fontScale', scale);
}

function applyFontScale(scale) {
  document.documentElement.style.setProperty('--font-scale', scale);
  const percent = Math.round(scale * 100);
  const display = document.getElementById('fontScaleDisplay');
  if (display) display.textContent = `Size: ${percent}%`;
  const fill = document.getElementById('fontScaleFill');
  if (fill) {
    const slider = document.getElementById('fontScaleSlider');
    const percent_slider = ((scale - 0.7) / (1.5 - 0.7)) * 100;
    fill.style.width = percent_slider + '%';
  }
}

// ─────────────────────────────────────────────
//  SQL QUERY TEMPLATES
// ─────────────────────────────────────────────
const QUERY_TEMPLATES = {
  INNER: (t1, t2, k1, k2) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-tbl">a</span>.<span class="sql-col">*</span>, <span class="sql-tbl">b</span>.<span class="sql-col">*</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t1}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">a</span>\n` +
    `<span class="sql-kw">INNER JOIN</span> <span class="sql-tbl">${t2}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">b</span>\n` +
    `  <span class="sql-kw">ON</span> <span class="sql-tbl">a</span>.<span class="sql-col">${k1}</span> <span class="sql-op">=</span> <span class="sql-tbl">b</span>.<span class="sql-col">${k2}</span>`,

  LEFT: (t1, t2, k1, k2) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-tbl">a</span>.<span class="sql-col">*</span>, <span class="sql-tbl">b</span>.<span class="sql-col">*</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t1}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">a</span>\n` +
    `<span class="sql-kw">LEFT JOIN</span> <span class="sql-tbl">${t2}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">b</span>\n` +
    `  <span class="sql-kw">ON</span> <span class="sql-tbl">a</span>.<span class="sql-col">${k1}</span> <span class="sql-op">=</span> <span class="sql-tbl">b</span>.<span class="sql-col">${k2}</span>`,

  RIGHT: (t1, t2, k1, k2) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-tbl">a</span>.<span class="sql-col">*</span>, <span class="sql-tbl">b</span>.<span class="sql-col">*</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t1}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">a</span>\n` +
    `<span class="sql-kw">RIGHT JOIN</span> <span class="sql-tbl">${t2}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">b</span>\n` +
    `  <span class="sql-kw">ON</span> <span class="sql-tbl">a</span>.<span class="sql-col">${k1}</span> <span class="sql-op">=</span> <span class="sql-tbl">b</span>.<span class="sql-col">${k2}</span>`,

  FULL: (t1, t2, k1, k2) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-tbl">a</span>.<span class="sql-col">*</span>, <span class="sql-tbl">b</span>.<span class="sql-col">*</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t1}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">a</span>\n` +
    `<span class="sql-kw">FULL OUTER JOIN</span> <span class="sql-tbl">${t2}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">b</span>\n` +
    `  <span class="sql-kw">ON</span> <span class="sql-tbl">a</span>.<span class="sql-col">${k1}</span> <span class="sql-op">=</span> <span class="sql-tbl">b</span>.<span class="sql-col">${k2}</span>`,

  CROSS: (t1, t2) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-tbl">a</span>.<span class="sql-col">*</span>, <span class="sql-tbl">b</span>.<span class="sql-col">*</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t1}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">a</span>\n` +
    `<span class="sql-kw">CROSS JOIN</span> <span class="sql-tbl">${t2}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">b</span><span class="sql-cm">  -- No ON clause</span>`,

  SELF: (t1, k1) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-tbl">a</span>.<span class="sql-col">*</span>, <span class="sql-tbl">b</span>.<span class="sql-col">*</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t1}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">a</span>\n` +
    `<span class="sql-kw">INNER JOIN</span> <span class="sql-tbl">${t1}</span> <span class="sql-kw">AS</span> <span class="sql-tbl">b</span>  <span class="sql-cm">-- same table!</span>\n` +
    `  <span class="sql-kw">ON</span> <span class="sql-tbl">a</span>.<span class="sql-col">${k1}</span> <span class="sql-op">=</span> <span class="sql-tbl">b</span>.<span class="sql-col">${k1}</span> <span class="sql-kw">AND</span> <span class="sql-tbl">a</span>.<span class="sql-col">id</span> <span class="sql-op">!=</span> <span class="sql-tbl">b</span>.<span class="sql-col">id</span>`,
};

// ─────────────────────────────────────────────
//  QUERY OPERATION TEMPLATES
// ─────────────────────────────────────────────
const QUERY_OP_TEMPLATES = {
  WHERE: (t, col, op, val) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">*</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t}</span>\n` +
    `<span class="sql-kw">WHERE</span>  <span class="sql-col">${col}</span> <span class="sql-op">${op}</span> <span class="sql-str">'${val}'</span>`,

  SELECT_COLS: (t, cols) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${cols}</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t}</span>`,

  ORDER_BY: (t, col, dir) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">*</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t}</span>\n` +
    `<span class="sql-kw">ORDER BY</span> <span class="sql-col">${col}</span> <span class="sql-op">${dir}</span>`,

  GROUP_BY: (t, col, agg, aggCol) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span>, <span class="sql-op">${agg}</span>(<span class="sql-col">${aggCol}</span>) <span class="sql-kw">AS</span> <span class="sql-col">agg_val</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t}</span>\n` +
    `<span class="sql-kw">GROUP BY</span> <span class="sql-col">${col}</span>`,

  HAVING: (t, col, agg, aggCol, op, val) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span>, <span class="sql-op">${agg}</span>(<span class="sql-col">${aggCol}</span>) <span class="sql-kw">AS</span> <span class="sql-col">agg_val</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t}</span>\n` +
    `<span class="sql-kw">GROUP BY</span> <span class="sql-col">${col}</span>\n` +
    `<span class="sql-kw">HAVING</span> <span class="sql-op">${agg}</span>(<span class="sql-col">${aggCol}</span>) <span class="sql-op">${op}</span> <span class="sql-str">${val}</span>`,

  DISTINCT: (t, col) =>
    `<span class="sql-kw">SELECT DISTINCT</span> <span class="sql-col">${col}</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t}</span>`,

  LIMIT: (t, n, off) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">*</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t}</span>\n` +
    `<span class="sql-kw">LIMIT</span>  <span class="sql-num">${n}</span>` +
    (off > 0 ? `  <span class="sql-kw">OFFSET</span> <span class="sql-num">${off}</span>` : ''),

  AGGREGATE: (t, agg, col) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-op">${agg}</span>(<span class="sql-col">${col}</span>) <span class="sql-kw">AS</span> <span class="sql-col">result</span>\n` +
    `<span class="sql-kw">FROM</span>   <span class="sql-tbl">${t}</span>`,
};

// ─────────────────────────────────────────────
//  SET OPERATION TEMPLATES
// ─────────────────────────────────────────────
const SET_OP_TEMPLATES = {
  UNION: (t1, t2, col) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span> <span class="sql-kw">FROM</span> <span class="sql-tbl">${t1}</span>\n` +
    `<span class="sql-kw">UNION</span>\n` +
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span> <span class="sql-kw">FROM</span> <span class="sql-tbl">${t2}</span>`,

  UNION_ALL: (t1, t2, col) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span> <span class="sql-kw">FROM</span> <span class="sql-tbl">${t1}</span>\n` +
    `<span class="sql-kw">UNION ALL</span>\n` +
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span> <span class="sql-kw">FROM</span> <span class="sql-tbl">${t2}</span>`,

  INTERSECT: (t1, t2, col) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span> <span class="sql-kw">FROM</span> <span class="sql-tbl">${t1}</span>\n` +
    `<span class="sql-kw">INTERSECT</span>\n` +
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span> <span class="sql-kw">FROM</span> <span class="sql-tbl">${t2}</span>`,

  EXCEPT: (t1, t2, col) =>
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span> <span class="sql-kw">FROM</span> <span class="sql-tbl">${t1}</span>\n` +
    `<span class="sql-kw">EXCEPT</span>\n` +
    `<span class="sql-kw">SELECT</span> <span class="sql-col">${col}</span> <span class="sql-kw">FROM</span> <span class="sql-tbl">${t2}</span>`,
};

// ─────────────────────────────────────────────
//  VENN DIAGRAM CONFIG
// ─────────────────────────────────────────────
const VENN_CONFIG = {
  // JOIN ops
  INNER: { intersect: 'rgba(100,255,180,0.5)', leftFull: 'rgba(0,200,255,0)', rightFull: 'rgba(255,90,130,0)', label: '⟕' },
  LEFT: { intersect: 'rgba(0,200,255,0.3)', leftFull: 'rgba(0,200,255,0.4)', rightFull: 'rgba(255,90,130,0)', label: '⟖' },
  RIGHT: { intersect: 'rgba(255,90,130,0.3)', leftFull: 'rgba(0,200,255,0)', rightFull: 'rgba(255,90,130,0.4)', label: '⟗' },
  FULL: { intersect: 'rgba(167,139,250,0.3)', leftFull: 'rgba(0,200,255,0.3)', rightFull: 'rgba(255,90,130,0.3)', label: '⟘' },
  CROSS: { intersect: 'rgba(255,166,60,0.4)', leftFull: 'rgba(255,166,60,0.2)', rightFull: 'rgba(255,166,60,0.2)', label: '✕' },
  SELF: { intersect: 'rgba(167,139,250,0.5)', leftFull: 'rgba(167,139,250,0.3)', rightFull: 'rgba(167,139,250,0.3)', label: '↺' },
  // Query ops (single circle lit)
  WHERE: { intersect: 'rgba(0,229,255,0.45)', leftFull: 'rgba(0,229,255,0.25)', rightFull: 'rgba(0,0,0,0)', label: 'σ' },
  SELECT_COLS: { intersect: 'rgba(0,255,159,0.45)', leftFull: 'rgba(0,255,159,0.2)', rightFull: 'rgba(0,0,0,0)', label: 'π' },
  ORDER_BY: { intersect: 'rgba(255,184,0,0.45)', leftFull: 'rgba(255,184,0,0.2)', rightFull: 'rgba(0,0,0,0)', label: '↕' },
  GROUP_BY: { intersect: 'rgba(191,95,255,0.45)', leftFull: 'rgba(191,95,255,0.2)', rightFull: 'rgba(0,0,0,0)', label: 'γ' },
  HAVING: { intersect: 'rgba(191,95,255,0.55)', leftFull: 'rgba(191,95,255,0.3)', rightFull: 'rgba(0,0,0,0)', label: 'σγ' },
  DISTINCT: { intersect: 'rgba(0,229,200,0.5)', leftFull: 'rgba(0,229,200,0.25)', rightFull: 'rgba(0,0,0,0)', label: 'δ' },
  LIMIT: { intersect: 'rgba(255,100,60,0.5)', leftFull: 'rgba(255,100,60,0.2)', rightFull: 'rgba(0,0,0,0)', label: '⊤' },
  AGGREGATE: { intersect: 'rgba(0,200,255,0.5)', leftFull: 'rgba(0,200,255,0.25)', rightFull: 'rgba(0,0,0,0)', label: 'Σ' },
  // Set ops (both circles)
  UNION: { intersect: 'rgba(0,229,255,0.35)', leftFull: 'rgba(0,229,255,0.3)', rightFull: 'rgba(255,90,130,0.3)', label: '∪' },
  UNION_ALL: { intersect: 'rgba(0,255,159,0.35)', leftFull: 'rgba(0,255,159,0.3)', rightFull: 'rgba(0,255,159,0.3)', label: '∪+' },
  INTERSECT: { intersect: 'rgba(191,95,255,0.55)', leftFull: 'rgba(191,95,255,0)', rightFull: 'rgba(191,95,255,0)', label: '∩' },
  EXCEPT: { intersect: 'rgba(0,200,255,0)', leftFull: 'rgba(0,200,255,0.45)', rightFull: 'rgba(255,90,130,0)', label: '−' },
};

// ─────────────────────────────────────────────
//  INIT
// ─────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  renderTables();
  updateQueryDisplay();
  updateVenn();
  updateOnCondition();
  initBgCanvas();
  updateSpeedDisplay(state.speed);
  document.getElementById('speedSlider').value = state.speed;
  populateColumnSelects();
  refreshQueryConfig();
  switchOpMode('JOIN');
});

// ─────────────────────────────────────────────
//  OPERATION MODE SWITCH
// ─────────────────────────────────────────────
function switchOpMode(mode) {
  _ensureViewMode();
  state.opMode = mode;
  // Update tab active states
  document.querySelectorAll('.op-mode-tab').forEach(t => t.classList.remove('active'));
  const tab = document.getElementById('tab' + mode);
  if (tab) tab.classList.add('active');

  // ── PLAYGROUND mode: show playground UI, hide visualizer ──
  const vizMain = document.getElementById('vizMainSection');
  const pgMain = document.getElementById('pgMainSection');
  const pgSide = document.getElementById('pgSidebarSection');

  if (mode === 'PLAYGROUND') {
    if (vizMain) vizMain.style.display = 'none';
    if (pgMain) pgMain.style.display = '';
    if (pgSide) pgSide.style.display = '';
    // Hide all visualizer sidebar sections
    ['joinOpsSection', 'queryOpsSection', 'setOpsSection', 'queryConfigSection'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
    const banner = document.getElementById('queryConfigBanner');
    if (banner) banner.style.display = 'none';
    if (typeof pgUpdateSidebarTables === 'function') pgUpdateSidebarTables();
    if (typeof pgRenderHistory === 'function') pgRenderHistory();
    return;  // skip visualizer logic below
  }

  // ── Back to visualizer mode ────────────────────────────────
  if (vizMain) vizMain.style.display = '';
  if (pgMain) pgMain.style.display = 'none';
  if (pgSide) pgSide.style.display = 'none';

  // Show/hide op sections
  const joinSection = document.getElementById('joinOpsSection');
  const querySection = document.getElementById('queryOpsSection');
  const setSection = document.getElementById('setOpsSection');

  joinSection.style.display = mode === 'JOIN' ? '' : 'none';
  querySection.style.display = mode === 'QUERY' ? '' : 'none';
  setSection.style.display = mode === 'SET' ? '' : 'none';

  // Show/hide table 2 panel (not needed for pure QUERY ops)
  const t2Panel = document.getElementById('table2Panel');
  const arrowPanel = document.querySelector('.join-arrow-panel');
  const stageEl = document.querySelector('.stage');

  if (mode === 'QUERY') {
    t2Panel.style.display = 'none';
    arrowPanel.style.display = 'none';
    if (stageEl) stageEl.classList.add('query-mode');
  } else {
    t2Panel.style.display = '';
    arrowPanel.style.display = '';
    if (stageEl) stageEl.classList.remove('query-mode');
  }

  updateQueryDisplay();
  updateVenn();
  updateOnCondition();
  populateColumnSelects();
  refreshQueryConfig();
  resetAnimation();
}

// ─────────────────────────────────────────────
//  SELECT QUERY OPERATION
// ─────────────────────────────────────────────
function selectQueryOp(btn) {
  _ensureViewMode();
  state.currentQueryOp = btn.dataset.op;
  document.querySelectorAll('.query-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('arrowLabel').textContent = state.currentQueryOp.replace('_', ' ');
  refreshQueryConfig();
  updateQueryDisplay();
  updateVenn();
  resetAnimation();
}

// ─────────────────────────────────────────────
//  SELECT SET OPERATION
// ─────────────────────────────────────────────
function selectSetOp(btn) {
  _ensureViewMode();
  state.currentSetOp = btn.dataset.op;
  document.querySelectorAll('.set-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('arrowLabel').textContent = state.currentSetOp.replace('_', ' ');
  updateQueryDisplay();
  updateVenn();
  updateOnCondition();
  refreshConfigBanner();
  resetAnimation();
}

// ─────────────────────────────────────────────
//  QUERY CONFIG BANNER — show/hide sections
// ─────────────────────────────────────────────
function refreshQueryConfig() {
  refreshConfigBanner();
}

function refreshConfigBanner() {
  const banner = document.getElementById('queryConfigBanner');
  if (!banner) return;
  const mode = state.opMode;

  // Hide all banner sections
  ['bannerJoinConfig', 'bannerCrossInfo',
    'bannerWhereConfig', 'bannerSelectColsConfig', 'bannerOrderByConfig',
    'bannerGroupByConfig', 'bannerHavingConfig', 'bannerDistinctConfig',
    'bannerLimitConfig', 'bannerAggregateConfig', 'bannerSetConfig']
    .forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });

  const icon = document.getElementById('qcbIcon');
  const title = document.getElementById('qcbTitle');

  if (mode === 'JOIN') {
    banner.style.display = '';
    if (state.currentJoin === 'CROSS') {
      document.getElementById('bannerCrossInfo').style.display = '';
      if (icon) icon.textContent = '✕';
      if (title) title.textContent = 'CROSS JOIN — NO CONDITION';
    } else {
      document.getElementById('bannerJoinConfig').style.display = '';
      const joinLabels = { INNER: '⟕', LEFT: '⟖', RIGHT: '⟗', FULL: '⟘', SELF: '↺' };
      if (icon) icon.textContent = joinLabels[state.currentJoin] || '⟕';
      if (title) title.textContent = 'CONFIGURE ' + state.currentJoin + ' JOIN';
      populateJoinKeySelects();
    }
  } else if (mode === 'QUERY') {
    banner.style.display = '';
    const op = state.currentQueryOp;
    const opLabels = { WHERE: 'σ', SELECT_COLS: 'π', ORDER_BY: '↕', GROUP_BY: 'γ', HAVING: 'σγ', DISTINCT: 'δ', LIMIT: '⊤', AGGREGATE: 'Σ' };
    const sectionMap = {
      WHERE: 'bannerWhereConfig', SELECT_COLS: 'bannerSelectColsConfig',
      ORDER_BY: 'bannerOrderByConfig', GROUP_BY: 'bannerGroupByConfig',
      HAVING: 'bannerHavingConfig', DISTINCT: 'bannerDistinctConfig',
      LIMIT: 'bannerLimitConfig', AGGREGATE: 'bannerAggregateConfig',
    };
    if (icon) icon.textContent = opLabels[op] || '⚙';
    if (title) title.textContent = 'CONFIGURE ' + op.replace('_', ' ');
    const sec = sectionMap[op];
    if (sec) { const el = document.getElementById(sec); if (el) el.style.display = ''; }
  } else if (mode === 'SET') {
    banner.style.display = '';
    const setLabels = { UNION: '∪', UNION_ALL: '∪+', INTERSECT: '∩', EXCEPT: '−' };
    if (icon) icon.textContent = setLabels[state.currentSetOp] || '∪';
    if (title) title.textContent = 'CONFIGURE ' + state.currentSetOp.replace('_', ' ');
    document.getElementById('bannerSetConfig').style.display = '';
    populateSetColSelect();
  } else {
    // PLAYGROUND or unknown — hide banner
    banner.style.display = 'none';
  }
}

function populateJoinKeySelects() {
  const t1 = state.tables[1], t2 = state.tables[2];
  const sel1 = document.getElementById('joinKey1Sel');
  const sel2 = document.getElementById('joinKey2Sel');
  if (sel1) {
    sel1.innerHTML = t1.columns.map(c => `<option value="${c}">${c}</option>`).join('');
    if (t1.columns.includes(t1.joinKey)) sel1.value = t1.joinKey;
  }
  if (sel2) {
    sel2.innerHTML = t2.columns.map(c => `<option value="${c}">${c}</option>`).join('');
    if (t2.columns.includes(t2.joinKey)) sel2.value = t2.joinKey;
  }
}

function populateSetColSelect() {
  const cols = state.tables[1].columns;
  const sel = document.getElementById('setColSel');
  if (!sel) return;
  const cur = sel.value;
  sel.innerHTML = cols.map(c => `<option value="${c}">${c}</option>`).join('');
  if (cols.includes(state.tables[1].joinKey)) sel.value = state.tables[1].joinKey;
  else if (cols.includes(cur)) sel.value = cur;
}

function onJoinKeyChange() {
  const sel1 = document.getElementById('joinKey1Sel');
  const sel2 = document.getElementById('joinKey2Sel');
  if (sel1) state.tables[1].joinKey = sel1.value;
  if (sel2) state.tables[2].joinKey = sel2.value;
  renderTables();
  updateQueryDisplay();
  updateOnCondition();
}

function onSetColChange() {
  const sel = document.getElementById('setColSel');
  if (sel) {
    state.tables[1].joinKey = sel.value;
    state.tables[2].joinKey = sel.value;
    renderTables(); // update key-column highlights
  }
  updateQueryDisplay();
}

// ─────────────────────────────────────────────
//  POPULATE COLUMN SELECTS FROM TABLE 1
// ─────────────────────────────────────────────
function populateColumnSelects() {
  const cols = state.tables[1].columns;
  const selectIds = ['whereColSel', 'orderByColSel', 'groupByColSel', 'distinctColSel',
    'aggColSel', 'selectColsSel', 'havingGroupColSel', 'havingAggColSel',
    'aggColSelAgg'];
  selectIds.forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    const cur = el.value;
    el.innerHTML = cols.map(c => `<option value="${c}">${c}</option>`).join('');
    if (cols.includes(cur)) el.value = cur;
  });
  // Also add '*' option for aggregate cols
  ['aggColSel', 'havingAggColSel', 'aggColSelAgg'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '<option value="*">*</option>' + cols.map(c => `<option value="${c}">${c}</option>`).join('');
  });
  // Multi-select for SELECT COLS
  const scEl = document.getElementById('selectColsSel');
  if (scEl) {
    scEl.innerHTML = cols.map(c => `<option value="${c}" selected>${c}</option>`).join('');
  }
  // Banner-specific selects
  populateJoinKeySelects();
  populateSetColSelect();
}

// ─────────────────────────────────────────────
//  GET CURRENT QUERY PARAMS FROM DOM
// ─────────────────────────────────────────────
function readQueryParams() {
  const p = state.queryParams;
  const g = id => { const el = document.getElementById(id); return el ? el.value : ''; };
  p.whereCol = g('whereColSel') || (state.tables[1].columns[0] || '');
  p.whereOp = g('whereOpSel') || '=';
  p.whereVal = g('whereValInput') || '';
  p.orderByCol = g('orderByColSel') || (state.tables[1].columns[0] || '');
  p.orderByDir = g('orderByDirSel') || 'ASC';
  p.groupByCol = g('groupByColSel') || (state.tables[1].columns[0] || '');
  if (state.currentQueryOp === 'AGGREGATE') {
    p.aggFunc = g('aggFuncSelAgg') || 'COUNT';
    p.aggCol = g('aggColSelAgg') || '*';
  } else {
    p.aggFunc = g('aggFuncSel') || 'COUNT';
    p.aggCol = g('aggColSel') || '*';
  }
  p.havingGroupCol = g('havingGroupColSel') || (state.tables[1].columns[0] || '');
  p.havingAggFunc = g('havingAggFuncSel') || 'COUNT';
  p.havingAggCol = g('havingAggColSel') || '*';
  p.havingOp = g('havingOpSel') || '>';
  p.havingVal = g('havingValInput') || '1';
  p.distinctCol = g('distinctColSel') || (state.tables[1].columns[0] || '');
  // Bug fix: parseInt('0') || 3 === 3, treating an explicit LIMIT 0 as invalid.
  // Use nullish-coalesce with explicit NaN check instead.
  const rawLimit = parseInt(g('limitNInput'));
  p.limitN = !isNaN(rawLimit) ? rawLimit : 3;
  const rawOffset = parseInt(g('offsetNInput'));
  p.offsetN = !isNaN(rawOffset) ? rawOffset : 0;
  // selected cols — multi-select
  const scEl = document.getElementById('selectColsSel');
  if (scEl) {
    p.selectedCols = Array.from(scEl.selectedOptions).map(o => o.value);
  } else {
    p.selectedCols = [...state.tables[1].columns];
  }
  return p;
}

// ─────────────────────────────────────────────
//  SELECT JOIN TYPE
// ─────────────────────────────────────────────
function selectJoin(btn) {
  _ensureViewMode();
  state.currentJoin = btn.dataset.join;
  document.querySelectorAll('#joinOpsSection .join-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  document.getElementById('arrowLabel').textContent = state.currentJoin + ' JOIN';
  updateQueryDisplay();
  updateVenn();
  updateOnCondition();
  refreshConfigBanner();

  // For SELF join, show same table label on both sides
  if (state.currentJoin === 'SELF') {
    document.getElementById('t2Name').textContent = state.tables[1].name + ' (alias b)';
  } else {
    document.getElementById('t2Name').textContent = state.tables[2].name;
  }

  resetAnimation();
}

// ─────────────────────────────────────────────
//  RENDER TABLES
// ─────────────────────────────────────────────
function renderTables() {
  renderTable(1);
  renderTable(2);
  clearResultTable();
}

function renderTable(num) {
  const tbl = state.tables[num];
  const el = document.getElementById('table' + num);
  document.getElementById('t' + num + 'Name').textContent =
    num === 2 && state.currentJoin === 'SELF'
      ? tbl.name + ' (alias b)'
      : tbl.name;

  let html = '<thead><tr>';
  tbl.columns.forEach(c => { html += `<th>${c}</th>`; });
  html += '</tr></thead><tbody>';

  tbl.rows.forEach((row, ri) => {
    html += `<tr id="t${num}r${ri}" class="data-row">`;
    tbl.columns.forEach((colName, ci) => {
      let cell;
      if (Array.isArray(row)) {
        cell = row[ci] !== undefined ? row[ci] : null;
      } else {
        cell = row[colName] !== undefined ? row[colName] : null;
      }
      const displayCell = cell === null ? 'NULL' : cell;
      const isKey = tbl.columns[ci] === tbl.joinKey;
      html += `<td class="${isKey ? 'key-col' : ''}">${displayCell}</td>`;
    });
    html += '</tr>';
  });
  html += '</tbody>';
  el.innerHTML = html;
}

function clearResultTable() {
  document.getElementById('resultTable').innerHTML = '';
  document.getElementById('resultCount').textContent = '0 rows';
}

// ─────────────────────────────────────────────
//  QUERY DISPLAY
// ─────────────────────────────────────────────
function updateQueryDisplay() {
  // Don't overwrite the textarea while the user is editing
  const area = document.getElementById('queryEditArea');
  if (area && area.style.display !== 'none') return;
  const t1 = state.tables[1];
  const t2 = state.tables[2];
  const p = readQueryParams();
  let sql = '';

  if (state.opMode === 'JOIN') {
    const k1 = t1.joinKey, k2 = t2.joinKey;
    const tmpl = QUERY_TEMPLATES[state.currentJoin];
    if (state.currentJoin === 'CROSS') sql = tmpl(t1.name, t2.name);
    else if (state.currentJoin === 'SELF') sql = tmpl(t1.name, k1);
    else sql = tmpl(t1.name, t2.name, k1, k2);
  } else if (state.opMode === 'QUERY') {
    const op = state.currentQueryOp;
    const tmpl = QUERY_OP_TEMPLATES[op];
    if (!tmpl) { sql = `<span class="sql-cm">-- ${op}</span>`; }
    else switch (op) {
      case 'WHERE': sql = tmpl(t1.name, p.whereCol || t1.columns[0], p.whereOp, p.whereVal); break;
      case 'SELECT_COLS': sql = tmpl(t1.name, (p.selectedCols && p.selectedCols.length ? p.selectedCols.join(', ') : '*')); break;
      case 'ORDER_BY': sql = tmpl(t1.name, p.orderByCol || t1.columns[0], p.orderByDir); break;
      case 'GROUP_BY': sql = tmpl(t1.name, p.groupByCol || t1.columns[0], p.aggFunc, p.aggCol || '*'); break;
      case 'HAVING': sql = tmpl(t1.name, p.havingGroupCol || t1.columns[0], p.havingAggFunc || p.aggFunc, p.havingAggCol || '*', p.havingOp, p.havingVal); break;
      case 'DISTINCT': sql = tmpl(t1.name, p.distinctCol || t1.columns[0]); break;
      case 'LIMIT': sql = tmpl(t1.name, p.limitN, p.offsetN); break;
      case 'AGGREGATE': sql = tmpl(t1.name, p.aggFunc, p.aggCol || '*'); break;
      default: sql = `<span class="sql-cm">-- ${op}</span>`;
    }
  } else if (state.opMode === 'SET') {
    const op = state.currentSetOp;
    const tmpl = SET_OP_TEMPLATES[op];
    const setColEl = document.getElementById('setColSel');
    const col = (setColEl && setColEl.value) || t1.joinKey;
    sql = tmpl ? tmpl(t1.name, t2.name, col) : `<span class="sql-cm">-- ${op}</span>`;
  }
  document.getElementById('queryCode').innerHTML = sql;
}

// ─────────────────────────────────────────────
//  VENN DIAGRAM
// ─────────────────────────────────────────────
function updateVenn() {
  let key;
  if (state.opMode === 'JOIN') key = state.currentJoin;
  else if (state.opMode === 'QUERY') key = state.currentQueryOp;
  else key = state.currentSetOp;
  const cfg = VENN_CONFIG[key] || VENN_CONFIG.INNER;
  document.getElementById('vennIntersectFill').style.fill = cfg.intersect;
  document.getElementById('vennLeftFull').style.fill = cfg.leftFull;
  document.getElementById('vennRightFull').style.fill = cfg.rightFull;
  document.getElementById('vennCenterLabel').textContent = cfg.label;
}

// ─────────────────────────────────────────────
//  ON CONDITION LABEL
// ─────────────────────────────────────────────
function updateOnCondition() {
  const t1 = state.tables[1];
  const t2 = state.tables[2];
  const el = document.getElementById('onCondition');
  if (state.opMode === 'QUERY') {
    el.textContent = '';
    return;
  }
  if (state.opMode === 'SET') {
    el.textContent = `Key: ${t1.joinKey}`;
    return;
  }
  if (state.currentJoin === 'CROSS') {
    el.textContent = '(no ON condition)';
  } else if (state.currentJoin === 'SELF') {
    el.textContent = `ON a.${t1.joinKey} = b.${t1.joinKey}`;
  } else {
    el.textContent = `ON a.${t1.joinKey} = b.${t2.joinKey}`;
  }
}

// ─────────────────────────────────────────────
//  SPEED CONTROL
// ─────────────────────────────────────────────
function updateSpeed(val) {
  state.speed = parseInt(val);
  updateSpeedDisplay(state.speed);
  // If animator is running, update its speed live
  if (window.animator) window.animator.updateSpeed();
}

function updateSpeedDisplay(val) {
  document.getElementById('speedDisplay').textContent =
    'Speed: ' + SPEED_MAP[val].label;
}

// ─────────────────────────────────────────────
//  TABLE EDITOR MODAL
// ─────────────────────────────────────────────
function openEditor(tableNum) {
  state.editingTable = tableNum;
  const tbl = state.tables[tableNum];
  document.getElementById('modalTitle').textContent =
    'Edit Table ' + (tableNum === 1 ? 'A (Left)' : 'B (Right)');
  document.getElementById('editorTableName').value = tbl.name;
  document.getElementById('editorColumns').value = tbl.columns.join(', ');
  document.getElementById('editorJoinKey').value = tbl.joinKey;
  document.getElementById('editorRows').value =
    tbl.rows.map(r => r.join(', ')).join('\n');
  document.getElementById('modalOverlay').classList.add('open');
}

function closeEditor() {
  document.getElementById('modalOverlay').classList.remove('open');
  state.editingTable = null;
}

function closeEditorIfOutside(e) {
  if (e.target === document.getElementById('modalOverlay')) closeEditor();
}

function saveEditor() {
  const num = state.editingTable;
  const name = document.getElementById('editorTableName').value.trim() || 'table' + num;
  const colStr = document.getElementById('editorColumns').value;
  const joinKey = document.getElementById('editorJoinKey').value.trim();
  const rowStr = document.getElementById('editorRows').value;

  const columns = colStr.split(',').map(c => c.trim()).filter(Boolean);
  const rows = rowStr.split('\n')
    .map(line => line.split(',').map(v => {
      const t = v.trim();
      return (t === '' || isNaN(t)) ? t : Number(t);
    }))
    // Filter out completely empty rows
    .filter(r => r.some(v => v !== '' && v !== null))
    // Force every row to exactly match the header column length
    .map(r => {
      if (r.length > columns.length) return r.slice(0, columns.length);
      while (r.length < columns.length) r.push('');
      return r;
    });

  // Validate joinKey exists
  if (joinKey && !columns.includes(joinKey)) {
    alert(`Join key "${joinKey}" not found in columns: ${columns.join(', ')}`);
    return;
  }

  state.tables[num] = { name, columns, joinKey: joinKey || columns[0], rows };

  // For SELF join, mirror table 1 into table 2 display
  if (state.currentJoin === 'SELF' && num === 1) {
    state.tables[2] = JSON.parse(JSON.stringify(state.tables[1]));
  }

  renderTables();
  populateColumnSelects();
  updateQueryDisplay();
  updateOnCondition();
  closeEditor();
  resetAnimation();
}

// ─────────────────────────────────────────────
//  SINGLE-TABLE RESULT HEADER (for QUERY ops)
// ─────────────────────────────────────────────
function buildSingleTableResultHeader(columns) {
  let html = '<thead><tr>';
  columns.forEach(c => { html += `<th>${c}</th>`; });
  html += '</tr></thead><tbody id="resultBody"></tbody>';
  document.getElementById('resultTable').innerHTML = html;
}

// ════ MAGICAL ROW RENDERER WITH VISUAL EFFECTS ════
function createMagicalEffects(rowElement) {
  // Create particle burst effect
  const rect = rowElement.getBoundingClientRect();
  const particleCount = 8;

  for (let i = 0; i < particleCount; i++) {
    const particle = document.createElement('div');
    particle.style.position = 'fixed';
    particle.style.pointerEvents = 'none';
    particle.style.left = (rect.left + rect.width / 2) + 'px';
    particle.style.top = (rect.top + rect.height / 2) + 'px';
    particle.style.width = '6px';
    particle.style.height = '6px';
    particle.style.borderRadius = '50%';

    const colors = ['#00dcff', '#8250ff', '#00ff9d', '#ff3cac'];
    particle.style.background = colors[Math.floor(Math.random() * colors.length)];
    particle.style.boxShadow = `0 0 12px ${particle.style.background}`;
    particle.style.zIndex = '99';

    const angle = (i / particleCount) * Math.PI * 2;
    const distance = 60 + Math.random() * 40;
    const vx = Math.cos(angle) * distance;
    const vy = Math.sin(angle) * distance;

    document.body.appendChild(particle);

    // Animate particle outward with fade
    let t = 0;
    const duration = 0.8;
    const startTime = performance.now();

    function animateParticle(currentTime) {
      const elapsed = (currentTime - startTime) / 1000;
      const progress = Math.min(elapsed / duration, 1);

      particle.style.left = (rect.left + rect.width / 2 + vx * progress) + 'px';
      particle.style.top = (rect.top + rect.height / 2 + vy * progress) + 'px';
      particle.style.opacity = 1 - progress;

      if (progress < 1) {
        requestAnimationFrame(animateParticle);
      } else {
        particle.remove();
      }
    }

    requestAnimationFrame(animateParticle);
  }
}

function addSingleResultRow(values, rowIndex, cls = '') {
  const tbody = document.getElementById('resultBody');
  const tr = document.createElement('tr');
  tr.id = 'rr' + rowIndex;
  tr.classList.add('magic-row');
  if (cls) tr.classList.add(cls);

  values.forEach((v, i) => {
    const td = document.createElement('td');
    td.style.position = 'relative';
    if (v === null || v === undefined) {
      td.textContent = 'NULL';
      td.className = 'null-val';
    }
    else {
      td.textContent = v;
    }
    tr.appendChild(td);
  });

  tbody.appendChild(tr);

  // Trigger magical animations with double RAF for proper timing
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      tr.classList.add('row-visible');
      createMagicalEffects(tr);
      playMagicPop(); // 🎵 Play magical pop sound when row springs in
    });
  });
}

// ─────────────────────────────────────────────
//  BACKGROUND CANVAS (particles)
// ─────────────────────────────────────────────
function initBgCanvas() {
  const canvas = document.getElementById('bgCanvas');
  const ctx = canvas.getContext('2d');
  let W, H, particles;

  const COLORS = [
    [0, 220, 255],   // cyan
    [130, 80, 255],  // purple
    [0, 255, 157],   // green
    [255, 60, 172],  // pink
    [255, 215, 0],   // gold
  ];

  function resize() {
    W = canvas.width = window.innerWidth;
    H = canvas.height = window.innerHeight;
    particles = Array.from({ length: 90 }, () => {
      const col = COLORS[Math.floor(Math.random() * COLORS.length)];
      return {
        x: Math.random() * W,
        y: Math.random() * H,
        r: Math.random() * 1.8 + 0.4,
        dx: (Math.random() - 0.5) * 0.28,
        dy: (Math.random() - 0.5) * 0.28,
        alpha: Math.random() * 0.55 + 0.15,
        col,
        pulse: Math.random() * Math.PI * 2,
        pulseSpeed: 0.02 + Math.random() * 0.03,
      };
    });
  }

  const CONNECT_DIST = 120;

  function draw() {
    ctx.clearRect(0, 0, W, H);

    // draw connection lines
    for (let i = 0; i < particles.length; i++) {
      for (let j = i + 1; j < particles.length; j++) {
        const dx = particles[i].x - particles[j].x;
        const dy = particles[i].y - particles[j].y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < CONNECT_DIST) {
          const alpha = (1 - dist / CONNECT_DIST) * 0.18;
          const [r, g, b] = particles[i].col;
          ctx.beginPath();
          ctx.moveTo(particles[i].x, particles[i].y);
          ctx.lineTo(particles[j].x, particles[j].y);
          ctx.strokeStyle = `rgba(${r},${g},${b},${alpha})`;
          ctx.lineWidth = 0.6;
          ctx.stroke();
        }
      }
    }

    // draw particles
    particles.forEach(p => {
      p.pulse += p.pulseSpeed;
      const pulsedAlpha = p.alpha * (0.7 + 0.3 * Math.sin(p.pulse));
      const [r, g, b] = p.col;

      // glow
      const grd = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4);
      grd.addColorStop(0, `rgba(${r},${g},${b},${pulsedAlpha})`);
      grd.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r * 4, 0, Math.PI * 2);
      ctx.fillStyle = grd;
      ctx.fill();

      // core dot
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${r},${g},${b},${Math.min(pulsedAlpha * 1.5, 1)})`;
      ctx.fill();

      p.x += p.dx; p.y += p.dy;
      if (p.x < 0) p.x = W;
      if (p.x > W) p.x = 0;
      if (p.y < 0) p.y = H;
      if (p.y > H) p.y = 0;
    });

    requestAnimationFrame(draw);
  }

  resize();
  window.addEventListener('resize', resize);
  draw();
}

// ─────────────────────────────────────────────
//  EXPLAIN PANEL HELPER
// ─────────────────────────────────────────────
function setExplain(icon, html, type = '') {
  document.getElementById('explainIcon').textContent = icon;
  document.getElementById('explainText').innerHTML = html;
  const panel = document.getElementById('explainPanel');
  panel.className = 'explain-panel ' + type;
}

// ─────────────────────────────────────────────
//  ROW HELPER — get DOM row
// ─────────────────────────────────────────────
function getRow(tableNum, rowIndex) {
  return document.getElementById(`t${tableNum}r${rowIndex}`);
}

function clearRowClasses(tableNum) {
  const tbl = state.tables[tableNum];
  tbl.rows.forEach((_, ri) => {
    const row = getRow(tableNum, ri);
    if (row) row.className = 'data-row';
  });
}

// ─────────────────────────────────────────────
//  RESULT TABLE BUILDER
// ─────────────────────────────────────────────
function buildResultHeader() {
  const t1 = state.tables[1];
  const t2 = state.currentJoin === 'SELF' ? state.tables[1] : state.tables[2];
  let html = '<thead><tr>';
  t1.columns.forEach(c => { html += `<th>a.${c}</th>`; });
  t2.columns.forEach(c => { html += `<th>b.${c}</th>`; });
  html += '</tr></thead><tbody id="resultBody"></tbody>';
  document.getElementById('resultTable').innerHTML = html;
}

function addResultRow(leftRow, rightRow, rowIndex, isNull = false) {
  const t1 = state.tables[1];
  const t2 = state.currentJoin === 'SELF' ? state.tables[1] : state.tables[2];
  const tbody = document.getElementById('resultBody');
  const tr = document.createElement('tr');
  tr.id = 'rr' + rowIndex;
  tr.classList.add('magic-row');
  if (isNull) tr.classList.add('row-null-result');

  // Build left values mapped strictly by column index (not name) to prevent any shift
  const safeLeft = t1.columns.map((c, i) => {
    if (!leftRow) return null;
    if (Array.isArray(leftRow)) return leftRow[i] !== undefined ? leftRow[i] : null;
    return leftRow[c] !== undefined ? leftRow[c] : null;
  });
  // Build right values mapped strictly by column index
  const safeRight = t2.columns.map((c, i) => {
    if (!rightRow) return null;
    if (Array.isArray(rightRow)) return rightRow[i] !== undefined ? rightRow[i] : null;
    return rightRow[c] !== undefined ? rightRow[c] : null;
  });

  // Render left-side cells — key detection uses index into t1.columns
  safeLeft.forEach((v, i) => {
    const td = document.createElement('td');
    const isKey = t1.columns[i] === t1.joinKey;
    if (v === null) {
      td.textContent = 'NULL';
      td.className = 'null-val';
    } else {
      td.textContent = v;
      if (isKey) td.className = 'key-col';
    }
    tr.appendChild(td);
  });

  // Render right-side cells — key detection uses index into t2.columns
  safeRight.forEach((v, i) => {
    const td = document.createElement('td');
    const isKey = t2.columns[i] === t2.joinKey;
    if (v === null) {
      td.textContent = 'NULL';
      td.className = 'null-val';
    } else {
      td.textContent = v;
      if (isKey) td.className = 'key-col';
    }
    tr.appendChild(td);
  });

  tbody.appendChild(tr);

  // Animate in with magical effects
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      tr.classList.add('row-visible');
      createMagicalEffects(tr);
      playMagicPop();
    });
  });
}

// ─────────────────────────────────────────────
//  QUERY EDITOR — editable query panel
// ─────────────────────────────────────────────

/** Exit edit mode silently (called when the user switches mode/join/op) */
function _ensureViewMode() {
  const area = document.getElementById('queryEditArea');
  if (area && area.style.display !== 'none') cancelQueryEdit();
}

let _queryEditOriginal = '';   // stores the HTML before editing

/** Strip HTML tags and decode ALL HTML entities → plain SQL text.
 * Uses a temporary textarea so the browser decodes every entity (&#39; &amp;apos; etc.)
 * without maintaining a hand-rolled whitelist that inevitably misses something.
 */
function stripSqlHtml(html) {
  // 1. Remove all HTML tags
  const noTags = html.replace(/<[^>]+>/g, '');
  // 2. Decode entities via the browser’s own HTML parser
  const ta = document.createElement('textarea');
  ta.innerHTML = noTags;
  return ta.value;
}

/** Toggle into edit mode */
function toggleQueryEdit() {
  const pre = document.getElementById('queryCode');
  const area = document.getElementById('queryEditArea');
  const hint = document.getElementById('queryEditHint');
  const editBtn = document.getElementById('queryEditBtn');
  const applyBtn = document.getElementById('queryApplyBtn');
  const cancelBtn = document.getElementById('queryCancelBtn');
  const panel = document.getElementById('queryPanel');

  _queryEditOriginal = pre.innerHTML;
  area.value = stripSqlHtml(pre.innerHTML).trimEnd();

  pre.style.display = 'none';
  area.style.display = '';
  hint.style.display = '';
  editBtn.style.display = 'none';
  applyBtn.style.display = '';
  cancelBtn.style.display = '';
  panel.classList.add('editing');

  area.focus();
  area.setSelectionRange(area.value.length, area.value.length);
}

/** Cancel — restore previous query, leave edit mode */
function cancelQueryEdit() {
  const pre = document.getElementById('queryCode');
  const area = document.getElementById('queryEditArea');
  const hint = document.getElementById('queryEditHint');
  const editBtn = document.getElementById('queryEditBtn');
  const applyBtn = document.getElementById('queryApplyBtn');
  const cancelBtn = document.getElementById('queryCancelBtn');
  const panel = document.getElementById('queryPanel');

  pre.innerHTML = _queryEditOriginal;
  pre.style.display = '';
  area.style.display = 'none';
  hint.style.display = 'none';
  editBtn.style.display = '';
  applyBtn.style.display = 'none';
  cancelBtn.style.display = 'none';
  panel.classList.remove('editing');
}

/** Apply — parse the edited SQL, update state, rebuild animation */
function applyQueryEdit() {
  const sql = document.getElementById('queryEditArea').value.trim();
  const pre = document.getElementById('queryCode');
  const area = document.getElementById('queryEditArea');
  const hint = document.getElementById('queryEditHint');
  const editBtn = document.getElementById('queryEditBtn');
  const applyBtn = document.getElementById('queryApplyBtn');
  const cancelBtn = document.getElementById('queryCancelBtn');
  const panel = document.getElementById('queryPanel');

  const parsed = parseQueryAndUpdateState(sql);

  // Exit edit mode
  pre.style.display = '';
  area.style.display = 'none';
  hint.style.display = 'none';
  editBtn.style.display = '';
  applyBtn.style.display = 'none';
  cancelBtn.style.display = 'none';
  panel.classList.remove('editing');

  if (parsed) {
    // Re-render from updated state/DOM params
    updateQueryDisplay();
    updateOnCondition();
  } else {
    // Could not fully parse — show the raw text (no highlighting) so
    // the display reflects what the user typed, but note it may not animate correctly
    pre.textContent = sql;
  }
  resetAnimation();
}

// ─────────────────────────────────────────────
//  QUERY PARSER  (pattern-matching, not full SQL)
// ─────────────────────────────────────────────

function parseQueryAndUpdateState(sql) {
  const upper = sql.replace(/\s+/g, ' ').trim().toUpperCase();
  try {
    if (state.opMode === 'JOIN') return _parseJoinQuery(sql, upper);
    if (state.opMode === 'QUERY') return _parseQueryQuery(sql, upper);
    if (state.opMode === 'SET') return _parseSetQuery(sql, upper);
  } catch (e) { console.warn('Query parse error:', e); }
  return false;
}

// ── JOIN parser ──────────────────────────────
function _parseJoinQuery(sql, upper) {
  // Detect JOIN type keyword
  const joinKw = ['FULL OUTER JOIN', 'INNER JOIN', 'LEFT JOIN', 'RIGHT JOIN', 'CROSS JOIN'];
  for (const kw of joinKw) {
    if (upper.includes(kw)) {
      const map = {
        'INNER JOIN': 'INNER', 'LEFT JOIN': 'LEFT', 'RIGHT JOIN': 'RIGHT',
        'FULL OUTER JOIN': 'FULL', 'CROSS JOIN': 'CROSS'
      };
      const jType = map[kw];
      if (jType) {
        state.currentJoin = jType;
        document.querySelectorAll('#joinOpsSection .join-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.join === jType);
        });
        document.getElementById('arrowLabel').textContent = jType + ' JOIN';
        updateVenn();
      }
    }
  }
  // Parse ON clause for join keys
  const onM = upper.match(/\bON\b\s+\w+\.(\w+)\s*=\s*\w+\.(\w+)/);
  if (onM) {
    const k1 = onM[1], k2 = onM[2];
    const col1 = state.tables[1].columns.find(c => c.toUpperCase() === k1);
    const col2 = state.tables[2].columns.find(c => c.toUpperCase() === k2);
    if (col1) state.tables[1].joinKey = col1;
    if (col2) state.tables[2].joinKey = col2;
    return true;
  }
  return upper.includes('JOIN'); // partial success if at least a join type was found
}

// ── QUERY-op parser ──────────────────────────
function _parseQueryQuery(sql, upper) {
  const op = state.currentQueryOp;
  const cols = state.tables[1].columns;
  const findCol = s => cols.find(c => c.toUpperCase() === s.toUpperCase()) || null;
  const setSelect = (id, val) => { const el = document.getElementById(id); if (el && val !== null) el.value = val; };

  if (op === 'WHERE') {
    // WHERE col OP 'val' or WHERE col OP val
    const m = upper.match(/WHERE\s+(\w+)\s*(=|!=|<>|<=|>=|<|>|LIKE)\s*'?([^'\s]+)'?/);
    if (m) {
      const col = findCol(m[1]);
      const oper = m[2] === '<>' ? '!=' : m[2];
      // get original-case value from the original sql
      const valM = sql.match(/WHERE\s+\w+\s*(?:=|!=|<>|<=|>=|<|>|LIKE)\s*'?([^'\s\n]+)'?/i);
      const val = valM ? valM[1].replace(/['"]/g, '') : m[3];
      setSelect('whereColSel', col);
      setSelect('whereOpSel', oper);
      const vi = document.getElementById('whereValInput'); if (vi) vi.value = val;
      return true;
    }
  }

  if (op === 'SELECT_COLS') {
    const m = upper.match(/^SELECT\s+([\w\s,*]+?)\s+FROM/);
    if (m) {
      const raw = m[1].trim();
      const scEl = document.getElementById('selectColsSel');
      if (scEl) {
        if (raw === '*') {
          Array.from(scEl.options).forEach(o => o.selected = true);
        } else {
          const wanted = raw.split(',').map(c => c.trim().toUpperCase());
          Array.from(scEl.options).forEach(o => {
            o.selected = wanted.includes(o.value.toUpperCase());
          });
        }
      }
      return true;
    }
  }

  if (op === 'ORDER_BY') {
    const m = upper.match(/ORDER\s+BY\s+(\w+)(?:\s+(ASC|DESC))?/);
    if (m) {
      setSelect('orderByColSel', findCol(m[1]));
      setSelect('orderByDirSel', m[2] || 'ASC');
      return true;
    }
  }

  if (op === 'GROUP_BY') {
    const gm = upper.match(/GROUP\s+BY\s+(\w+)/);
    const am = upper.match(/(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\w+|\*)\s*\)/);
    if (gm) setSelect('groupByColSel', findCol(gm[1]));
    if (am) {
      setSelect('aggFuncSel', am[1]);
      setSelect('aggColSel', am[2] === '*' ? '*' : (findCol(am[2]) || am[2]));
    }
    return !!(gm || am);
  }

  if (op === 'HAVING') {
    const gm = upper.match(/GROUP\s+BY\s+(\w+)/);
    const hm = upper.match(/HAVING\s+(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\w+|\*)\s*\)\s*(=|!=|<=|>=|<|>)\s*([\d.]+)/);
    if (gm) setSelect('havingGroupColSel', findCol(gm[1]));
    if (hm) {
      setSelect('havingAggFuncSel', hm[1]);
      setSelect('havingAggColSel', hm[2] === '*' ? '*' : (findCol(hm[2]) || hm[2]));
      setSelect('havingOpSel', hm[3]);
      const hi = document.getElementById('havingValInput'); if (hi) hi.value = hm[4];
    }
    return !!(gm || hm);
  }

  if (op === 'DISTINCT') {
    const m = upper.match(/SELECT\s+DISTINCT\s+(\w+)/);
    if (m) { setSelect('distinctColSel', findCol(m[1])); return true; }
  }

  if (op === 'LIMIT') {
    const lm = upper.match(/LIMIT\s+(\d+)/);
    const om = upper.match(/OFFSET\s+(\d+)/);
    if (lm) { const el = document.getElementById('limitNInput'); if (el) el.value = lm[1]; }
    if (om) { const el = document.getElementById('offsetNInput'); if (el) el.value = om[1]; }
    return !!(lm);
  }

  if (op === 'AGGREGATE') {
    const m = upper.match(/(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\w+|\*)\s*\)/);
    if (m) {
      setSelect('aggFuncSelAgg', m[1]);
      setSelect('aggColSelAgg', m[2] === '*' ? '*' : (findCol(m[2]) || m[2]));
      return true;
    }
  }

  return false;
}

// ── SET-op parser ────────────────────────────
function _parseSetQuery(sql, upper) {
  // Detect set op type
  const opKw = ['UNION ALL', 'UNION', 'INTERSECT', 'EXCEPT'];
  for (const kw of opKw) {
    if (upper.includes(kw)) {
      const setOp = kw.replace(' ', '_');
      state.currentSetOp = setOp;
      document.querySelectorAll('.set-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.op === setOp);
      });
      document.getElementById('arrowLabel').textContent = kw;
      updateVenn();
      break;
    }
  }
  // Extract column from first SELECT
  const m = upper.match(/^SELECT\s+(\w+)\s+FROM/);
  if (m) {
    const col = state.tables[1].columns.find(c => c.toUpperCase() === m[1].toUpperCase());
    if (col) {
      state.tables[1].joinKey = col;
      // find matching col in table2
      const col2 = state.tables[2].columns.find(c => c.toUpperCase() === m[1].toUpperCase());
      if (col2) state.tables[2].joinKey = col2;
    }
    return true;
  }
  return upper.includes('UNION') || upper.includes('INTERSECT') || upper.includes('EXCEPT');
}