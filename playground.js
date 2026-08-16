// ============================================================
//  SQL Playground — playground.js
//  Full in-browser SQL engine. Supports:
//    CREATE TABLE, DROP TABLE, TRUNCATE
//    INSERT INTO, UPDATE, DELETE FROM
//    SELECT (WHERE, JOIN, GROUP BY, HAVING, ORDER BY, LIMIT/OFFSET)
//    SHOW TABLES, DESCRIBE
// ============================================================

'use strict';

// ── In-memory database ───────────────────────────────────────
const pgDB = {};          // { tableName: { columns:[], rows:[[...]] } }
let   pgHistory = [];     // [{ sql, results, time }]

// ── Init: wire keyboard shortcut after DOM ready ─────────────
document.addEventListener('DOMContentLoaded', () => {
  const ed = document.getElementById('pgEditor');
  if (ed) {
    ed.addEventListener('keydown', pgEditorKeydown);
  }
  pgUpdateSidebarTables();
});

// ════════════════════════════════════════════════════════════
//  ANIMATION ENGINE  — slow, step-by-step (async/await)
// ════════════════════════════════════════════════════════════

// ── Timing (all in ms) ── increase to go slower ─────────────
const PG_T = {
  rowAppear  : 260,   // gap between each row appearing in the table
  scanRow    : 550,   // how long the blue scan light sits on each row
  scanResolve: 120,   // pause after marking a row matched/rejected
  phaseGap   : 1100,  // pause between major phases (read this!)
  cardAppear : 350,   // pause after a result card slides in
  stepLabel  : 900,   // how long a step-banner stays before the work begins
};

function pgDelay(ms) { return new Promise(r => setTimeout(r, ms)); }

