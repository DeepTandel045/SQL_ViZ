// ============================================================
//  SQL JOIN Visualizer — animator.js
//  Step-based animation engine for all 6 JOIN types
//  Each step: highlight left row → scan right rows one-by-one
//             → show match/no-match → emit result row
// ============================================================

'use strict';

// ─────────────────────────────────────────────
//  HELPER: evaluate a WHERE / HAVING condition
// ─────────────────────────────────────────────
function evalCondition(cellVal, op, val) {
  const cv = !isNaN(cellVal) && cellVal !== '' ? Number(cellVal) : String(cellVal).toLowerCase();
  const v  = !isNaN(val)     && val !== ''     ? Number(val)     : String(val).toLowerCase();
  switch (op) {
    case '=':    return cv == v;
    case '!=':   return cv != v;
    case '<':    return cv <  v;
    case '>':    return cv >  v;
    case '<=':   return cv <= v;
    case '>=':   return cv >= v;
    case 'LIKE': {
      const pattern = '^' + String(val).replace(/%/g, '.*').replace(/_/g, '.') + '$';
      return new RegExp(pattern, 'i').test(String(cellVal));
    }
    default: return false;
  }
}

// ─────────────────────────────────────────────
//  HELPER: compute an aggregate over row array
// ─────────────────────────────────────────────
function computeAggregate(func, colIdx, rows) {
  if (func === 'COUNT') return colIdx < 0 ? rows.length : rows.filter(r => r[colIdx] !== null && r[colIdx] !== '').length;
  const nums = rows.map(r => Number(colIdx < 0 ? 0 : r[colIdx])).filter(v => !isNaN(v));
  switch (func) {
    case 'SUM': return nums.reduce((a, b) => a + b, 0);
    case 'AVG': return nums.length ? +(nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2) : 0;
    case 'MIN': return nums.length ? Math.min(...nums) : null;
    case 'MAX': return nums.length ? Math.max(...nums) : null;
    default:    return 0;
  }
}

// ─────────────────────────────────────────────
//  ANIMATION ENGINE CLASS
// ─────────────────────────────────────────────
class JoinAnimator {
  constructor() {
    this.steps      = [];
    this.stepIndex  = 0;
    this.playing    = false;
    this.timer      = null;
    this.resultRowCount = 0;
  }

  // ── Build steps for current operation mode ─────
  build() {
    this.steps      = [];
    this.stepIndex  = 0;
    this.resultRowCount = 0;

    const mode = state.opMode;

    if (mode === 'JOIN') {
      switch (state.currentJoin) {
        case 'INNER': this._buildInner();  break;
        case 'LEFT':  this._buildLeft();   break;
        case 'RIGHT': this._buildRight();  break;
        case 'FULL':  this._buildFull();   break;
        case 'CROSS': this._buildCross();  break;
        case 'SELF':  this._buildSelf();   break;
      }
      this.steps.push({
        type: 'done',
        explain: { icon: '🎉', text: `<strong>Animation complete!</strong> — {COUNT} row(s) returned by the <em>${state.currentJoin} JOIN</em>.`, cls: 'result' }
      });
    } else if (mode === 'QUERY') {
      switch (state.currentQueryOp) {
        case 'WHERE':       this._buildWhere();      break;
        case 'SELECT_COLS': this._buildSelectCols(); break;
        case 'ORDER_BY':    this._buildOrderBy();    break;
        case 'GROUP_BY':    this._buildGroupBy();    break;
        case 'HAVING':      this._buildHaving();     break;
        case 'DISTINCT':    this._buildDistinct();   break;
        case 'LIMIT':       this._buildLimit();      break;
        case 'AGGREGATE':   this._buildAggregate();  break;
      }
      this.steps.push({
        type: 'done',
        explain: { icon: '🎉', text: `<strong>Done!</strong> — {COUNT} row(s) returned by <em>${state.currentQueryOp.replace('_',' ')}</em>.`, cls: 'result' }
      });
    } else if (mode === 'SET') {
      switch (state.currentSetOp) {
        case 'UNION':     this._buildUnion();     break;
        case 'UNION_ALL': this._buildUnionAll();  break;
        case 'INTERSECT': this._buildIntersect(); break;
        case 'EXCEPT':    this._buildExcept();    break;
      }
      this.steps.push({
        type: 'done',
        explain: { icon: '🎉', text: `<strong>Done!</strong> — {COUNT} row(s) returned by <em>${state.currentSetOp.replace('_',' ')}</em>.`, cls: 'result' }
      });
    }

    this._updateCounter();
  }

  // ─────────────────────────────────────────
  //  INNER JOIN
  //  For each left row → scan every right row
  //  If keys match → MATCH → emit result
  //  If no match → skip
  // ─────────────────────────────────────────
  _buildInner() {
    const t1 = state.tables[1], t2 = state.tables[2];

    this.steps.push({
      type: 'intro',
      explain: { icon: '📖', text: `<strong>INNER JOIN</strong> — We scan every row in <em>${t1.name}</em> and for each, compare with every row in <em>${t2.name}</em>. Only <span class="highlight-key">matching key values</span> appear in the result.`, cls: '' }
    });

    t1.rows.forEach((lRow, li) => {
      const lKey = lRow[t1.columns.indexOf(t1.joinKey)];

      // Highlight left row
      this.steps.push({
        type: 'scan_left',
        t1RowIdx: li,
        explain: { icon: '🔍', text: `Scanning left row <strong>#${li + 1}</strong> from <em>${t1.name}</em> — key value = <span class="highlight-key">${lKey}</span>`, cls: '' }
      });

      let foundMatch = false;
      t2.rows.forEach((rRow, ri) => {
        const rKey = rRow[t2.columns.indexOf(t2.joinKey)];
        const match = lKey == rKey;

        this.steps.push({
          type: match ? 'match' : 'no_match',
          t1RowIdx: li,
          t2RowIdx: ri,
          explain: match
            ? { icon: '✅', text: `<strong>MATCH!</strong> ${t1.name}[${li + 1}].${t1.joinKey} = <span class="highlight-key">${lKey}</span> = ${t2.name}[${ri + 1}].${t2.joinKey} → row added to result`, cls: 'matched' }
            : { icon: '❌', text: `No match: <span class="highlight-key">${lKey}</span> ≠ <span class="highlight-key">${rKey}</span> — skipping`, cls: 'unmatched' },
          emitResult: match ? { left: lRow, right: rRow } : null
        });
        if (match) foundMatch = true;
      });

      if (!foundMatch) {
        this.steps.push({
          type: 'left_no_match',
          t1RowIdx: li,
          explain: { icon: '⏭', text: `No match found for left row <strong>#${li + 1}</strong> (key = <span class="highlight-key">${lKey}</span>) — <em>INNER JOIN excludes this row</em>`, cls: 'unmatched' }
        });
      }
    });
  }

