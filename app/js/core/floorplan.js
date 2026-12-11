/* 교실 배치도: 한글(.hwpx) 파일의 표를 층별 배치도로 읽고, 고사실과 연결한다.
 *
 * .hwpx는 zip 파일이며 Contents/section*.xml 안의 표(<hp:tbl>)를 그대로 읽는다.
 * 표 하나 = 층 하나. 칸 위치(cellAddr)·병합(cellSpan)·너비(cellSz)를 그대로 써서 화면에 같은 모양으로 그린다.
 */
(function (root) {
  const TT = (root.TT = root.TT || {});

  const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  const attr = (tag, name) => {
    const m = tag.match(new RegExp('\\b' + name + '="([^"]*)"'));
    return m ? m[1] : null;
  };

  /** 문단마다 한 줄로 칸 안의 글자 읽기 */
  function cellText(xml) {
    return xml.split(/<hp:p[\s>]/).slice(1)
      .map((p) => unesc((p.match(/<hp:t>([^<]*)<\/hp:t>|<hp:t\/>/g) || []).map((t) => t.replace(/<\/?hp:t\/?>/g, '')).join('')).trim())
      .filter(Boolean).join('\n');
  }

  /** 섹션 xml → 표 목록 */
  TT.parseHwpxTables = function (xml) {
    const tables = [];
    const re = /<hp:tbl\s[^>]*>([\s\S]*?)<\/hp:tbl>/g;
    let m;
    while ((m = re.exec(xml))) {
      const head = m[0].slice(0, m[0].indexOf('>') + 1);
      const rows = +attr(head, 'rowCnt') || 0;
      const cols = +attr(head, 'colCnt') || 0;
      const cells = [];
      const colW = new Array(cols).fill(0);
      const rowH = new Array(rows).fill(0);
      const tcs = m[1].match(/<hp:tc[\s>][\s\S]*?<\/hp:tc>/g) || [];
      for (const tc of tcs) {
        const addr = tc.match(/<hp:cellAddr[^>]*>/)?.[0] || '';
        const span = tc.match(/<hp:cellSpan[^>]*>/)?.[0] || '';
        const sz = tc.match(/<hp:cellSz[^>]*>/)?.[0] || '';
        const c = +attr(addr, 'colAddr') || 0;
        const r = +attr(addr, 'rowAddr') || 0;
        const cs = +attr(span, 'colSpan') || 1;
        const rs = +attr(span, 'rowSpan') || 1;
        const w = +attr(sz, 'width') || 0;
        const hh = +attr(sz, 'height') || 0;
        if (cs === 1 && c < cols) colW[c] = Math.max(colW[c], w);
        if (rs === 1 && r < rows) rowH[r] = Math.max(rowH[r], hh);
        cells.push({ r, c, rs, cs, text: cellText(tc.replace(/<hp:cellAddr[\s\S]*$/, '')) });
      }
      // 너비를 알 수 없는 열 → 병합 칸에서 나눠 추정, 그래도 없으면 평균
      const avg = (a) => { const v = a.filter(Boolean); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : 1; };
      const fill = (a) => { const d = avg(a); return a.map((x) => x || d); };
      tables.push({ rows, cols, colW: fill(colW), rowH: fill(rowH), cells });
    }
    return tables;
  };

  const FLOOR_RE = /^(지하\s*\d+|B\d+|\d+)\s*층$/;

  /** 표 → 층 { id, name, rows, cols, colW, rowH, cells } (층 이름 칸·건물 이름 칸은 label로 표시) */
  function toFloor(t, i) {
    let name = null;
    for (const cell of t.cells) {
      const one = cell.text.replace(/\s+/g, '');
      if (!name && FLOOR_RE.test(one)) { name = one; cell.label = true; }
      else if (/^(전관|후관|본관|별관|신관|구관|동관|서관|남관|북관)$/.test(one)) cell.label = true;
    }
    t.cells.forEach((cell, j) => (cell.key = `f${i}:${j}`));
    return { id: 'f' + i, name: name || `표 ${i + 1}`, ...t };
  }

  /** 압축 파일(zip) 안의 section xml 읽기. SheetJS의 CFB(zip 읽기) 사용 */
  TT.parseHwpx = function (u8, XLSX) {
    XLSX = XLSX || root.XLSX;
    const z = XLSX.CFB.read(u8, { type: 'array' });
    const parts = z.FullPaths.map((p, i) => ({ p, i, m: p.match(/Contents\/section(\d+)\.xml$/i) }))
      .filter((x) => x.m).sort((a, b) => a.m[1] - b.m[1]);
    if (!parts.length) throw new Error('한글(.hwpx) 파일에서 본문을 찾지 못했습니다. 한글에서 [다른 이름으로 저장 → HWPX]로 저장한 파일인지 확인하세요.');
    const dec = new TextDecoder('utf-8');
    const tables = [];
    for (const x of parts) tables.push(...TT.parseHwpxTables(dec.decode(z.FileIndex[x.i].content)));
    const floors = tables.filter((t) => t.rows > 1 && t.cols > 1).map(toFloor);
    if (!floors.length) throw new Error('파일에 표가 없습니다. 층마다 표로 그린 교실 배치도를 올려 주세요.');
    return floors;
  };

  /* ---------- 고사실 ↔ 배치도 칸 연결 ---------- */
  const norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
  /** 칸 글자에서 비교용 이름들: 전체, 첫 줄, 괄호 앞, 괄호 안 */
  function cellNames(text) {
    const all = norm(text);
    const first = norm(String(text).split('\n')[0]);
    const out = new Set([all, first]);
    for (const s of [all, first]) {
      const m = s.match(/^([^(]+)\(([^)]*)\)/);
      if (m) { out.add(m[1]); out.add(m[2]); }
    }
    out.delete('');
    return out;
  }
  function roomNames(room, state) {
    const out = new Set([norm(room.name)]);
    const m = norm(room.name).match(/^([^(]+)\(/);
    if (m) out.add(m[1]);
    // 학급 교실: '2-3', '3반' 등 → 학년-반 형태도 맞춰 보기
    if (room.cls && state.meta?.grade) out.add(`${state.meta.grade}-${room.cls}`);
    out.delete('');
    return out;
  }

  /** 고사실id → { floorId, key, cell, manual } (연결 안 된 방은 없음) */
  TT.planLinks = function (state) {
    const plan = state.floorPlan;
    const out = new Map();
    if (!plan || !plan.floors?.length) return out;
    const byKey = new Map();
    const index = new Map(); // 이름 → [칸]
    for (const f of plan.floors) {
      for (const cell of f.cells) {
        byKey.set(cell.key, { floor: f, cell });
        if (cell.label || !cell.text) continue;
        for (const n of cellNames(cell.text)) {
          if (!index.has(n)) index.set(n, []);
          index.get(n).push({ floor: f, cell });
        }
      }
    }
    const manual = state.planLinks || {};
    const used = new Set();
    for (const r of state.rooms) {
      const k = manual[r.id];
      if (k === '-') continue; // 배치도에 없음으로 지정
      if (k && byKey.has(k)) { out.set(r.id, { ...byKey.get(k), manual: true }); used.add(k); }
    }
    for (const r of state.rooms) {
      if (out.has(r.id) || manual[r.id] === '-') continue;
      for (const n of roomNames(r, state)) {
        const hit = (index.get(n) || []).find((x) => !used.has(x.cell.key));
        if (hit) { out.set(r.id, { ...hit, manual: false }); used.add(hit.cell.key); break; }
      }
    }
    return out;
  };

  /** 연결할 수 있는 칸 목록 (글자가 있는 칸) — 선택 상자용 */
  TT.planCells = function (state) {
    const plan = state.floorPlan;
    if (!plan) return [];
    return plan.floors.flatMap((f) => f.cells.filter((c) => c.text && !c.label)
      .map((c) => ({ key: c.key, floor: f.name, text: c.text.replace(/\n/g, ' ') })));
  };
})(typeof window !== 'undefined' ? window : globalThis);