// ── Step banner shown at the top of the output area ─────────
let _pgBanner = null;
function pgSetBanner(icon, text, sub = '') {
  const container = document.getElementById('pgWorkflow') || document.getElementById('pgResults');
  if (_pgBanner) {
    _pgBanner.classList.remove('pg-step-banner--active');
    _pgBanner.classList.add('pg-step-banner--done');
  }
  _pgBanner = document.createElement('div');
  _pgBanner.className = 'pg-step-banner pg-step-banner--active';
  container.appendChild(_pgBanner);
  _pgBanner.innerHTML =
    `<div class="pg-step-icon">${icon}</div>` +
    `<div class="pg-step-text-container">` +
      `<div class="pg-step-text">${text}</div>` +
      (sub ? `<div class="pg-step-sub">${sub}</div>` : '') +
    `</div>`;
  _pgBanner.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function pgClearBanner() {
  if (_pgBanner) { 
    _pgBanner.classList.remove('pg-step-banner--active');
    _pgBanner.classList.add('pg-step-banner--done');
    _pgBanner = null; 
  }
}

// ════════════════════════════════════════════════════════════
//  TABLE DISPLAY MANAGEMENT — Persistent table rendering
// ════════════════════════════════════════════════════════════
function pgShowTablesDisplay() {
  const display = document.getElementById('pgTablesDisplay');
  if (display) display.style.display = 'flex';
}

function pgRenderTableDisplay(tableName) {
  const tbl = pgDB[tableName];
  if (!tbl) return;
  
  const container = document.getElementById('pgTablesContainer');
  if (!container) return;
  
  let tableDiv = document.getElementById(`pgTable_${tableName}`);
  if (!tableDiv) {
    tableDiv = document.createElement('div');
    tableDiv.id = `pgTable_${tableName}`;
    tableDiv.className = 'pg-table-display';
    container.appendChild(tableDiv);
  }
  
  const rowCount = tbl.rows.length;
  tableDiv.innerHTML = `
    <div class="pg-table-display-header">
      <span class="pg-table-display-name">🗂️ ${pgEscHtml(tableName)}</span>
      <span class="pg-table-display-badge">${rowCount} row${rowCount !== 1 ? 's' : ''}</span>
    </div>
    <div class="pg-table-display-content">
      <table>
        <thead><tr>${tbl.columns.map(c => `<th>${pgEscHtml(c)}</th>`).join('')}</tr></thead>
        <tbody id="pgTableBody_${tableName}">
          ${tbl.rows.map((row, ri) => {
            const rowArray = Array.isArray(row) ? row : tbl.columns.map(c => row[c] !== undefined ? row[c] : null);
            return `<tr id="pgRow_${tableName}_${ri}">
              ${rowArray.map(v => `<td>${v === null ? '<em class="pg-null">NULL</em>' : pgEscHtml(String(v))}</td>`).join('')}
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </div>`;
}

function pgAnimateRowInserted(tableName, rowIndex) {
  const rowEl = document.getElementById(`pgRow_${tableName}_${rowIndex}`);
  if (rowEl) {
    rowEl.classList.add('pg-row-inserted');
    setTimeout(() => rowEl.classList.remove('pg-row-inserted'), 500);
  }
}

function pgAnimateRowUpdated(tableName, rowIndex) {
  const rowEl = document.getElementById(`pgRow_${tableName}_${rowIndex}`);
  if (rowEl) {
    rowEl.classList.add('pg-row-updated');
    setTimeout(() => rowEl.classList.remove('pg-row-updated'), 600);
  }
}

function pgAnimateRowDeleted(tableName, rowIndex) {
  const rowEl = document.getElementById(`pgRow_${tableName}_${rowIndex}`);
  if (rowEl) {
    rowEl.classList.add('pg-row-deleted');
  }
}

// ════════════════════════════════════════════════════════════
//  MAIN ENTRY POINT
// ════════════════════════════════════════════════════════════
async function pgRun() {
  const editor  = document.getElementById('pgEditor');
  const sql     = editor.value.trim();
  if (!sql) return;

  // Lock the Run button while running
  const runBtn = document.querySelector('.pg-btn-run');
  if (runBtn) { runBtn.disabled = true; runBtn.textContent = '⏳ Running…'; }

  _pgBanner = null;
  const workflowContainer = document.getElementById('pgWorkflow');
  const resultsContainer = document.getElementById('pgWorkflow');
  if (workflowContainer) workflowContainer.innerHTML = '';

  const statements = pgSplitStatements(sql);

  for (const stmt of statements) {
    const s = stmt.trim().replace(/^--[^\n]*$/mg, '').trim();
    if (!s) continue;
    const up = s.replace(/\s+/g, ' ').trim().toUpperCase();

    if (up.startsWith('SELECT')) {
      await pgAnimateSelect(s, resultsContainer, workflowContainer);
    } else if (up.startsWith('CREATE TABLE')) {
      await pgAnimateCreateTable(s, resultsContainer, workflowContainer);
    } else if (up.startsWith('INSERT INTO')) {
      await pgAnimateInsert(s, resultsContainer, workflowContainer);
    } else if (up.startsWith('UPDATE')) {
      await pgAnimateUpdate(s, resultsContainer, workflowContainer);
    } else if (up.startsWith('DELETE FROM')) {
      await pgAnimateDelete(s, resultsContainer, workflowContainer);
    } else {
      // DDL / DML — show banner, execute, show card
      const verb = up.split(' ')[0];
      pgSetBanner('⚙️', `Executing: ${verb}`, s.length > 60 ? s.slice(0, 57) + '…' : s);
      await pgDelay(PG_T.stepLabel);
      let entry;
      try   { entry = { sql: s, result: pgExecute(s), error: false }; }
      catch (e) { entry = { sql: s, result: e.message, error: true }; }
      pgClearBanner();
      await pgAppendCard(entry, resultsContainer);
      pgUpdateSidebarTables();
      await pgDelay(PG_T.phaseGap);
    }
  }

  pgClearBanner();
  if (runBtn) { runBtn.disabled = false; runBtn.textContent = '▶ Run'; }

  pgHistory.unshift({ sql, time: new Date().toLocaleTimeString() });
  if (pgHistory.length > 30) pgHistory.pop();
  pgRenderHistory();
  pgUpdateSidebarTables();
}

// ════════════════════════════════════════════════════════════
//  SELECT ANIMATION PIPELINE
//  Step 1 → fetch table(s) row by row
//  Step 2 → WHERE scan (highlight match / cross out reject)
//  Step 3 → show final result
// ════════════════════════════════════════════════════════════
async function pgAnimateSelect(sql, resultsContainer, workflowContainer) {
  const sourceNames = pgGetSourceTableNames(sql);

  // ── STEP 1: Build each source table row by row ────────────
  const tableData = {};   // name → { tbody, tbl, badge, card }

  for (let ti = 0; ti < sourceNames.length; ti++) {
    const tblName = sourceNames[ti];
    if (!pgDB[tblName]) continue;
    const tbl = pgDB[tblName];

    pgSetBanner('📋',
      `Step 1 of 3 — Loading source table: "${tblName}"`,
      `${tbl.rows.length} row(s) · columns: ${tbl.columns.join(', ')}`);
    await pgDelay(PG_T.stepLabel);

    // Create snapshot card with empty tbody
    const card = document.createElement('div');
    card.className = 'pg-anim-card pg-result pg-result-snapshot';
    card.innerHTML = `
      <div class="pg-res-header">
        <span class="pg-res-icon">🗂️</span>
        <span class="pg-res-label">Source table: <strong>${pgEscHtml(tblName)}</strong></span>
        <span class="pg-row-badge pg-badge-live" id="pgBadge_${tblName}">loading…</span>
      </div>
      <div class="pg-tbl-wrap">
        <table class="pg-table">
          <thead><tr>${tbl.columns.map(c => `<th>${pgEscHtml(c)}</th>`).join('')}</tr></thead>
          <tbody id="pgBody_${tblName}"></tbody>
        </table>
      </div>`;
    if (workflowContainer) workflowContainer.appendChild(card);
    await pgDelay(60);
    requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('pg-anim-card--visible')));
    await pgDelay(500);

    const tbody = document.getElementById(`pgBody_${tblName}`);
    const badge = document.getElementById(`pgBadge_${tblName}`);
    tableData[tblName] = { tbody, tbl, badge, card };

    // Add rows one by one
    for (let ri = 0; ri < tbl.rows.length; ri++) {
      const tr = document.createElement('tr');
      tr.className = 'pg-row-building';
      const rowArray = Array.isArray(tbl.rows[ri]) ? tbl.rows[ri] : tbl.columns.map(c => tbl.rows[ri][c] !== undefined ? tbl.rows[ri][c] : null);
      tr.innerHTML = rowArray.map(v =>
        `<td>${v === null ? '<em class="pg-null">NULL</em>' : pgEscHtml(String(v))}</td>`).join('');
      tbody.appendChild(tr);
      requestAnimationFrame(() => requestAnimationFrame(() => tr.classList.add('pg-row-built')));
      if (badge) badge.textContent = `row ${ri + 1} / ${tbl.rows.length}`;
      await pgDelay(PG_T.rowAppear);
    }

    if (badge) { badge.textContent = `✓ ${tbl.rows.length} rows loaded`; badge.classList.remove('pg-badge-live'); }
    await pgDelay(PG_T.phaseGap);
  }

  // ── STEP 2: WHERE scan (primary table only) ───────────────
  let parsedWhere = null;
  try { parsedWhere = pgParseSelect(sql).where || null; } catch (_) {}

  if (parsedWhere && sourceNames[0] && tableData[sourceNames[0]]) {
    const { tbody, tbl, badge } = tableData[sourceNames[0]];
    const trs = Array.from(tbody.querySelectorAll('tr'));

    pgSetBanner('🔍',
      `Step 2 of 3 — Applying WHERE filter`,
      `Condition: ${parsedWhere} — scanning ${trs.length} row(s) one by one`);
    await pgDelay(PG_T.stepLabel);

    if (badge) { badge.textContent = 'scanning…'; badge.classList.add('pg-badge-live'); }

    let matched = 0;
    for (let i = 0; i < trs.length; i++) {
      const tr = trs[i];

      // Active scan highlight
      tr.classList.add('pg-row-scanning');
      tr.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      if (badge) badge.textContent = `checking row ${i + 1} / ${trs.length}…`;
      await pgDelay(PG_T.scanRow);
      tr.classList.remove('pg-row-scanning');

      // Evaluate
      const rowObj = {};
      const rowArray = Array.isArray(tbl.rows[i]) ? tbl.rows[i] : tbl.columns.map(c => tbl.rows[i][c] !== undefined ? tbl.rows[i][c] : null);
      tbl.columns.forEach((c, ci) => { rowObj[c] = rowArray[ci]; });
      let hit = false;
      try { hit = pgEvalCond(parsedWhere, rowObj); } catch (_) {}

      if (hit) { tr.classList.add('pg-row-matched'); matched++; }
      else      { tr.classList.add('pg-row-rejected'); }
      await pgDelay(PG_T.scanResolve);
    }

    if (badge) { badge.textContent = `✓ ${matched} matched, ${trs.length - matched} filtered out`; badge.classList.remove('pg-badge-live'); }
    await pgDelay(PG_T.phaseGap);
  } else if (sourceNames.length > 0) {
    // No WHERE clause — show a quick step 2 banner anyway
    pgSetBanner('⚡', 'Step 2 of 3 — No WHERE filter, using all rows', '');
    await pgDelay(900);
  }

  // ── STEP 3: Run query and show result ─────────────────────
  pgSetBanner('📊', 'Step 3 of 3 — Computing result…', '');
  await pgDelay(PG_T.stepLabel);
  pgClearBanner();

  let entry;
  try   { entry = { sql, result: pgExecute(sql), error: false }; }
  catch (e) { entry = { sql, result: e.message, error: true }; }
  await pgAppendCard(entry, resultsContainer);
}

// ════════════════════════════════════════════════════════════
//  CREATE TABLE ANIMATION — Show table structure with columns
// ════════════════════════════════════════════════════════════
async function pgAnimateCreateTable(sql, resultsContainer, workflowContainer) {
  // Parse the CREATE TABLE statement
  const m = sql.match(/CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?(\w+)\s*\(([^)]+)\)/i);
  if (!m) {
    pgSetBanner('❌', 'Invalid CREATE TABLE syntax', '');
    await pgDelay(800);
    pgClearBanner();
    return;
  }

  const tableName = m[2].toLowerCase();
  const rawCols = m[3];
  
  // Extract columns (first identifier per column, ignoring type info)
  const columns = rawCols.split(',').map(c => {
    const name = c.trim().match(/^\w+/);
    return name ? name[0].toLowerCase() : null;
  }).filter(Boolean);

  // ── STEP 1: Show banner and prepare ────────────────────
  pgSetBanner('🔨', `Step 1 of 2 — Creating table: "${tableName}"`, 
    `Structure: ${columns.length} column${columns.length !== 1 ? 's' : ''}`);
  await pgDelay(PG_T.stepLabel);

  // Create snapshot card with empty tbody
  const card = document.createElement('div');
  card.className = 'pg-anim-card pg-result pg-result-snapshot';
  card.innerHTML = `
    <div class="pg-res-header">
      <span class="pg-res-icon">✏️</span>
      <span class="pg-res-label">New table: <strong>${pgEscHtml(tableName)}</strong></span>
      <span class="pg-row-badge pg-badge-live" id="pgCreateBadge">initializing…</span>
    </div>
    <div class="pg-tbl-wrap">
      <table class="pg-table">
        <thead><tr id="pgCreateHead"></tr></thead>
        <tbody id="pgCreateBody"></tbody>
      </table>
    </div>
    <div class="pg-create-msg" id="pgCreateMsg"></div>`;
  if (workflowContainer) workflowContainer.appendChild(card);
  await pgDelay(60);
  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('pg-anim-card--visible')));
  await pgDelay(500);

  const thead = document.getElementById('pgCreateHead');
  const badge = document.getElementById('pgCreateBadge');
  const msgDiv = document.getElementById('pgCreateMsg');

  // ── STEP 2: Add columns one by one ────────────────────
  pgSetBanner('➕', `Step 2 of 2 — Adding columns to "${tableName}"`, '');
  await pgDelay(PG_T.stepLabel);

  for (let ci = 0; ci < columns.length; ci++) {
    const colName = columns[ci];
    
    // Create header cell
    const th = document.createElement('th');
    th.textContent = pgEscHtml(colName);
    th.className = 'pg-col-adding';
    thead.appendChild(th);
    requestAnimationFrame(() => requestAnimationFrame(() => th.classList.add('pg-col-added')));
    
    if (badge) { badge.textContent = `column ${ci + 1} / ${columns.length}`; }
    await pgDelay(PG_T.rowAppear);
  }

  if (badge) { badge.textContent = `✅ ${columns.length} column${columns.length !== 1 ? 's' : ''} created`; badge.classList.remove('pg-badge-live'); }
  
  // Show table structure message
  msgDiv.innerHTML = `<div class="pg-create-info">⭐ Table structure ready for inserts</div>`;
  await pgDelay(PG_T.phaseGap);

  pgClearBanner();

  // ── Execute to actually create the table (update state, sidebar, etc) ────────────
  try   { pgExecute(sql); }
  catch (e) { console.error('CREATE TABLE error:', e); }
  pgUpdateSidebarTables();
  
  // Show the persistent table display
  pgShowTablesDisplay();
  pgRenderTableDisplay(tableName);
}

// ── Append one result card with slide-in and wait ────────────
async function pgAppendCard(res, container) {
  if (!container) return;
  const card = document.createElement('div');
  card.className = 'pg-anim-card';
  card.innerHTML = pgBuildCard(res);
  container.appendChild(card);
  requestAnimationFrame(() => requestAnimationFrame(() => card.classList.add('pg-anim-card--visible')));
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  await pgDelay(PG_T.cardAppear);
}

// ════════════════════════════════════════════════════════════
//  INSERT ANIMATION
// ════════════════════════════════════════════════════════════
async function pgAnimateInsert(sql, resultsContainer, workflowContainer) {
  pgSetBanner('📥', 'Step 1 of 2 — Parsing INSERT statement', '');
  await pgDelay(PG_T.stepLabel);

  // Execute the INSERT
  // Extract table name BEFORE executing so we can snapshot the row count first
  const tblMatch = sql.match(/INSERT\s+INTO\s+(\w+)/i);
  let tableName = tblMatch ? tblMatch[1].toLowerCase() : null;
  const prevRowCount = tableName && pgDB[tableName] ? pgDB[tableName].rows.length : 0;

  let result, rowsInserted = 0;
  try {
    result = pgExecute(sql);
    if (tableName && pgDB[tableName]) {
      // Newly inserted rows = current count minus snapshot taken before execute
      rowsInserted = pgDB[tableName].rows.length - prevRowCount;
    }
  } catch (e) {
    pgSetBanner('❌', 'INSERT failed', e.message);
    await pgDelay(800);
    pgClearBanner();
    return;
  }

  pgSetBanner('📥', `Step 2 of 2 — Adding ${rowsInserted} row${rowsInserted !== 1 ? 's' : ''} to "${tableName}"`, '');
  await pgDelay(PG_T.stepLabel);
  pgClearBanner();

  // Show table if not already visible
  if (tableName && pgDB[tableName]) {
    pgShowTablesDisplay();
    pgRenderTableDisplay(tableName);
    
    // Animate each newly inserted row (they are at the tail)
    const totalRows = pgDB[tableName].rows.length;
    const firstNew = totalRows - rowsInserted;
    for (let i = firstNew; i < totalRows; i++) {
      pgAnimateRowInserted(tableName, i);
      await pgDelay(PG_T.rowAppear);
    }
  }

  await pgDelay(PG_T.phaseGap);

  // Show result card
  let entry;
  try   { entry = { sql, result: result, error: false }; }
  catch (e) { entry = { sql, result: e.message, error: true }; }
  await pgAppendCard(entry, resultsContainer);
  pgUpdateSidebarTables();
}

// ════════════════════════════════════════════════════════════
//  UPDATE ANIMATION
// ════════════════════════════════════════════════════════════
async function pgAnimateUpdate(sql, resultsContainer, workflowContainer) {
  pgSetBanner('✏️', 'Step 1 of 2 — Parsing UPDATE statement', '');
  await pgDelay(PG_T.stepLabel);

  // Extract table name before executing
  const m = sql.match(/UPDATE\s+(\w+)/i);
  const tableName = m ? m[1].toLowerCase() : null;
  const prevRowCount = tableName && pgDB[tableName] ? pgDB[tableName].rows.length : 0;

  // Execute the UPDATE
  let result;
  try {
    result = pgExecute(sql);
  } catch (e) {
    pgSetBanner('❌', 'UPDATE failed', e.message);
    await pgDelay(800);
    pgClearBanner();
    return;
  }

  const newRowCount = tableName && pgDB[tableName] ? pgDB[tableName].rows.length : 0;
  const updatedRows = Math.min(prevRowCount, newRowCount);  // Approximate

  pgSetBanner('✏️', `Step 2 of 2 — Updating rows in "${tableName}"`, '');
  await pgDelay(PG_T.stepLabel);
  pgClearBanner();

  // Show table and animate updates
  if (tableName && pgDB[tableName]) {
    pgShowTablesDisplay();
    pgRenderTableDisplay(tableName);
    
    // Animate updated rows
    for (let i = 0; i < newRowCount && i < 5; i++) {
      pgAnimateRowUpdated(tableName, i);
      await pgDelay(PG_T.rowAppear);
    }
  }

  await pgDelay(PG_T.phaseGap);

  // Show result card
  let entry;
  try   { entry = { sql, result: result, error: false }; }
  catch (e) { entry = { sql, result: e.message, error: true }; }
  await pgAppendCard(entry, resultsContainer);
  pgUpdateSidebarTables();
}

// ════════════════════════════════════════════════════════════
//  DELETE ANIMATION
// ════════════════════════════════════════════════════════════
async function pgAnimateDelete(sql, resultsContainer, workflowContainer) {
  pgSetBanner('🗑️', 'Step 1 of 2 — Parsing DELETE statement', '');
  await pgDelay(PG_T.stepLabel);

  // Extract table name
  const m = sql.match(/DELETE\s+FROM\s+(\w+)/i);
  const tableName = m ? m[1].toLowerCase() : null;
  const prevRowCount = tableName && pgDB[tableName] ? pgDB[tableName].rows.length : 0;

  // Execute the DELETE
  let result;
  try {
    result = pgExecute(sql);
  } catch (e) {
    pgSetBanner('❌', 'DELETE failed', e.message);
    await pgDelay(800);
    pgClearBanner();
    return;
  }

  const newRowCount = tableName && pgDB[tableName] ? pgDB[tableName].rows.length : 0;
  const deletedRows = prevRowCount - newRowCount;

  pgSetBanner('🗑️', `Step 2 of 2 — Removing ${deletedRows} row${deletedRows !== 1 ? 's' : ''} from "${tableName}"`, '');
  await pgDelay(PG_T.stepLabel);
  pgClearBanner();

  // Show table and animate deletions
  if (tableName && pgDB[tableName]) {
    pgShowTablesDisplay();
    
    // Animate deleted rows (mark first few)
    for (let i = 0; i < Math.min(deletedRows, 5); i++) {
      if (i < prevRowCount) {
        pgAnimateRowDeleted(tableName, i);
        await pgDelay(PG_T.rowAppear);
      }
    }
    
    // Re-render the table to show updated rows
    await pgDelay(500);
    pgRenderTableDisplay(tableName);
  }

  await pgDelay(PG_T.phaseGap);

  // Show result card
  let entry;
  try   { entry = { sql, result: result, error: false }; }
  catch (e) { entry = { sql, result: e.message, error: true }; }
  await pgAppendCard(entry, resultsContainer);
  pgUpdateSidebarTables();
}

// ── Get table names referenced in a SELECT ───────────────────
function pgGetSourceTableNames(sql) {
  const names = [];
  const fm = sql.match(/\bFROM\s+(\w+)/gi);
  const jm = sql.match(/\bJOIN\s+(\w+)/gi);
  if (fm) fm.forEach(m => { const t = m.match(/\bFROM\s+(\w+)/i); if (t) names.push(t[1].toLowerCase()); });
  if (jm) jm.forEach(m => { const t = m.match(/\bJOIN\s+(\w+)/i);  if (t) names.push(t[1].toLowerCase()); });
  return [...new Set(names)];
}

// ── Build HTML string for a result card ─────────────────────
function pgBuildCard(res) {
  const sqlSnip = res.sql ? pgEscHtml(res.sql.length > 90 ? res.sql.slice(0, 87) + '…' : res.sql) : '';

  if (res.error) return `
    <div class="pg-result pg-result-error">
      <div class="pg-res-header"><span class="pg-res-icon">❌</span><code class="pg-res-sql">${sqlSnip}</code></div>
      <pre class="pg-err-msg">${pgEscHtml(res.result)}</pre></div>`;

  if (res.result.type === 'message') {
    const { icon, text } = res.result;
    const cls = icon === '✅' ? 'pg-result-ok' : icon === '⚠️' ? 'pg-result-warn' : 'pg-result-info';
    return `
    <div class="pg-result ${cls}">
      <div class="pg-res-header"><span class="pg-res-icon">${icon}</span><code class="pg-res-sql">${sqlSnip}</code></div>
      <div class="pg-ok-msg">${pgEscHtml(text)}</div></div>`;
  }

  const { columns, rows } = res.result;
  return `
    <div class="pg-result pg-result-table">
      <div class="pg-res-header">
        <span class="pg-res-icon">📊</span>
        <code class="pg-res-sql">${sqlSnip}</code>
        <span class="pg-row-badge">${rows.length} row${rows.length !== 1 ? 's' : ''}</span>
      </div>
      <div class="pg-tbl-wrap"><table class="pg-table">
        <thead><tr>${columns.map(c => `<th>${pgEscHtml(c)}</th>`).join('')}</tr></thead>
        <tbody>${rows.length
          ? rows.map(r => {
              const rowArray = Array.isArray(r) ? r : columns.map(c => r[c] !== undefined ? r[c] : null);
              return `<tr>${rowArray.map(v =>
              `<td>${v === null ? '<em class="pg-null">NULL</em>' : pgEscHtml(String(v))}</td>`
            ).join('')}</tr>`;
            }).join('')
          : `<tr><td colspan="${columns.length}" class="pg-empty-row">No rows returned</td></tr>`
        }</tbody>
      </table></div></div>`;
}

// ── Split statements by ; but not inside strings ────────────
function pgSplitStatements(sql) {
  const stmts = [];
  let cur = '', inStr = false, strChar = '';
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (inStr) {
      cur += ch;
      if (ch === strChar) inStr = false;
    } else if (ch === "'" || ch === '"') {
      inStr = true; strChar = ch; cur += ch;
    } else if (ch === ';') {
      stmts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) stmts.push(cur);
  return stmts;
}

// ════════════════════════════════════════════════════════════
//  DISPATCHER
// ════════════════════════════════════════════════════════════
function pgExecute(sql) {
  const up = sql.replace(/\s+/g, ' ').trim().toUpperCase();

  if (up.startsWith('CREATE TABLE'))                 return pgCreateTable(sql);
  if (up.startsWith('INSERT INTO'))                  return pgInsert(sql);
  if (up.startsWith('SELECT'))                       return pgSelect(sql);
  if (up.startsWith('DROP TABLE'))                   return pgDrop(sql);
  if (up.startsWith('DELETE FROM'))                  return pgDelete(sql);
  if (up.startsWith('UPDATE'))                       return pgUpdate(sql);
  if (up === 'SHOW TABLES')                          return pgShowTables();
  if (up.startsWith('DESCRIBE') || up.startsWith('DESC ')) return pgDescribe(sql);
  if (up.startsWith('TRUNCATE'))                     return pgTruncate(sql);
  if (up.startsWith('ALTER TABLE'))                  return pgAlter(sql);

  throw new Error(`Unknown statement type: "${sql.split(' ')[0].toUpperCase()}"\n` +
    `Supported: CREATE TABLE, INSERT INTO, SELECT, UPDATE, DELETE FROM,\nDROP TABLE, TRUNCATE, SHOW TABLES, DESCRIBE`);
}

// ════════════════════════════════════════════════════════════
//  CREATE TABLE
// ════════════════════════════════════════════════════════════
function pgCreateTable(sql) {
  const m = sql.match(/CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?(\w+)\s*\(([^)]+)\)/i);
  if (!m) throw new Error('Invalid CREATE TABLE.\nSyntax: CREATE TABLE name (col1, col2, ...) OR CREATE TABLE name (col1 TYPE, ...)');

  const ifNotExists = !!m[1];
  const name = m[2].toLowerCase();
  const rawCols = m[3];

  if (pgDB[name]) {
    if (ifNotExists) return msg(`Table '${name}' already exists (skipped).`, '⚠️');
    throw new Error(`Table '${name}' already exists. Use DROP TABLE '${name}' first.`);
  }

  // Strip SQL type info — keep only the first identifier per column
  const columns = rawCols.split(',').map(c => {
    // Handle PRIMARY KEY, NOT NULL, etc — just grab the column name
    const name = c.trim().match(/^\w+/);
    return name ? name[0].toLowerCase() : null;
  }).filter(Boolean);

  if (!columns.length) throw new Error('No columns defined.');

  pgDB[name] = { columns, rows: [] };
  return msg(`Table '${name}' created with columns: ${columns.join(', ')}`, '✅');
}

// ════════════════════════════════════════════════════════════
//  INSERT INTO
// ════════════════════════════════════════════════════════════
function pgInsert(sql) {
  // Pattern 1:  INSERT INTO t (c1,c2) VALUES (v1,v2), (v3,v4)
  // Pattern 2:  INSERT INTO t VALUES (v1,v2)
  const mCols   = sql.match(/INSERT\s+INTO\s+(\w+)\s*\(([^)]+)\)\s*VALUES\s*([\s\S]+)/i);
  const mNoCols = sql.match(/INSERT\s+INTO\s+(\w+)\s+VALUES\s*([\s\S]+)/i);

  let tableName, colNames, valuesSection;
  if (mCols) {
    tableName    = mCols[1].toLowerCase();
    colNames     = mCols[2].split(',').map(c => c.trim().toLowerCase());
    valuesSection = mCols[3];
  } else if (mNoCols) {
    tableName    = mNoCols[1].toLowerCase();
    colNames     = null;
    valuesSection = mNoCols[2];
  } else {
    throw new Error('Invalid INSERT syntax.\nSyntax: INSERT INTO table (col1, col2) VALUES (v1, v2)');
  }

  const tbl = pgGetTable(tableName);
  if (!colNames) colNames = tbl.columns;

  const tuples = pgParseValueTuples(valuesSection);
  if (!tuples.length) throw new Error('No values provided.');

  let count = 0;
  for (const vals of tuples) {
    if (vals.length !== colNames.length) {
      throw new Error(`Column count mismatch: got ${vals.length} value(s) for ${colNames.length} column(s).\nColumns: ${colNames.join(', ')}`);
    }
    const row = tbl.columns.map(col => {
      const idx = colNames.indexOf(col);
      return idx >= 0 ? vals[idx] : null;
    });
    tbl.rows.push(row);
    count++;
  }
  return msg(`${count} row(s) inserted into '${tableName}'.`, '✅');
}

// Parse (v1, v2), (v3, v4) …
function pgParseValueTuples(section) {
  const tuples = [];
  const re = /\(([^)]*)\)/g;
  let m;
  while ((m = re.exec(section)) !== null) {
    tuples.push(pgParseCSV(m[1]));
  }
  return tuples;
}

// ════════════════════════════════════════════════════════════
//  SELECT
// ════════════════════════════════════════════════════════════
function pgSelect(sql) {
  const parsed = pgParseSelect(sql);
  const result = pgExecSelect(parsed);
  return { type: 'table', columns: result.columns, rows: result.rows };
}

function pgParseSelect(sql) {
  // Normalise whitespace
  let s = sql.replace(/\s+/g, ' ').trim();
  const res = {};

  // ─ Find FROM position ──────────────────────────────────────
  const fromIdx = s.search(/\bFROM\b/i);
  if (fromIdx === -1) throw new Error('Missing FROM clause.');
  res.selectCols = s.slice(6, fromIdx).trim();      // everything between SELECT and FROM
  let rest = s.slice(fromIdx + 4).trim();

  // ─ Peel off LIMIT … OFFSET ─────────────────────────────────
  const limM = rest.match(/\bLIMIT\s+(\d+)(?:\s+OFFSET\s+(\d+))?\s*$/i);
  if (limM) {
    res.limit  = parseInt(limM[1]);
    res.offset = limM[2] ? parseInt(limM[2]) : 0;
    rest = rest.slice(0, rest.search(/\bLIMIT\b/i)).trim();
  }

  // ─ Peel off ORDER BY ───────────────────────────────────────
  const obM = rest.match(/\bORDER\s+BY\s+([\s\S]+?)(?=\bLIMIT\b|$)/i);
  if (obM) { res.orderBy = obM[1].trim(); rest = rest.replace(obM[0], ' ').trim(); }

  // ─ Peel off HAVING ─────────────────────────────────────────
  const havM = rest.match(/\bHAVING\s+([\s\S]+?)(?=\bORDER\s+BY\b|\bLIMIT\b|$)/i);
  if (havM) { res.having = havM[1].trim(); rest = rest.replace(havM[0], ' ').trim(); }

  // ─ Peel off GROUP BY ───────────────────────────────────────
  const gbM = rest.match(/\bGROUP\s+BY\s+([\w,.\s]+?)(?=\bHAVING\b|\bORDER\s+BY\b|\bLIMIT\b|$)/i);
  if (gbM) { res.groupBy = gbM[1].trim(); rest = rest.replace(gbM[0], ' ').trim(); }

  // ─ Peel off WHERE ──────────────────────────────────────────
  const whM = rest.match(/\bWHERE\s+([\s\S]+?)(?=\bGROUP\s+BY\b|\bHAVING\b|\bORDER\s+BY\b|\bLIMIT\b|$)/i);
  if (whM) { res.where = whM[1].trim(); rest = rest.replace(whM[0], ' ').trim(); }

  rest = rest.trim();

  // ─ Detect JOIN ─────────────────────────────────────────────
  const joinRe = /\b(LEFT\s+(?:OUTER\s+)?JOIN|RIGHT\s+(?:OUTER\s+)?JOIN|FULL\s+(?:OUTER\s+)?JOIN|INNER\s+JOIN|CROSS\s+JOIN|JOIN)\b/i;
  const joinM = rest.match(new RegExp('^(.+?)'+ joinRe.source + '([\\s\\S]+)$', 'i'));
  if (joinM) {
    res.fromTable = joinM[1].trim();
    res.joinType  = joinM[2].trim().toUpperCase().replace(/\s+/g, ' ');
    const afterJoin = joinM[3].trim();
    const onM = afterJoin.match(/^(\w+(?:\s+(?:AS\s+)?\w+)?)\s+ON\s+([\s\S]+)$/i);
    if (onM) { res.joinTable = onM[1].trim(); res.joinOn = onM[2].trim(); }
    else      { res.joinTable = afterJoin; }
  } else {
    res.fromTable = rest;
  }

  return res;
}

function pgExecSelect(p) {
  // ─ Resolve base table ──────────────────────────────────────
  const [tblName, tblAlias=''] = p.fromTable.trim().split(/\s+(?:AS\s+)?/i);
  const baseAlias = (tblAlias || tblName).toLowerCase();
  const tbl = pgGetTable(tblName.toLowerCase());

  // ─ Build row objects ───────────────────────────────────────
  let rows = tbl.rows.map(r => {
    const obj = {};
    const rowArray = Array.isArray(r) ? r : tbl.columns.map(c => r[c] !== undefined ? r[c] : null);
    tbl.columns.forEach((col, i) => {
      obj[col] = rowArray[i];
      obj[`${baseAlias}.${col}`] = rowArray[i];
    });
    return obj;
  });

  // ─ JOIN ────────────────────────────────────────────────────
  if (p.joinTable) {
    const [jName, jAlias=''] = p.joinTable.trim().split(/\s+(?:AS\s+)?/i);
    const ja = (jAlias || jName).toLowerCase();
    const tbl2 = pgGetTable(jName.toLowerCase());
    const jt = (p.joinType || 'INNER JOIN').toUpperCase();
    const onM = p.joinOn && p.joinOn.match(/(\w+)\.(\w+)\s*=\s*(\w+)\.(\w+)/);
    const joined = [];

    if (jt.includes('CROSS')) {
      for (const r1 of rows)
        for (const r2 of tbl2.rows) {
          const o = { ...r1 };
          tbl2.columns.forEach((c, i) => { const v = pgGetRowValue(r2, tbl2.columns, i); o[c] = v; o[`${ja}.${c}`] = v; });
          joined.push(o);
        }
    } else if (onM) {
      const [, a1, c1, a2, c2] = onM;
      for (const r1 of rows) {
        const lv = r1[`${a1}.${c1}`] ?? r1[c1];
        let hit = false;
        for (const r2 of tbl2.rows) {
          const o2 = {};
          tbl2.columns.forEach((c, i) => { const v = pgGetRowValue(r2, tbl2.columns, i); o2[c] = v; o2[`${ja}.${c}`] = v; });
          const rv = o2[`${a2}.${c2}`] ?? o2[c2];
          if (pgLooseEq(lv, rv)) { joined.push({ ...r1, ...o2 }); hit = true; }
        }
        if (!hit && (jt.includes('LEFT') || jt.includes('FULL'))) {
          const nul = {};
          tbl2.columns.forEach(c => { nul[c] = null; nul[`${ja}.${c}`] = null; });
          joined.push({ ...r1, ...nul });
        }
      }
      if (jt.includes('RIGHT') || jt.includes('FULL')) {
        for (const r2 of tbl2.rows) {
          const o2 = {};
          tbl2.columns.forEach((c, i) => { const v = pgGetRowValue(r2, tbl2.columns, i); o2[c] = v; o2[`${ja}.${c}`] = v; });
          const rv = o2[`${a2}.${c2}`] ?? o2[c2];
          const matched = rows.some(r1 => pgLooseEq(r1[`${a1}.${c1}`] ?? r1[c1], rv));
          if (!matched) {
            const nul = {};
            tbl.columns.forEach(c => { nul[c] = null; nul[`${baseAlias}.${c}`] = null; });
            joined.push({ ...nul, ...o2 });
          }
        }
      }
    } else {
      throw new Error('JOIN requires an ON clause: ON t1.col = t2.col');
    }
    rows = joined;
  }

  // ─ WHERE ───────────────────────────────────────────────────
  if (p.where) rows = rows.filter(r => pgEvalCond(p.where, r));

  // ─ GROUP BY + aggregates ───────────────────────────────────
  if (p.groupBy) {
    const grouped = pgGroupBy(rows, p.groupBy, p.selectCols, p.having);
    if (!grouped.length) return { columns: [], rows: [] };
    const cols = Object.keys(grouped[0]);
    // ORDER BY on grouped result
    let finalRows = grouped;
    if (p.orderBy) finalRows = pgOrderBy(finalRows, p.orderBy);
    if (p.limit !== undefined) finalRows = finalRows.slice(p.offset || 0, (p.offset || 0) + p.limit);
    return { columns: cols, rows: finalRows.map(r => cols.map(c => r[c] ?? null)) };
  }

  // ─ SELECT columns ──────────────────────────────────────────
  const selStr = p.selectCols.trim();
  let outCols;
  
  // Check if there are aggregate functions in SELECT without GROUP BY
  const hasAgg = /\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(selStr);
  
  if (hasAgg && !p.groupBy) {
    // No GROUP BY but has aggregates — return single aggregated row
    const exprs = pgParseSelectExprs(selStr);
    outCols = exprs.map(e => e.alias || e.expr);
    const aggRow = {};
    exprs.forEach(e => {
      const expr = e.expr.trim();
      const isAgg = /^(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(expr);
      if (isAgg) {
        aggRow[e.alias || e.expr] = pgEvalAgg(expr, rows, {});
      } else {
        aggRow[e.alias || e.expr] = pgEvalExpr(expr, rows[0] || {});
      }
    });
    if (p.orderBy) rows = [aggRow]; // Single row, orderBy not needed
    return { columns: outCols, rows: [outCols.map(c => aggRow[c] ?? null)] };
  }
  
  if (selStr === '*') {
    // Use canonical column order from DB — avoids Object.keys() ordering issues,
    // especially after JOINs where alias keys are interleaved.
    if (p.joinTable) {
      // JOIN: pull non-dotted keys in the order they were inserted
      outCols = Object.keys(rows[0] || {}).filter(k => !k.includes('.'));
      if (!outCols.length) outCols = Object.keys(rows[0] || {});
    } else {
      // Single-table SELECT * — always use tbl.columns order (authoritative)
      outCols = tbl.columns.slice();
      if (!outCols.length) outCols = Object.keys(rows[0] || {}).filter(k => !k.includes('.'));
    }
  } else {
    const exprs = pgParseSelectExprs(selStr);
    // Eval each expression, build new row objects
    rows = rows.map(r => {
      const o = {};
      exprs.forEach(e => { o[e.alias || e.expr] = pgEvalExpr(e.expr, r); });
      return o;
    });
    outCols = exprs.map(e => e.alias || e.expr);
  }

  // ─ ORDER BY ────────────────────────────────────────────────
  if (p.orderBy) rows = pgOrderBy(rows, p.orderBy);

  // ─ LIMIT / OFFSET ──────────────────────────────────────────
  if (p.limit !== undefined) rows = rows.slice(p.offset || 0, (p.offset || 0) + p.limit);

  return { columns: outCols, rows: rows.map(r => outCols.map(c => r[c] ?? null)) };
}

// ── Parse SELECT expressions: col, alias.col, fn() AS lbl ────
function pgParseSelectExprs(s) {
  const exprs = [];
  let cur = '', depth = 0;
  for (const ch of s + ',') {
    if (ch === '(') { depth++; cur += ch; }
    else if (ch === ')') { depth--; cur += ch; }
    else if (ch === ',' && depth === 0) {
      const p = cur.trim();
      if (p) {
        const asM = p.match(/^([\s\S]+?)\s+AS\s+(\w+)$/i);
        exprs.push(asM ? { expr: asM[1].trim(), alias: asM[2] } : { expr: p, alias: null });
      }
      cur = '';
    } else { cur += ch; }
  }
  return exprs;
}

// ── Evaluate a single column expression or literal ───────────
function pgEvalExpr(expr, row) {
  const e = expr.trim();
  if (/^'[^']*'$/.test(e))          return e.slice(1, -1);
  if (/^"[^"]*"$/.test(e))          return e.slice(1, -1);
  if (/^-?\d+(\.\d+)?$/.test(e))    return Number(e);
  if (e.includes('.'))               return row[e] ?? null;
  return row[e] ?? null;
}

// ── GROUP BY ─────────────────────────────────────────────────
function pgGroupBy(rows, groupByStr, selectStr, having) {
  const gCols = groupByStr.split(',').map(c => c.trim().toLowerCase());
  const map   = new Map();

  for (const row of rows) {
    const key = gCols.map(c => String(row[c] ?? row[c.split('.').pop()] ?? '')).join('\x00');
    if (!map.has(key)) map.set(key, { keyVals: {}, rows: [] });
    const g = map.get(key);
    gCols.forEach(c => { g.keyVals[c] = row[c] ?? row[c.split('.').pop()] ?? null; });
    g.rows.push(row);
  }

  const exprs = pgParseSelectExprs(selectStr);
  const result = [];
  for (const [, g] of map) {
    const outRow = {};
    for (const e of exprs) {
      const label = e.alias || e.expr;
      outRow[label] = pgEvalAgg(e.expr, g.rows, g.keyVals);
    }
    result.push(outRow);
  }

  return having ? result.filter(r => pgEvalCond(having, r)) : result;
}

// ── Evaluate aggregate or plain column in a group ────────────
function pgEvalAgg(expr, rows, keyVals) {
  const m = expr.trim().match(/^(COUNT|SUM|AVG|MIN|MAX)\s*\(\s*(\*|\w+(?:\.\w+)?)\s*\)$/i);
  if (m) {
    const fn  = m[1].toUpperCase();
    const col = m[2];
    const vals = col === '*'
      ? rows.map(() => 1)
      : rows.map(r => r[col] ?? r[col.split('.').pop()] ?? null).filter(v => v !== null);
    switch (fn) {
      case 'COUNT': return col === '*' ? rows.length : vals.length;
      case 'SUM':   return vals.reduce((a, b) => a + Number(b), 0);
      case 'AVG':   return vals.length ? +(vals.reduce((a, b) => a + Number(b), 0) / vals.length).toFixed(4) : null;
      case 'MIN':   return vals.length ? Math.min(...vals.map(Number)) : null;
      case 'MAX':   return vals.length ? Math.max(...vals.map(Number)) : null;
    }
  }
  const col = expr.trim().toLowerCase();
  return keyVals[col] ?? null;
}

// ── ORDER BY ─────────────────────────────────────────────────
function pgOrderBy(rows, orderStr) {
  const parts = orderStr.split(',').map(p => {
    const m = p.trim().match(/^(\w+(?:\.\w+)?)\s*(ASC|DESC)?$/i);
    return m ? { col: m[1], dir: (m[2] || 'ASC').toUpperCase() } : null;
  }).filter(Boolean);

  return [...rows].sort((a, b) => {
    for (const { col, dir } of parts) {
      const av = a[col] ?? null, bv = b[col] ?? null;
      const na = Number(av), nb = Number(bv);
      const cmp = (!isNaN(na) && !isNaN(nb))
        ? na - nb
        : String(av ?? '').localeCompare(String(bv ?? ''));
      if (cmp !== 0) return dir === 'DESC' ? -cmp : cmp;
    }
    return 0;
  });
}

// ── Evaluate a WHERE / HAVING condition ──────────────────────
function pgEvalCond(cond, row) {
  const c = cond.trim();

  // AND / OR — split only on top-level AND/OR that is NOT inside an IN (...) clause.
  // Bug fix: the old guard `!/ IN \s*\(/.test(c)` skipped the entire AND split if ANY
  // IN(...) appeared anywhere in the condition, even on a different sub-expression.
  // Now we split carefully: only split at AND tokens that are not surrounded by IN context.
  if (/\bAND\b/i.test(c)) {
    // Split on \bAND\b but skip if the AND is part of BETWEEN...AND
    // Use a token-aware split: walk parts and only re-join when inside IN()
    const parts = [];
    let depth = 0, cur2 = '', i = 0;
    const tokens = c.split(/(\bAND\b)/i);
    for (const tok of tokens) {
      depth += (tok.match(/\(/g) || []).length;
      depth -= (tok.match(/\)/g) || []).length;
      if (/^AND$/i.test(tok) && depth === 0) {
        parts.push(cur2.trim());
        cur2 = '';
      } else {
        cur2 += tok;
      }
    }
    if (cur2.trim()) parts.push(cur2.trim());
    if (parts.length > 1) return parts.every(part => pgEvalCond(part, row));
  }
  if (/\bOR\b/i.test(c)) {
    return c.split(/\bOR\b/i).some(part => pgEvalCond(part.trim(), row));
  }

  // IS NULL / IS NOT NULL
  const nullM = c.match(/^(\w+(?:\.\w+)?)\s+IS\s+(NOT\s+)?NULL$/i);
  if (nullM) {
    const v = pgGetVal(nullM[1], row);
    return nullM[2] ? v !== null : v === null;
  }

  // BETWEEN
  const betM = c.match(/^(\w+(?:\.\w+)?)\s+(NOT\s+)?BETWEEN\s+(.+?)\s+AND\s+(.+)$/i);
  if (betM) {
    const v  = pgGetVal(betM[1], row);
    const lo = pgParseScalar(betM[3]);
    const hi = pgParseScalar(betM[4]);
    return betM[2] ? !(v >= lo && v <= hi) : (v >= lo && v <= hi);
  }

  // IN (...)
  const inM = c.match(/^(\w+(?:\.\w+)?)\s+(NOT\s+)?IN\s*\(([^)]+)\)$/i);
  if (inM) {
    const v    = pgGetVal(inM[1], row);
    const list = pgParseCSV(inM[3]).map(pgParseScalar);
    const hit  = list.some(x => pgLooseEq(x, v));
    return inM[2] ? !hit : hit;
  }

  // LIKE
  const likeM = c.match(/^(\w+(?:\.\w+)?)\s+(NOT\s+)?LIKE\s+'([^']+)'$/i);
  if (likeM) {
    const v   = String(pgGetVal(likeM[1], row) ?? '');
    const pat = new RegExp('^' + likeM[3].replace(/%/g, '.*').replace(/_/g, '.') + '$', 'i');
    return likeM[2] ? !pat.test(v) : pat.test(v);
  }

  // Comparison: col op value
  const cmpM = c.match(/^(\w+(?:\.\w+)?)\s*(=|!=|<>|<=|>=|<|>)\s*(.+)$/);
  if (cmpM) {
    let lv = pgGetVal(cmpM[1], row);
    let rv = pgParseScalar(cmpM[3].trim().replace(/^['"]|['"]$/g, ''));
    const nl = Number(lv), nr = Number(rv);
    if (!isNaN(nl) && !isNaN(nr)) { lv = nl; rv = nr; }
    switch (cmpM[2]) {
      case '=':         return lv == rv;
      case '!=': case '<>': return lv != rv;
      case '<':         return lv < rv;
      case '>':         return lv > rv;
      case '<=':        return lv <= rv;
      case '>=':        return lv >= rv;
    }
  }

  throw new Error(`Cannot parse condition: ${c}`);
}

function pgGetVal(col, row) {
  if (row[col] !== undefined) return row[col];
  const bare = col.split('.').pop();
  return row[bare] !== undefined ? row[bare] : null;
}

function pgLooseEq(a, b) {
  if (a === null || b === null) return false;
  return String(a) === String(b);
}

// ════════════════════════════════════════════════════════════
//  UPDATE
// ════════════════════════════════════════════════════════════
function pgUpdate(sql) {
  const m = sql.match(/UPDATE\s+(\w+)\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+))?$/i);
  if (!m) throw new Error('Invalid UPDATE.\nSyntax: UPDATE table SET col = val [WHERE cond]');

  const tbl = pgGetTable(m[1].toLowerCase());
  const sets = m[2].split(',').map(a => {
    const am = a.trim().match(/^(\w+)\s*=\s*(.+)$/);
    if (!am) throw new Error(`Bad SET clause: ${a}`);
    return { col: am[1].toLowerCase(), val: pgParseScalar(am[2].trim().replace(/^['"]|['"]$/g, '')) };
  });
  const where = m[3];
  let count = 0;

  tbl.rows = tbl.rows.map(row => {
    const obj = {};
    const rowArray = Array.isArray(row) ? row : tbl.columns.map(c => row[c] !== undefined ? row[c] : null);
    tbl.columns.forEach((c, i) => { obj[c] = rowArray[i]; });
    if (!where || pgEvalCond(where, obj)) {
      const newRow = [...rowArray];
      sets.forEach(({ col, val }) => {
        const idx = tbl.columns.indexOf(col);
        if (idx >= 0) newRow[idx] = val;
      });
      count++;
      return newRow;
    }
    return rowArray;
  });

  return msg(`${count} row(s) updated in '${m[1].toLowerCase()}'.`, '✅');
}

// ════════════════════════════════════════════════════════════
//  DELETE FROM
// ════════════════════════════════════════════════════════════
function pgDelete(sql) {
  const m = sql.match(/DELETE\s+FROM\s+(\w+)(?:\s+WHERE\s+([\s\S]+))?$/i);
  if (!m) throw new Error('Invalid DELETE.\nSyntax: DELETE FROM table [WHERE cond]');

  const tbl = pgGetTable(m[1].toLowerCase());
  const where = m[2];

  if (!where) {
    const n = tbl.rows.length;
    tbl.rows = [];
    return msg(`${n} row(s) deleted from '${m[1].toLowerCase()}'.`, '✅');
  }

  const before = tbl.rows.length;
  tbl.rows = tbl.rows.filter(row => {
    const obj = {};
    const rowArray = Array.isArray(row) ? row : tbl.columns.map(c => row[c] !== undefined ? row[c] : null);
    tbl.columns.forEach((c, i) => { obj[c] = rowArray[i]; });
    return !pgEvalCond(where, obj);
  });

  return msg(`${before - tbl.rows.length} row(s) deleted.`, '✅');
}

// ════════════════════════════════════════════════════════════
//  DROP TABLE / TRUNCATE / ALTER
// ════════════════════════════════════════════════════════════
function pgDrop(sql) {
  const m = sql.match(/DROP\s+TABLE\s+(IF\s+EXISTS\s+)?(\w+)/i);
  if (!m) throw new Error('Syntax: DROP TABLE [IF EXISTS] name');
  const name = m[2].toLowerCase();
  if (!pgDB[name]) {
    if (m[1]) return msg(`Table '${name}' does not exist (skipped).`, '⚠️');
    throw new Error(`Table '${name}' does not exist.`);
  }
  delete pgDB[name];
  return msg(`Table '${name}' dropped.`, '🗑️');
}

function pgTruncate(sql) {
  const m = sql.match(/TRUNCATE\s+(?:TABLE\s+)?(\w+)/i);
  if (!m) throw new Error('Syntax: TRUNCATE [TABLE] name');
  const tbl = pgGetTable(m[1].toLowerCase());
  const n = tbl.rows.length;
  tbl.rows = [];
  return msg(`Table '${m[1].toLowerCase()}' truncated (${n} rows removed).`, '✅');
}

function pgAlter(sql) {
  // ADD COLUMN only for now
  const m = sql.match(/ALTER\s+TABLE\s+(\w+)\s+ADD\s+(?:COLUMN\s+)?(\w+)/i);
  if (!m) throw new Error('Only ADD COLUMN is supported.\nSyntax: ALTER TABLE name ADD COLUMN col_name');
  const tbl = pgGetTable(m[1].toLowerCase());
  const colName = m[2].toLowerCase();
  if (tbl.columns.includes(colName)) throw new Error(`Column '${colName}' already exists.`);
  tbl.columns.push(colName);
  tbl.rows = tbl.rows.map(r => [...r, null]);
  return msg(`Column '${colName}' added to '${m[1].toLowerCase()}'.`, '✅');
}

// ════════════════════════════════════════════════════════════
//  SHOW TABLES / DESCRIBE
// ════════════════════════════════════════════════════════════
function pgShowTables() {
  const names = Object.keys(pgDB);
  if (!names.length) return msg('No tables in the playground. Run CREATE TABLE to start.', 'ℹ️');
  return {
    type: 'table',
    columns: ['table_name', 'row_count', 'columns'],
    rows: names.map(t => [t, pgDB[t].rows.length, pgDB[t].columns.join(', ')])
  };
}

function pgDescribe(sql) {
  const m = sql.match(/(?:DESCRIBE|DESC)\s+(\w+)/i);
  if (!m) throw new Error('Syntax: DESCRIBE table_name');
  const tbl = pgGetTable(m[1].toLowerCase());
  return {
    type: 'table',
    columns: ['#', 'column_name'],
    rows: tbl.columns.map((c, i) => [i + 1, c])
  };
}

// ════════════════════════════════════════════════════════════
//  HELPERS
// ════════════════════════════════════════════════════════════
function pgGetTable(name) {
  if (!pgDB[name]) throw new Error(`Table '${name}' does not exist.\nUse SHOW TABLES to list available tables.`);
  return pgDB[name];
}

function msg(text, icon = 'ℹ️') {
  return { type: 'message', text, icon };
}

function pgParseCSV(str) {
  const vals = [];
  let cur = '', inStr = false, sc = '';
  for (const ch of str) {
    if (inStr) {
      if (ch === sc) { inStr = false; } // closing quote — don't drop cur
      else cur += ch;                    // accumulate inside string
    }
    else if (ch === "'" || ch === '"') { inStr = true; sc = ch; } // opening quote — don't add quote char
    else if (ch === ',') { vals.push(pgParseScalar(cur.trim())); cur = ''; }
    else cur += ch;
  }
  if (cur.trim() !== '' || vals.length === 0) vals.push(pgParseScalar(cur.trim()));
  return vals;
}

// Helper: extract a single value from a raw row (array or object) by column index
function pgGetRowValue(row, columns, idx) {
  if (!row) return null;
  if (Array.isArray(row)) return row[idx] !== undefined ? row[idx] : null;
  const col = columns[idx];
  return col !== undefined && row[col] !== undefined ? row[col] : null;
}

function pgParseScalar(v) {
  if (!v || v === 'NULL' || v === 'null') return null;
  if (v === 'TRUE'  || v === 'true')  return true;
  if (v === 'FALSE' || v === 'false') return false;
  const n = Number(v);
  return (!isNaN(n) && v !== '') ? n : v;
}

function pgEscHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ════════════════════════════════════════════════════════════
//  DISPLAY RESULTS  (used by pgDropTableUI etc.)
// ════════════════════════════════════════════════════════════
function pgDisplayResults(results) {
  const container = document.getElementById('pgWorkflow') || document.getElementById('pgResults');
  if (!container) return;
  container.innerHTML = '';
  (async () => { for (const r of results) { await pgAppendCard(r, container); await pgDelay(200); } })();
}

// ════════════════════════════════════════════════════════════
//  SIDEBAR TABLE LIST
// ════════════════════════════════════════════════════════════
function pgUpdateSidebarTables() {
  const el = document.getElementById('pgTableList');
  if (!el) return;
  const names = Object.keys(pgDB);

  if (!names.length) {
    el.innerHTML = '<div class="pg-no-tables">No tables yet.<br>Run <code>CREATE TABLE</code> to begin.</div>';
    return;
  }

  el.innerHTML = names.map(t => `
    <div class="pg-tbl-item" onclick="pgClickTable('${t}')">
      <div class="pg-tbl-item-top">
        <span class="pg-tbl-icon">🗂</span>
        <span class="pg-tbl-name">${pgEscHtml(t)}</span>
        <span class="pg-tbl-badge">${pgDB[t].rows.length}r</span>
        <button class="pg-tbl-drop" onclick="event.stopPropagation();pgDropTableUI('${t}')" title="Drop table">✕</button>
      </div>
      <div class="pg-tbl-cols">${pgEscHtml(pgDB[t].columns.join(', '))}</div>
    </div>
  `).join('');
}

function pgClickTable(name) {
  // Insert a SELECT for that table
  const ed = document.getElementById('pgEditor');
  const sel = `SELECT * FROM ${name};`;
  const pos = ed.selectionStart;
  ed.value = ed.value.slice(0, pos) + sel + ed.value.slice(pos);
  ed.selectionStart = ed.selectionEnd = pos + sel.length;
  ed.focus();
}

function pgDropTableUI(name) {
  if (!confirm(`Drop table '${name}'?\nAll ${pgDB[name].rows.length} row(s) will be lost.`)) return;
  delete pgDB[name];
  pgUpdateSidebarTables();
  const container = document.getElementById('pgWorkflow') || document.getElementById('pgResults');
  if (!container) return;
  pgAppendCard({ sql: `DROP TABLE ${name}`, result: msg(`Table '${name}' dropped.`, '🗑️'), error: false }, container);
}

// ════════════════════════════════════════════════════════════
//  HISTORY
// ════════════════════════════════════════════════════════════
function pgRenderHistory() {
  const el = document.getElementById('pgHistoryList');
  if (!el) return;
  if (!pgHistory.length) {
    el.innerHTML = '<div class="pg-no-tables">No history yet.</div>';
    return;
  }
  el.innerHTML = pgHistory.map((h, i) => `
    <div class="pg-hist-item" onclick="pgLoadHistory(${i})" title="${pgEscHtml(h.sql)}">
      <span class="pg-hist-time">${h.time}</span>
      <span class="pg-hist-sql">${pgEscHtml(h.sql.length > 55 ? h.sql.replace(/\n/g,' ').slice(0, 52) + '…' : h.sql.replace(/\n/g,' '))}</span>
    </div>
  `).join('');
}

function pgLoadHistory(i) {
  document.getElementById('pgEditor').value = pgHistory[i].sql;
  document.getElementById('pgEditor').focus();
}

// ════════════════════════════════════════════════════════════
//  EDITOR CONTROLS
// ════════════════════════════════════════════════════════════
function pgEditorKeydown(e) {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    pgRun();
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    const t = e.target, s = t.selectionStart;
    t.value = t.value.slice(0, s) + '    ' + t.value.slice(t.selectionEnd);
    t.selectionStart = t.selectionEnd = s + 4;
  }
}

function pgClearEditor() {
  document.getElementById('pgEditor').value = '';
  document.getElementById('pgEditor').focus();
}

function pgClearResults() {
  document.getElementById('pgWorkflow').innerHTML =
    '<div class="pg-placeholder">Workflow steps and output will appear here.<br><span class="pg-hint">Tip: Press <kbd>Ctrl+Enter</kbd> to run</span></div>';
}

function pgClearAll() {
  pgClearEditor();
  pgClearResults();
}

// ════════════════════════════════════════════════════════════
//  SAMPLE DATA LOADER
// ════════════════════════════════════════════════════════════
function pgLoadSample() {
  document.getElementById('pgEditor').value =
`-- ─────────────────────────────────────────────
--  Sample: Students & Courses Database
-- ─────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS students (id, name, age, grade, dept_id);
INSERT INTO students VALUES
  (1, 'Aarav',   20, 'A', 101),
  (2, 'Priya',   22, 'B', 102),
  (3, 'Rohan',   21, 'A', 101),
  (4, 'Sneha',   23, 'C', 103),
  (5, 'Arjun',   22, 'B', 102),
  (6, 'Kavya',   20, 'A', 101);

CREATE TABLE IF NOT EXISTS departments (dept_id, dept_name, hod);
INSERT INTO departments VALUES
  (101, 'Computer Science', 'Dr. Sharma'),
  (102, 'Mathematics',      'Dr. Patel'),
  (103, 'Physics',          'Dr. Mehta'),
  (104, 'Chemistry',        'Dr. Rao');

CREATE TABLE IF NOT EXISTS courses (course_id, title, credits, dept_id);
INSERT INTO courses VALUES
  (1, 'DBMS',              4, 101),
  (2, 'Data Structures',   3, 101),
  (3, 'Calculus',          3, 102),
  (4, 'Linear Algebra',    3, 102),
  (5, 'Mechanics',         4, 103);

-- ─── Now try these queries: ───────────────────

-- SELECT * FROM students;

-- SELECT * FROM students WHERE age > 21;

-- SELECT * FROM students ORDER BY grade ASC, name ASC;

-- SELECT grade, COUNT(*) AS total FROM students GROUP BY grade;

-- SELECT s.name, s.grade, d.dept_name
-- FROM students s JOIN departments d ON s.dept_id = d.dept_id;

-- SELECT grade, COUNT(*) AS cnt
-- FROM students GROUP BY grade HAVING cnt >= 2;`;

  document.getElementById('pgEditor').focus();
}