  // ─────────────────────────────────────────
  //  LEFT JOIN
  //  All left rows appear; unmatched get NULL
  // ─────────────────────────────────────────
  _buildLeft() {
    const t1 = state.tables[1], t2 = state.tables[2];

    this.steps.push({
      type: 'intro',
      explain: { icon: '📖', text: `<strong>LEFT JOIN</strong> — Every row from <em>${t1.name}</em> (left) is kept. Matching rows from <em>${t2.name}</em> are joined in; if no match, right side becomes <span class="highlight-key">NULL</span>.`, cls: '' }
    });

    t1.rows.forEach((lRow, li) => {
      const lKey = lRow[t1.columns.indexOf(t1.joinKey)];
      let foundMatch = false;

      this.steps.push({
        type: 'scan_left',
        t1RowIdx: li,
        explain: { icon: '🔍', text: `Scanning left row <strong>#${li + 1}</strong> — key = <span class="highlight-key">${lKey}</span>`, cls: '' }
      });

      t2.rows.forEach((rRow, ri) => {
        const rKey = rRow[t2.columns.indexOf(t2.joinKey)];
        const match = lKey == rKey;

        this.steps.push({
          type: match ? 'match' : 'no_match',
          t1RowIdx: li,
          t2RowIdx: ri,
          explain: match
            ? { icon: '✅', text: `<strong>MATCH!</strong> key = <span class="highlight-key">${lKey}</span> — row added to result`, cls: 'matched' }
            : { icon: '❌', text: `No match: <span class="highlight-key">${lKey}</span> ≠ <span class="highlight-key">${rKey}</span>`, cls: 'unmatched' },
          emitResult: match ? { left: lRow, right: rRow } : null
        });
        if (match) foundMatch = true;
      });

      if (!foundMatch) {
        this.steps.push({
          type: 'null_right',
          t1RowIdx: li,
          explain: { icon: '⚠️', text: `No match for left row <strong>#${li + 1}</strong> (key = <span class="highlight-key">${lKey}</span>) — <em>LEFT JOIN keeps it with NULL on right</em>`, cls: 'unmatched' },
          emitResult: { left: lRow, right: null }
        });
      }
    });
  }

  // ─────────────────────────────────────────
  //  RIGHT JOIN (mirror of LEFT)
  // ─────────────────────────────────────────
  _buildRight() {
    const t1 = state.tables[1], t2 = state.tables[2];

    this.steps.push({
      type: 'intro',
      explain: { icon: '📖', text: `<strong>RIGHT JOIN</strong> — Every row from <em>${t2.name}</em> (right) is kept. Matching rows from <em>${t1.name}</em> are joined; if no match, left side becomes <span class="highlight-key">NULL</span>.`, cls: '' }
    });

    t2.rows.forEach((rRow, ri) => {
      const rKey = rRow[t2.columns.indexOf(t2.joinKey)];
      let foundMatch = false;

      this.steps.push({
        type: 'scan_right',
        t2RowIdx: ri,
        explain: { icon: '🔍', text: `Scanning right row <strong>#${ri + 1}</strong> from <em>${t2.name}</em> — key = <span class="highlight-key">${rKey}</span>`, cls: '' }
      });

      t1.rows.forEach((lRow, li) => {
        const lKey = lRow[t1.columns.indexOf(t1.joinKey)];
        const match = lKey == rKey;

        this.steps.push({
          type: match ? 'match' : 'no_match',
          t1RowIdx: li,
          t2RowIdx: ri,
          explain: match
            ? { icon: '✅', text: `<strong>MATCH!</strong> key = <span class="highlight-key">${rKey}</span> — row added to result`, cls: 'matched' }
            : { icon: '❌', text: `No match: <span class="highlight-key">${lKey}</span> ≠ <span class="highlight-key">${rKey}</span>`, cls: 'unmatched' },
          emitResult: match ? { left: lRow, right: rRow } : null
        });
        if (match) foundMatch = true;
      });

      if (!foundMatch) {
        this.steps.push({
          type: 'null_left',
          t2RowIdx: ri,
          explain: { icon: '⚠️', text: `No match for right row <strong>#${ri + 1}</strong> (key = <span class="highlight-key">${rKey}</span>) — <em>RIGHT JOIN keeps it with NULL on left</em>`, cls: 'unmatched' },
          emitResult: { left: null, right: rRow }
        });
      }
    });
  }

  // ─────────────────────────────────────────
  //  FULL OUTER JOIN
  // ─────────────────────────────────────────
  _buildFull() {
    const t1 = state.tables[1], t2 = state.tables[2];
    const matchedRight = new Set();

    this.steps.push({
      type: 'intro',
      explain: { icon: '📖', text: `<strong>FULL OUTER JOIN</strong> — All rows from <em>both</em> tables appear. Matched rows merge together; unmatched rows appear with <span class="highlight-key">NULL</span> on the missing side.`, cls: '' }
    });

    // Phase 1: left-side pass (like LEFT JOIN)
    this.steps.push({
      type: 'phase',
      explain: { icon: '▶', text: `<strong>Phase 1:</strong> Process all left rows (like a LEFT JOIN)...`, cls: '' }
    });

    t1.rows.forEach((lRow, li) => {
      const lKey = lRow[t1.columns.indexOf(t1.joinKey)];
      let foundMatch = false;

      this.steps.push({
        type: 'scan_left',
        t1RowIdx: li,
        explain: { icon: '🔍', text: `Left row <strong>#${li + 1}</strong> — key = <span class="highlight-key">${lKey}</span>`, cls: '' }
      });

      t2.rows.forEach((rRow, ri) => {
        const rKey = rRow[t2.columns.indexOf(t2.joinKey)];
        const match = lKey == rKey;

        this.steps.push({
          type: match ? 'match' : 'no_match',
          t1RowIdx: li,
          t2RowIdx: ri,
          explain: match
            ? { icon: '✅', text: `<strong>MATCH!</strong> key = <span class="highlight-key">${lKey}</span> — merged`, cls: 'matched' }
            : { icon: '❌', text: `<span class="highlight-key">${lKey}</span> ≠ <span class="highlight-key">${rKey}</span>`, cls: 'unmatched' },
          emitResult: match ? { left: lRow, right: rRow } : null
        });
        if (match) { foundMatch = true; matchedRight.add(ri); }
      });

      if (!foundMatch) {
        this.steps.push({
          type: 'null_right',
          t1RowIdx: li,
          explain: { icon: '⚠️', text: `No match for left row <strong>#${li + 1}</strong> — right side = <span class="highlight-key">NULL</span>`, cls: 'unmatched' },
          emitResult: { left: lRow, right: null }
        });
      }
    });

    // Phase 2: unmatched right rows
    const unmatchedRight = t2.rows.filter((_, ri) => !matchedRight.has(ri));
    if (unmatchedRight.length > 0) {
      this.steps.push({
        type: 'phase',
        explain: { icon: '▶', text: `<strong>Phase 2:</strong> Add unmatched right rows (with NULL on left side)...`, cls: '' }
      });

      t2.rows.forEach((rRow, ri) => {
        if (matchedRight.has(ri)) return;
        const rKey = rRow[t2.columns.indexOf(t2.joinKey)];
        this.steps.push({
          type: 'null_left',
          t2RowIdx: ri,
          explain: { icon: '⚠️', text: `Right row <strong>#${ri + 1}</strong> (key = <span class="highlight-key">${rKey}</span>) had no left match — left side = <span class="highlight-key">NULL</span>`, cls: 'unmatched' },
          emitResult: { left: null, right: rRow }
        });
      });
    }
  }

  // ─────────────────────────────────────────
  //  CROSS JOIN
  //  Every left row × every right row
  // ─────────────────────────────────────────
  _buildCross() {
    const t1 = state.tables[1], t2 = state.tables[2];
    const total = t1.rows.length * t2.rows.length;

    this.steps.push({
      type: 'intro',
      explain: { icon: '📖', text: `<strong>CROSS JOIN</strong> — No ON condition. <em>Every</em> row from <em>${t1.name}</em> is paired with <em>every</em> row from <em>${t2.name}</em>. This creates <span class="highlight-key">${t1.rows.length} × ${t2.rows.length} = ${total} rows</span>.`, cls: '' }
    });

    t1.rows.forEach((lRow, li) => {
      this.steps.push({
        type: 'scan_left',
        t1RowIdx: li,
        explain: { icon: '🔍', text: `Left row <strong>#${li + 1}</strong> — will pair with ALL ${t2.rows.length} right rows`, cls: '' }
      });

      t2.rows.forEach((rRow, ri) => {
        this.steps.push({
          type: 'match',
          t1RowIdx: li,
          t2RowIdx: ri,
          explain: { icon: '✅', text: `Pairing left[${li + 1}] × right[${ri + 1}] — always a match in CROSS JOIN`, cls: 'matched' },
          emitResult: { left: lRow, right: rRow }
        });
      });
    });
  }

  // ─────────────────────────────────────────
  //  SELF JOIN
  //  Table joins with itself (using alias)
  // ─────────────────────────────────────────
  _buildSelf() {
    const t1 = state.tables[1];

    this.steps.push({
      type: 'intro',
      explain: { icon: '📖', text: `<strong>SELF JOIN</strong> — <em>${t1.name}</em> is joined with itself using two aliases: <span class="highlight-key">a</span> and <span class="highlight-key">b</span>. Rows where <em>a.${t1.joinKey} = b.${t1.joinKey}</em> and IDs differ are shown.`, cls: '' }
    });

    // Mirror table 1 data into table 2 position for display
    state.tables[2] = JSON.parse(JSON.stringify(t1));
    renderTable(2);
    document.getElementById('t2Name').textContent = t1.name + ' (alias b)';

    t1.rows.forEach((lRow, li) => {
      const lKey = lRow[t1.columns.indexOf(t1.joinKey)];
      const lId  = lRow[t1.columns.indexOf('id')] ?? lRow[0];

      this.steps.push({
        type: 'scan_left',
        t1RowIdx: li,
        explain: { icon: '🔍', text: `Alias <em>a</em> — row <strong>#${li + 1}</strong>, key = <span class="highlight-key">${lKey}</span>`, cls: '' }
      });

      t1.rows.forEach((rRow, ri) => {
        const rKey = rRow[t1.columns.indexOf(t1.joinKey)];
        const rId  = rRow[t1.columns.indexOf('id')] ?? rRow[0];
        const match = lKey == rKey && lId != rId;

        this.steps.push({
          type: match ? 'match' : 'no_match',
          t1RowIdx: li,
          t2RowIdx: ri,
          explain: match
            ? { icon: '✅', text: `<strong>MATCH!</strong> Same ${t1.joinKey} = <span class="highlight-key">${lKey}</span>, different IDs (${lId} ≠ ${rId}) — added`, cls: 'matched' }
            : { icon: '❌', text: `${lId == rId ? 'Same row (excluded by id ≠ id)' : `${lKey} ≠ ${rKey}`}`, cls: 'unmatched' },
          emitResult: match ? { left: lRow, right: rRow } : null
        });
      });
    });
  }

  // ═══════════════════════════════════════
  //  QUERY OPERATION BUILDERS
  // ═══════════════════════════════════════

  // ── WHERE ─────────────────────────────
  _buildWhere() {
    const t1  = state.tables[1];
    const p   = readQueryParams();
    const col = p.whereCol || t1.columns[0];
    const op  = p.whereOp  || '=';
    const val = p.whereVal;
    const ci  = t1.columns.indexOf(col);

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>WHERE</strong> — Filter rows from <em>${t1.name}</em> where <span class="highlight-key">${col} ${op} '${val}'</span>. Each row is tested; passing rows go to the result.`, cls: '' } });

    t1.rows.forEach((row, ri) => {
      const cv = ci >= 0 ? row[ci] : '';
      const ok = evalCondition(cv, op, val);
      this.steps.push({ type: 'scan_left', t1RowIdx: ri,
        explain: { icon: '🔍', text: `Row <strong>#${ri+1}</strong> — <span class="highlight-key">${col} = ${cv}</span> — test: <em>${cv} ${op} '${val}'</em>`, cls: '' } });
      this.steps.push({ type: ok ? 'query_include' : 'query_exclude', t1RowIdx: ri,
        explain: ok
          ? { icon: '✅', text: `<strong>PASS:</strong> ${cv} ${op} '${val}' → row added to result`, cls: 'matched' }
          : { icon: '❌', text: `<strong>FAIL:</strong> condition false → row excluded`, cls: 'unmatched' },
        emitResult: ok ? { values: [...row] } : null });
    });
  }

  // ── SELECT COLS ────────────────────────
  _buildSelectCols() {
    const t1   = state.tables[1];
    const p    = readQueryParams();
    const cols = (p.selectedCols && p.selectedCols.length > 0) ? p.selectedCols : [...t1.columns];

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>SELECT COLS</strong> — Project columns <span class="highlight-key">[${cols.join(', ')}]</span> from <em>${t1.name}</em>. All rows kept, only chosen columns returned.`, cls: '' } });

    t1.rows.forEach((row, ri) => {
      // Create output row mathematically locked exactly to new select columns length
      const vals = cols.map(c => { const i = t1.columns.indexOf(c); return i >= 0 ? (row[i] !== undefined ? row[i] : null) : null; });
      this.steps.push({ type: 'query_include', t1RowIdx: ri,
        explain: { icon: '✅', text: `Row <strong>#${ri+1}</strong> → <span class="highlight-key">[${vals.join(', ')}]</span>`, cls: 'matched' },
        emitResult: { values: vals } });
    });
  }

  // ── ORDER BY ───────────────────────────
  _buildOrderBy() {
    const t1  = state.tables[1];
    const p   = readQueryParams();
    const col = p.orderByCol || t1.columns[0];
    const dir = p.orderByDir || 'ASC';
    const ci  = t1.columns.indexOf(col);

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>ORDER BY</strong> — Sort all rows from <em>${t1.name}</em> by <span class="highlight-key">${col} ${dir}</span>.`, cls: '' } });

    // Scan phase
    t1.rows.forEach((row, ri) => {
      const cv = ci >= 0 ? row[ci] : row[0];
      this.steps.push({ type: 'scan_left', t1RowIdx: ri,
        explain: { icon: '🔍', text: `Reading row <strong>#${ri+1}</strong> — <span class="highlight-key">${col} = ${cv}</span>`, cls: '' } });
    });

    // Sort
    const indexed = t1.rows.map((row, i) => ({ row, i }));
    indexed.sort((a, b) => {
      const av = ci >= 0 ? a.row[ci] : a.row[0];
      const bv = ci >= 0 ? b.row[ci] : b.row[0];
      const cmp = (typeof av === 'number' && typeof bv === 'number')
        ? av - bv : String(av).localeCompare(String(bv));
      return dir === 'DESC' ? -cmp : cmp;
    });

    this.steps.push({ type: 'query_sort',
      explain: { icon: '↕', text: `<strong>Sorting</strong> <span class="highlight-key">${col} ${dir}</span> — order: ${indexed.map(x => (ci>=0?x.row[ci]:x.row[0])).join(' → ')}`, cls: '' } });

    indexed.forEach(({ row, i }, idx) => {
      this.steps.push({ type: 'query_include', t1RowIdx: i,
        explain: { icon: '✅', text: `Sorted row <strong>#${idx+1}</strong> (orig #${i+1}) — <span class="highlight-key">${col} = ${ci>=0?row[ci]:row[0]}</span>`, cls: 'matched' },
        emitResult: { values: [...row] } });
    });
  }

  // ── GROUP BY ───────────────────────────
  _buildGroupBy() {
    const t1      = state.tables[1];
    const p       = readQueryParams();
    const col     = p.groupByCol || t1.columns[0];
    const aggFunc = p.aggFunc    || 'COUNT';
    const aggCol  = p.aggCol     || '*';
    const ci      = t1.columns.indexOf(col);
    const aci     = aggCol === '*' ? -1 : t1.columns.indexOf(aggCol);

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>GROUP BY</strong> — Group <em>${t1.name}</em> rows by <span class="highlight-key">${col}</span>, compute <span class="highlight-key">${aggFunc}(${aggCol})</span> per group.`, cls: '' } });

    const groups = {};
    t1.rows.forEach((row, ri) => {
      const gv = ci >= 0 ? row[ci] : row[0];
      this.steps.push({ type: 'scan_left', t1RowIdx: ri,
        explain: { icon: '🔍', text: `Row <strong>#${ri+1}</strong> — <span class="highlight-key">${col} = ${gv}</span> → group "${gv}"`, cls: '' } });
      if (!groups[gv]) groups[gv] = [];
      groups[gv].push(row);
    });

    Object.entries(groups).forEach(([gv, rows]) => {
      const agg = computeAggregate(aggFunc, aci, rows);
      this.steps.push({ type: 'query_group_emit',
        explain: { icon: '✅', text: `Group <span class="highlight-key">"${gv}"</span> (${rows.length} rows) → <span class="highlight-key">${aggFunc}(${aggCol}) = ${agg}</span>`, cls: 'matched' },
        emitResult: { values: [gv, agg] } });
    });
  }

  // ── HAVING ─────────────────────────────
  _buildHaving() {
    const t1      = state.tables[1];
    const p       = readQueryParams();
    const col     = p.havingGroupCol || p.groupByCol || t1.columns[0];
    const aggFunc = p.havingAggFunc  || p.aggFunc    || 'COUNT';
    const aggCol  = p.havingAggCol   || p.aggCol     || '*';
    const havOp   = p.havingOp  || '>';
    const havVal  = p.havingVal  || '1';
    const ci      = t1.columns.indexOf(col);
    const aci     = aggCol === '*' ? -1 : t1.columns.indexOf(aggCol);

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>HAVING</strong> — Group by <span class="highlight-key">${col}</span>, then keep only groups where <span class="highlight-key">${aggFunc}(${aggCol}) ${havOp} ${havVal}</span>.`, cls: '' } });

    const groups = {};
    t1.rows.forEach((row, ri) => {
      const gv = ci >= 0 ? row[ci] : row[0];
      this.steps.push({ type: 'scan_left', t1RowIdx: ri,
        explain: { icon: '🔍', text: `Row <strong>#${ri+1}</strong> → group <span class="highlight-key">"${gv}"</span>`, cls: '' } });
      if (!groups[gv]) groups[gv] = [];
      groups[gv].push(row);
    });

    Object.entries(groups).forEach(([gv, rows]) => {
      const agg   = computeAggregate(aggFunc, aci, rows);
      const ok    = evalCondition(agg, havOp, havVal);
      this.steps.push({ type: ok ? 'query_group_emit' : 'query_group_skip',
        explain: ok
          ? { icon: '✅', text: `Group <span class="highlight-key">"${gv}"</span> → ${aggFunc}(${aggCol}) = <span class="highlight-key">${agg}</span> — HAVING ${havOp} ${havVal}: <strong>PASS</strong>`, cls: 'matched' }
          : { icon: '❌', text: `Group <span class="highlight-key">"${gv}"</span> → ${aggFunc}(${aggCol}) = <span class="highlight-key">${agg}</span> — HAVING ${havOp} ${havVal}: <strong>FAIL</strong> — excluded`, cls: 'unmatched' },
        emitResult: ok ? { values: [gv, agg] } : null });
    });
  }

  // ── DISTINCT ───────────────────────────
  _buildDistinct() {
    const t1  = state.tables[1];
    const p   = readQueryParams();
    const col = p.distinctCol || t1.columns[0];
    const ci  = t1.columns.indexOf(col);

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>DISTINCT</strong> — Return unique values of <span class="highlight-key">${col}</span> from <em>${t1.name}</em>. Duplicate values are dropped.`, cls: '' } });

    const seen = new Set();
    t1.rows.forEach((row, ri) => {
      const val  = ci >= 0 ? row[ci] : row[0];
      const isDup = seen.has(String(val));
      this.steps.push({ type: 'scan_left', t1RowIdx: ri,
        explain: { icon: '🔍', text: `Row <strong>#${ri+1}</strong> — <span class="highlight-key">${col} = ${val}</span> — ${isDup ? 'already seen' : 'new value'}`, cls: '' } });
      this.steps.push({ type: isDup ? 'query_exclude' : 'query_include', t1RowIdx: ri,
        explain: isDup
          ? { icon: '❌', text: `Duplicate <span class="highlight-key">${val}</span> — skipped`, cls: 'unmatched' }
          : { icon: '✅', text: `Unique <span class="highlight-key">${val}</span> — added to result`, cls: 'matched' },
        emitResult: isDup ? null : { values: [val] } });
      if (!isDup) seen.add(String(val));
    });
  }

  // ── LIMIT / OFFSET ─────────────────────
  _buildLimit() {
    const t1  = state.tables[1];
    const p   = readQueryParams();
    const lim = p.limitN  >= 0 ? p.limitN  : 3;
    const off = p.offsetN >= 0 ? p.offsetN : 0;

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>LIMIT / OFFSET</strong> — Return <span class="highlight-key">${lim}</span> rows from <em>${t1.name}</em> starting at offset <span class="highlight-key">${off}</span> (rows ${off+1}–${off+lim}).`, cls: '' } });

    t1.rows.forEach((row, ri) => {
      if (ri < off) {
        this.steps.push({ type: 'query_exclude', t1RowIdx: ri,
          explain: { icon: '⏭', text: `Row <strong>#${ri+1}</strong> — skipped by OFFSET (${off})`, cls: 'unmatched' }, emitResult: null });
      } else if (ri < off + lim) {
        this.steps.push({ type: 'query_include', t1RowIdx: ri,
          explain: { icon: '✅', text: `Row <strong>#${ri+1}</strong> — within LIMIT (row ${ri-off+1} of ${lim}) → included`, cls: 'matched' },
          emitResult: { values: [...row] } });
      } else {
        this.steps.push({ type: 'query_exclude', t1RowIdx: ri,
          explain: { icon: '⏹', text: `Row <strong>#${ri+1}</strong> — LIMIT of ${lim} reached → excluded`, cls: 'unmatched' }, emitResult: null });
      }
    });
  }

  // ── AGGREGATE ──────────────────────────
  _buildAggregate() {
    const t1      = state.tables[1];
    const p       = readQueryParams();
    const aggFunc = p.aggFunc || 'COUNT';
    const aggCol  = p.aggCol  || '*';
    const aci     = aggCol === '*' ? -1 : t1.columns.indexOf(aggCol);

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>AGGREGATE</strong> — Compute <span class="highlight-key">${aggFunc}(${aggCol})</span> over all rows in <em>${t1.name}</em>.`, cls: '' } });

    t1.rows.forEach((row, ri) => {
      const v = aci >= 0 ? row[aci] : '*';
      this.steps.push({ type: 'scan_left', t1RowIdx: ri,
        explain: { icon: '🔍', text: `Scanning row <strong>#${ri+1}</strong> — <span class="highlight-key">${aggCol} = ${v}</span>`, cls: '' } });
    });

    const result = computeAggregate(aggFunc, aci, t1.rows);
    this.steps.push({ type: 'query_group_emit',
      explain: { icon: '✅', text: `<strong>Result:</strong> <span class="highlight-key">${aggFunc}(${aggCol}) = ${result}</span>`, cls: 'matched' },
      emitResult: { values: [result] } });
  }

  // ═══════════════════════════════════════
  //  SET OPERATION BUILDERS
  // ═══════════════════════════════════════

  _buildUnion() {
    const t1 = state.tables[1], t2 = state.tables[2];
    const keyCol = t1.joinKey;
    const ki1 = t1.columns.indexOf(keyCol), ki2 = t2.columns.indexOf(keyCol);

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>UNION</strong> — Combine <em>${t1.name}</em> and <em>${t2.name}</em> on <span class="highlight-key">${keyCol}</span>, removing duplicates.`, cls: '' } });

    const seen = new Set();
    t1.rows.forEach((row, ri) => {
      const v = ki1 >= 0 ? row[ki1] : row[0];
      const dup = seen.has(String(v));
      this.steps.push({ type: 'set_scan_t1', t1RowIdx: ri,
        explain: { icon: '🔍', text: `T1 row <strong>#${ri+1}</strong> — <span class="highlight-key">${keyCol} = ${v}</span>`, cls: '' } });
      this.steps.push({ type: dup ? 'set_exclude' : 'set_include_t1', t1RowIdx: ri,
        explain: dup
          ? { icon: '❌', text: `Duplicate <span class="highlight-key">${v}</span> — skipped`, cls: 'unmatched' }
          : { icon: '✅', text: `Added <span class="highlight-key">${v}</span> from T1`, cls: 'matched' },
        emitResult: dup ? null : { values: [v] } });
      if (!dup) seen.add(String(v));
    });

    t2.rows.forEach((row, ri) => {
      const v = ki2 >= 0 ? row[ki2] : row[0];
      const dup = seen.has(String(v));
      this.steps.push({ type: 'set_scan_t2', t2RowIdx: ri,
        explain: { icon: '🔍', text: `T2 row <strong>#${ri+1}</strong> — <span class="highlight-key">${keyCol} = ${v}</span>`, cls: '' } });
      this.steps.push({ type: dup ? 'set_exclude' : 'set_include_t2', t2RowIdx: ri,
        explain: dup
          ? { icon: '❌', text: `Duplicate <span class="highlight-key">${v}</span> already in result — skipped (UNION deduplicates)`, cls: 'unmatched' }
          : { icon: '✅', text: `Added <span class="highlight-key">${v}</span> from T2`, cls: 'matched' },
        emitResult: dup ? null : { values: [v] } });
      if (!dup) seen.add(String(v));
    });
  }

  _buildUnionAll() {
    const t1 = state.tables[1], t2 = state.tables[2];
    const keyCol = t1.joinKey;
    const ki1 = t1.columns.indexOf(keyCol), ki2 = t2.columns.indexOf(keyCol);

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>UNION ALL</strong> — Combine ALL rows from <em>${t1.name}</em> and <em>${t2.name}</em> on <span class="highlight-key">${keyCol}</span>. Duplicates are kept.`, cls: '' } });

    t1.rows.forEach((row, ri) => {
      const v = ki1 >= 0 ? row[ki1] : row[0];
      this.steps.push({ type: 'set_scan_t1', t1RowIdx: ri,
        explain: { icon: '🔍', text: `T1 row <strong>#${ri+1}</strong> — <span class="highlight-key">${keyCol} = ${v}</span>`, cls: '' } });
      this.steps.push({ type: 'set_include_t1', t1RowIdx: ri,
        explain: { icon: '✅', text: `Row added from T1 (UNION ALL keeps all)`, cls: 'matched' },
        emitResult: { values: [v] } });
    });

    t2.rows.forEach((row, ri) => {
      const v = ki2 >= 0 ? row[ki2] : row[0];
      this.steps.push({ type: 'set_scan_t2', t2RowIdx: ri,
        explain: { icon: '🔍', text: `T2 row <strong>#${ri+1}</strong> — <span class="highlight-key">${keyCol} = ${v}</span>`, cls: '' } });
      this.steps.push({ type: 'set_include_t2', t2RowIdx: ri,
        explain: { icon: '✅', text: `Row added from T2 (UNION ALL keeps all)`, cls: 'matched' },
        emitResult: { values: [v] } });
    });
  }

  _buildIntersect() {
    const t1 = state.tables[1], t2 = state.tables[2];
    const keyCol = t1.joinKey;
    const ki1 = t1.columns.indexOf(keyCol), ki2 = t2.columns.indexOf(keyCol);
    const t2Vals = new Set(t2.rows.map(r => String(ki2 >= 0 ? r[ki2] : r[0])));
    const seen = new Set();

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>INTERSECT</strong> — Return rows whose <span class="highlight-key">${keyCol}</span> appears in <em>both</em> tables.`, cls: '' } });

    t1.rows.forEach((row, ri) => {
      const v = ki1 >= 0 ? row[ki1] : row[0];
      const inT2 = t2Vals.has(String(v));
      const dup  = seen.has(String(v));
      this.steps.push({ type: 'set_scan_t1', t1RowIdx: ri,
        explain: { icon: '🔍', text: `T1 row <strong>#${ri+1}</strong> — <span class="highlight-key">${keyCol} = ${v}</span> — checking T2...`, cls: '' } });
      this.steps.push({ type: (inT2 && !dup) ? 'set_include_t1' : 'set_exclude', t1RowIdx: ri,
        explain: (inT2 && !dup)
          ? { icon: '✅', text: `<span class="highlight-key">${v}</span> found in T2 → included in INTERSECT`, cls: 'matched' }
          : dup ? { icon: '❌', text: `<span class="highlight-key">${v}</span> already added`, cls: 'unmatched' }
               : { icon: '❌', text: `<span class="highlight-key">${v}</span> not in T2 → excluded`, cls: 'unmatched' },
        emitResult: (inT2 && !dup) ? { values: [v] } : null });
      if (inT2 && !dup) seen.add(String(v));
    });
  }

  _buildExcept() {
    const t1 = state.tables[1], t2 = state.tables[2];
    const keyCol = t1.joinKey;
    const ki1 = t1.columns.indexOf(keyCol), ki2 = t2.columns.indexOf(keyCol);
    const t2Vals = new Set(t2.rows.map(r => String(ki2 >= 0 ? r[ki2] : r[0])));
    const seen = new Set();

    this.steps.push({ type: 'intro', explain: { icon: '📖',
      text: `<strong>EXCEPT</strong> — Return rows from <em>${t1.name}</em> whose <span class="highlight-key">${keyCol}</span> does <em>not</em> appear in <em>${t2.name}</em>.`, cls: '' } });

    t1.rows.forEach((row, ri) => {
      const v = ki1 >= 0 ? row[ki1] : row[0];
      const notInT2 = !t2Vals.has(String(v));
      const dup     = seen.has(String(v));
      this.steps.push({ type: 'set_scan_t1', t1RowIdx: ri,
        explain: { icon: '🔍', text: `T1 row <strong>#${ri+1}</strong> — <span class="highlight-key">${keyCol} = ${v}</span> — checking T2...`, cls: '' } });
      this.steps.push({ type: (notInT2 && !dup) ? 'set_include_t1' : 'set_exclude', t1RowIdx: ri,
        explain: (notInT2 && !dup)
          ? { icon: '✅', text: `<span class="highlight-key">${v}</span> absent from T2 → included in EXCEPT`, cls: 'matched' }
          : !notInT2 ? { icon: '❌', text: `<span class="highlight-key">${v}</span> exists in T2 → excluded by EXCEPT`, cls: 'unmatched' }
                     : { icon: '❌', text: `<span class="highlight-key">${v}</span> already added`, cls: 'unmatched' },
        emitResult: (notInT2 && !dup) ? { values: [v] } : null });
      if (notInT2 && !dup) seen.add(String(v));
    });
  }

  // ─────────────────────────────────────────
  //  STEP EXECUTION
  // ─────────────────────────────────────────
  executeStep(step) {
    if (!step) return;

    // Reset all scanning highlights
    clearRowClasses(1);
    clearRowClasses(2);

    switch (step.type) {
      case 'intro':
      case 'phase':
        // Just show explanation
        break;

      case 'scan_left':
        this._highlightRow(1, step.t1RowIdx, 'row-scanning');
        break;

      case 'scan_right':
        this._highlightRow(2, step.t2RowIdx, 'row-scanning-right');
        break;

      case 'match':
        this._highlightRow(1, step.t1RowIdx, 'row-matched');
        this._highlightRow(2, step.t2RowIdx, 'row-matched');
        if (step.emitResult) {
          this._emitBeam(step.t1RowIdx, step.t2RowIdx, true);
          setTimeout(() => {
            addResultRow(step.emitResult.left, step.emitResult.right, this.resultRowCount);
            this.resultRowCount++;
            this._updateResultCount();
          }, getStepDelay() * 0.4);
        }
        break;

      case 'no_match':
        this._highlightRow(1, step.t1RowIdx, 'row-scanning');
        this._highlightRow(2, step.t2RowIdx, 'row-unmatched');
        this._emitBeam(step.t1RowIdx, step.t2RowIdx, false);
        break;

      case 'null_right':
        this._highlightRow(1, step.t1RowIdx, 'row-null');
        if (step.emitResult) {
          setTimeout(() => {
            addResultRow(step.emitResult.left, step.emitResult.right, this.resultRowCount);
            this.resultRowCount++;
            this._updateResultCount();
          }, getStepDelay() * 0.4);
        }
        break;

      case 'null_left':
        if (step.t2RowIdx !== undefined) this._highlightRow(2, step.t2RowIdx, 'row-null');
        if (step.emitResult) {
          setTimeout(() => {
            addResultRow(step.emitResult.left, step.emitResult.right, this.resultRowCount);
            this.resultRowCount++;
            this._updateResultCount();
          }, getStepDelay() * 0.4);
        }
        break;

      case 'left_no_match':
        this._highlightRow(1, step.t1RowIdx, 'row-unmatched');
        break;

      // ── QUERY op step types ──────────────
      case 'query_include':
        this._highlightRow(1, step.t1RowIdx, 'row-matched');
        if (step.emitResult) {
          setTimeout(() => {
            addSingleResultRow(step.emitResult.values, this.resultRowCount);
            this.resultRowCount++;
            this._updateResultCount();
          }, getStepDelay() * 0.4);
        }
        break;

      case 'query_exclude':
        this._highlightRow(1, step.t1RowIdx, 'row-unmatched');
        break;

      case 'query_sort':        // sorting announce — no row highlight needed
      case 'query_group_skip':  // HAVING fail — just show explanation
        break;

      case 'query_group_emit':
        if (step.emitResult) {
          setTimeout(() => {
            addSingleResultRow(step.emitResult.values, this.resultRowCount);
            this.resultRowCount++;
            this._updateResultCount();
          }, getStepDelay() * 0.4);
        }
        break;

      // ── SET op step types ────────────────
      case 'set_scan_t1':
        this._highlightRow(1, step.t1RowIdx, 'row-scanning');
        break;

      case 'set_scan_t2':
        this._highlightRow(2, step.t2RowIdx, 'row-scanning-right');
        break;

      case 'set_include_t1':
        this._highlightRow(1, step.t1RowIdx, 'row-matched');
        if (step.emitResult) {
          setTimeout(() => {
            addSingleResultRow(step.emitResult.values, this.resultRowCount);
            this.resultRowCount++;
            this._updateResultCount();
          }, getStepDelay() * 0.4);
        }
        break;

      case 'set_include_t2':
        this._highlightRow(2, step.t2RowIdx, 'row-matched');
        if (step.emitResult) {
          setTimeout(() => {
            addSingleResultRow(step.emitResult.values, this.resultRowCount);
            this.resultRowCount++;
            this._updateResultCount();
          }, getStepDelay() * 0.4);
        }
        break;

      case 'set_exclude':
        if (step.t1RowIdx !== undefined) this._highlightRow(1, step.t1RowIdx, 'row-unmatched');
        if (step.t2RowIdx !== undefined) this._highlightRow(2, step.t2RowIdx, 'row-unmatched');
        break;

      case 'done':
        this.playing = false;
        clearInterval(this.timer);
        this.timer = null;
        this._setPlayBtn(false);
        clearRowClasses(1);
        clearRowClasses(2);
        break;
    }

    // Show explanation
    if (step.explain) {
      let text = step.explain.text;
      if (text.includes('{COUNT}')) {
        text = text.replace('{COUNT}', this.resultRowCount);
      }
      setExplain(step.explain.icon, text, step.explain.cls);
    }

    this._updateCounter();
  }

  _highlightRow(tableNum, rowIdx, cls) {
    const row = getRow(tableNum, rowIdx);
    if (row) {
      row.classList.add(cls);
      if (cls === 'row-scanning' || cls === 'row-scanning-right') {
        row.classList.add('row-pointer');
        row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }
  }

  _emitBeam(li, ri, isMatch) {
    const t1Row = getRow(1, li);
    const t2Row = getRow(2, ri);
    if (!t1Row || !t2Row) return;

    const r1 = t1Row.getBoundingClientRect();
    const r2 = t2Row.getBoundingClientRect();
    const mainContent = document.querySelector('.main-content');
    const mc = mainContent.getBoundingClientRect();

    const scrollTop = mainContent.scrollTop;
    const scrollLeft = mainContent.scrollLeft;

    const x1 = r1.right - mc.left + scrollLeft;
    const y1 = r1.top + r1.height / 2 - mc.top + scrollTop;
    const x2 = r2.left - mc.left + scrollLeft;
    const y2 = r2.top + r2.height / 2 - mc.top + scrollTop;

    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.sqrt(dx * dx + dy * dy);
    const angle = Math.atan2(dy, dx) * (180 / Math.PI);

    const beam = document.createElement('div');
    beam.className = 'beam-line';
    beam.style.cssText = `
      left: ${x1}px;
      top: ${y1}px;
      width: ${len}px;
      transform: rotate(${angle}deg);
      background: linear-gradient(90deg, ${isMatch ? 'var(--cyan), var(--green), var(--cyan)' : 'var(--pink), #ff000060, var(--pink)'});
      animation: beamGlow ${getStepDelay() * 0.8}ms ease forwards;
    `;
    document.getElementById('beamOverlay').appendChild(beam);
    setTimeout(() => beam.remove(), getStepDelay() * 0.85);
  }

  _updateResultCount() {
    document.getElementById('resultCount').textContent = this.resultRowCount + ' row' + (this.resultRowCount !== 1 ? 's' : '');
  }

  _updateCounter() {
    document.getElementById('stepCounter').textContent =
      `Step ${this.stepIndex} / ${this.steps.length - 1}`;
  }

  _setPlayBtn(isPlaying) {
    const btn = document.getElementById('playBtn');
    if (isPlaying) {
      btn.textContent = '⏸ Pause';
      btn.classList.add('paused');
    } else {
      btn.textContent = '▶ Play';
      btn.classList.remove('paused');
    }
  }

  // ─────────────────────────────────────────
  //  PLAYBACK CONTROLS
  // ─────────────────────────────────────────
  play() {
    if (this.steps.length === 0) this.build();
    if (this.stepIndex === 0) {
      this._buildResultHeaderForMode();
    }
    this.playing = true;
    this._setPlayBtn(true);
    this._tick();
  }

  _buildResultHeaderForMode() {
    const p  = readQueryParams();
    const op = state.currentQueryOp;
    if (state.opMode === 'JOIN') {
      buildResultHeader();
    } else if (state.opMode === 'QUERY') {
      let cols;
      if (op === 'SELECT_COLS') {
        cols = (p.selectedCols && p.selectedCols.length) ? p.selectedCols : [...state.tables[1].columns];
      } else if (op === 'GROUP_BY') {
        const gc = p.groupByCol || state.tables[1].columns[0];
        cols = [gc, `${p.aggFunc||'COUNT'}(${p.aggCol||'*'})` ];
      } else if (op === 'HAVING') {
        const gc = p.havingGroupCol || p.groupByCol || state.tables[1].columns[0];
        cols = [gc, `${p.havingAggFunc||p.aggFunc||'COUNT'}(${p.havingAggCol||p.aggCol||'*'})` ];
      } else if (op === 'DISTINCT') {
        cols = [p.distinctCol || state.tables[1].columns[0]];
      } else if (op === 'AGGREGATE') {
        cols = [`${p.aggFunc||'COUNT'}(${p.aggCol||'*'})`];
      } else {
        cols = [...state.tables[1].columns];
      }
      buildSingleTableResultHeader(cols);
    } else {
      buildSingleTableResultHeader([state.tables[1].joinKey]);
    }
  }

  pause() {
    this.playing = false;
    clearInterval(this.timer);
    this.timer = null;
    this._setPlayBtn(false);
  }

  _tick() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.stepIndex >= this.steps.length) {
        this.pause();
        if (typeof playCompletionChime === 'function') playCompletionChime(); // 🎵 Play magical completion chime
        return;
      }
      this.executeStep(this.steps[this.stepIndex]);
      this.stepIndex++;
    }, getStepDelay());
  }

  stepForward() {
    if (this.stepIndex === 0 && this.steps.length === 0) {
      this.build();
      this._buildResultHeaderForMode();
    }
    if (this.stepIndex < this.steps.length) {
      this.executeStep(this.steps[this.stepIndex]);
      this.stepIndex++;
    }
  }

  stepBackward() {
    // Rebuild to previous step state
    if (this.stepIndex <= 1) return;
    const target = this.stepIndex - 2;
    this.reset();
    this.build();
    this._buildResultHeaderForMode();
    for (let i = 0; i <= target; i++) {
      this.executeStep(this.steps[i]);
    }
    this.stepIndex = target + 1;
  }

  reset() {
    this.pause();
    this.steps = [];
    this.stepIndex = 0;
    this.resultRowCount = 0;
    clearRowClasses(1);
    clearRowClasses(2);
    clearResultTable();
    document.getElementById('beamOverlay').innerHTML = '';
    const opName = state.opMode === 'JOIN' ? state.currentJoin + ' JOIN'
                 : state.opMode === 'QUERY' ? state.currentQueryOp.replace('_',' ')
                 : state.currentSetOp.replace('_',' ');
    setExplain('💡', `Select an operation and press <strong>▶ Play</strong> to begin the step-by-step animation. Current: <em>${opName}</em>`, '');
    this._updateCounter();
    this._setPlayBtn(false);

    // Reset table 2 if it was mirrored for SELF
    if (state.opMode === 'JOIN' && state.currentJoin !== 'SELF') {
      if (JSON.stringify(state.tables[2]) === JSON.stringify(state.tables[1])) {
        state.tables[2] = JSON.parse(JSON.stringify(DEFAULT_TABLES[2]));
        renderTable(2);
        document.getElementById('t2Name').textContent = state.tables[2].name;
      }
    }
  }

  updateSpeed() {
    // If currently playing, restart tick with new interval
    if (this.playing) {
      this._tick();
    }
  }
}

// ─────────────────────────────────────────────
//  GLOBAL INSTANCE
// ─────────────────────────────────────────────
window.animator = new JoinAnimator();

// ─────────────────────────────────────────────
//  GLOBAL CONTROL FUNCTIONS (called from HTML)
// ─────────────────────────────────────────────
function togglePlay() {
  if (window.animator.playing) {
    window.animator.pause();
  } else {
    window.animator.play();
  }
}

function stepForward() {
  window.animator.pause();
  window.animator.stepForward();
}

function stepBackward() {
  window.animator.pause();
  window.animator.stepBackward();
}

function resetAnimation() {
  window.animator.reset();
  window.animator.build(); // pre-build steps so counter shows correctly
  document.getElementById('stepCounter').textContent = 'Step 0 / ' + (window.animator.steps.length - 1);
}