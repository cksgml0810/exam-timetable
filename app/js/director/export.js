/* 감독 배치 엑셀: 날짜별 감독표 · 감독 시수표 · 교사별 감독 일정 */
(function (root) {
  const TT = (root.TT = root.TT || {});

  const thin = { style: 'thin', color: { argb: 'FF9CA3AF' } };
  const BORDER = { top: thin, left: thin, bottom: thin, right: thin };
  const FILL = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
  const C = { head: 'FFE5E7EB', grade: 'FFDBE4FF', wait: 'FFE0F2FE', conv: 'FFFEF3E2', exam: 'FFFFFFFF', input: 'FFFFF7CC', manual: 'FFF3F4F6' };

  function put(ws, r, c, v, o = {}) {
    const cell = ws.getCell(r, c);
    cell.value = v;
    cell.alignment = { horizontal: o.align || 'center', vertical: 'middle', wrapText: true };
    cell.font = { name: '맑은 고딕', size: o.size || 10, bold: !!o.bold, color: o.color ? { argb: o.color } : undefined };
    if (o.fill) cell.fill = FILL(o.fill);
    if (o.border !== false) cell.border = BORDER;
    return cell;
  }
  function merge(ws, r1, c1, r2, c2) {
    if (r1 === r2 && c1 === c2) return;
    ws.mergeCells(r1, c1, r2, c2);
  }
  /** 병합할 칸 모두에 테두리 (병합 후 바깥 선이 끊기지 않게) */
  function box(ws, r1, c1, r2, c2, v, o) {
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) put(ws, r, c, r === r1 && c === c1 ? v : null, o);
    merge(ws, r1, c1, r2, c2);
  }
  const minus = (time, min) => {
    const m = String(time || '').match(/(\d{1,2}):(\d{2})/);
    if (!m) return '';
    const t = +m[1] * 60 + +m[2] - min;
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  };

  function context(ds) {
    const slots = TT.dSlots(ds);
    const duties = TT.dDuties(ds, slots);
    const { assign } = TT.dResolve(ds, duties);
    const stats = TT.dStats(ds, duties, assign);
    const names = new Map(ds.teachers.map((t) => [t.id, t.name]));
    const nameOf = (d) => (d && assign.get(d.key)?.tid ? names.get(assign.get(d.key).tid) : '');
    return { slots, duties, assign, stats, nameOf, title: TT.dExamTitle ? TT.dExamTitle(ds) : ds.title };
  }

  /* ---------- 날짜별 감독표 ---------- */
  function sheetDay(wb, ds, ctx, dayKey) {
    const daySlots = ctx.slots.filter((s) => s.dayKey === dayKey);
    const first = daySlots[0];
    const ws = wb.addWorksheet(`${first.dayNo}일차 ${first.dayLabel.replace(/[/\\?*[\]:]/g, '.')}`.slice(0, 31));
    // 학년마다 그날 가장 많이 쓰는 방 수만큼 열을 잡음 (학년 칸 위치를 교시마다 같게)
    const grades = ds.grades.filter((g) => daySlots.some((s) => s.byGrade.has(g.id)));
    const colsOf = (s, g) => {
      const sl = s.byGrade.get(g.id);
      if (!sl) return [];
      const order = new Map(g.project.rooms.map((r, i) => [r.id, i]));
      return sl.rooms.filter((x) => x.kind !== 'empty').sort((a, b) => order.get(a.room.id) - order.get(b.room.id));
    };
    const width = new Map(grades.map((g) => [g.id, Math.max(1, ...daySlots.map((s) => colsOf(s, g).length))]));
    const start = new Map();
    let c0 = 4;
    for (const g of grades) { start.set(g.id, c0); c0 += width.get(g.id); }
    const last = c0 - 1;
    ws.getColumn(1).width = 11; ws.getColumn(2).width = 8; ws.getColumn(3).width = 6;
    for (let c = 4; c <= last; c++) ws.getColumn(c).width = 8.5;

    // 제목 + 이름 넣는 칸 (넣으면 그 선생님 칸이 칠해짐)
    const inputCol = last;
    box(ws, 1, 1, 1, Math.max(3, last - 4), `${ctx.title ? ctx.title + ' ' : ''}${first.dayNo}일차 감독표`, { bold: true, size: 16, border: false, align: 'left' });
    if (last - 3 >= 4) box(ws, 1, last - 3, 1, inputCol - 1, '이름 찾기 (일부만 써도 됨) →', { bold: true, border: false, align: 'right' });
    put(ws, 1, inputCol, '', { fill: C.input, bold: true, size: 11 });
    ws.getRow(1).height = 30;
    // 별도 고사실 학생
    const conv = new Map();
    for (const s of daySlots) {
      for (const g of grades) {
        const sl = s.byGrade.get(g.id);
        if (!sl) continue;
        const { idx } = TT.dPlacement(g.project);
        for (const x of sl.rooms.filter((y) => y.kind === 'conv')) {
          const k = x.room.name;
          if (!conv.has(k)) conv.set(k, new Map());
          x.students.forEach((st) => conv.get(k).set(st.id, idx.studentById.get(st.id)?.name || ''));
        }
      }
    }
    // 그날 별도 고사실 감독 교사
    const convWho = new Map();
    for (const d of ctx.duties.filter((x) => x.conv && daySlots.some((s) => s.key === x.slotKey))) {
      const k = d.label;
      if (!convWho.has(k)) convWho.set(k, new Set());
      const nm = ctx.nameOf(d);
      if (nm) convWho.get(k).add(nm);
    }
    const convText = [...conv].map(([room, m]) => `(${room} ${m.size}명${convWho.get(room)?.size ? ` · 감독 ${[...convWho.get(room)].join('·')}` : ''}) ${[...m].map(([id, nm]) => `${id} ${nm}`).join(', ')}`).join(' / ');
    box(ws, 2, 1, 2, 3, first.dayLabel, { bold: true, size: 12, border: false, align: 'left' });
    if (convText && last >= 4) box(ws, 2, 4, 2, last, `* 별도 고사실(총 ${[...conv.values()].reduce((t, m) => t + m.size, 0)}명): ${convText}`, { border: false, align: 'left', size: 9 });
    ws.getRow(2).height = 22;

    const dutyAt = (s, type, gid, rid) => ctx.duties.find((d) => d.slotKey === s.key && d.type === type && TT.dCovers(d, gid, rid));
    let r = 4;
    const nameCells = [];
    for (const s of daySlots) {
      // 학년 머리글
      put(ws, r, 3, '구분', { bold: true, fill: C.head });
      box(ws, r, 1, r, 2, '', { fill: C.head });
      for (const g of grades) box(ws, r, start.get(g.id), r, start.get(g.id) + width.get(g.id) - 1, `${g.grade}학년`, { bold: true, fill: C.grade, size: 11 });
      const rRoom = r + 1, rCls = r + 2, rSubj = r + 3, rMain = r + 4, rSub = r + 5, rHall = r + 6;
      box(ws, rRoom, 1, rCls, 1, s.period, { bold: true, size: 12 });
      box(ws, rRoom, 2, rRoom, 3, '고사실 및 자습실', { bold: true, fill: C.head, size: 9 });
      box(ws, rCls, 2, rCls, 3, '실제 응시 학반', { bold: true, fill: C.head, size: 9 });
      box(ws, rSubj, 1, rHall, 1, s.time ? `${s.time.replace('~', '-\n')}` : '', { size: 9 });
      put(ws, rSubj, 2, '입실 시간', { size: 9, fill: C.head });
      box(ws, rMain, 2, rHall, 2, minus(s.time, ds.settings.entryMin), { bold: true });
      put(ws, rSubj, 3, '과목', { bold: true, fill: C.head, size: 9 });
      put(ws, rMain, 3, '정', { bold: true, fill: C.head });
      put(ws, rSub, 3, '부', { bold: true, fill: C.head });
      put(ws, rHall, 3, '복도', { bold: true, fill: C.head });
      for (const g of grades) {
        const cols = colsOf(s, g);
        const base = start.get(g.id);
        const w = width.get(g.id);
        for (let k = 0; k < w; k++) for (const rr of [rRoom, rCls, rSubj, rMain, rSub, rHall]) put(ws, rr, base + k, null, { fill: k < cols.length ? undefined : 'FFF9FAFB' });
        const fillOf = (x) => (x.kind === 'wait' ? C.wait : x.kind === 'conv' ? C.conv : undefined);
        cols.forEach((x, k) => {
          const nm = x.room.type === 'class' && /^\d+-\d+$/.test(x.room.name) ? `${x.room.cls}반` : x.room.name;
          put(ws, rRoom, base + k, nm, { bold: true, fill: fillOf(x) || C.head });
          put(ws, rCls, base + k, TT.dRoomClasses(g, x), { size: 9, fill: fillOf(x) });
        });
        // 과목 (같은 글자 이어지면 합침)
        const subj = (x) => (x.kind === 'exam' ? `<${[...new Set(x.sections.map((q) => TT.shortName(q.subject)))].join(', ')}>` : x.kind === 'wait' ? '자습' : `<${TT.dConvSubj(x)}>`);
        for (let k = 0; k < cols.length;) {
          let n = 1;
          while (k + n < cols.length && subj(cols[k + n]) === subj(cols[k])) n++;
          box(ws, rSubj, base + k, rSubj, base + k + n - 1, subj(cols[k]), { bold: cols[k].kind !== 'wait', fill: fillOf(cols[k]), size: 9 });
          k += n;
        }
        // 정·부 / 자습(세 줄 합침)
        for (let k = 0; k < cols.length;) {
          const x = cols[k];
          if (x.kind === 'wait') {
            const d = dutyAt(s, 'wait', g.id, x.room.id);
            let n = 1;
            while (k + n < cols.length && cols[k + n].kind === 'wait' && dutyAt(s, 'wait', g.id, cols[k + n].room.id) === d) n++;
            box(ws, rMain, base + k, rHall, base + k + n - 1, ctx.nameOf(d), { bold: true, size: 11, fill: C.wait });
            nameCells.push([rMain, base + k]);
            k += n;
            continue;
          }
          put(ws, rMain, base + k, ctx.nameOf(dutyAt(s, 'main', g.id, x.room.id)), { bold: true, size: 10, fill: fillOf(x) });
          nameCells.push([rMain, base + k]);
          const sb = dutyAt(s, 'sub', g.id, x.room.id);
          if (sb) { put(ws, rSub, base + k, ctx.nameOf(sb), { size: 10, fill: fillOf(x) }); nameCells.push([rSub, base + k]); }
          k++;
        }
        // 복도 (같은 구역 이어지면 합침)
        for (let k = 0; k < cols.length;) {
          const x = cols[k];
          if (x.kind !== 'exam') { k++; continue; }
          const d = dutyAt(s, 'hall', g.id, x.room.id);
          let n = 1;
          while (d && k + n < cols.length && cols[k + n].kind === 'exam' && dutyAt(s, 'hall', g.id, cols[k + n].room.id) === d) n++;
          if (d) { box(ws, rHall, base + k, rHall, base + k + n - 1, ctx.nameOf(d), { size: 10 }); nameCells.push([rHall, base + k]); }
          k += n;
        }
      }
      [r, rRoom, rCls, rSubj].forEach((rr) => (ws.getRow(rr).height = 20));
      [rMain, rSub, rHall].forEach((rr) => (ws.getRow(rr).height = 24));
      ws.getRow(rRoom).height = 28;
      r = rHall + 2;
    }
    // 이름을 넣으면 그 선생님 칸 칠하기
    const inputRef = `$${ws.getColumn(inputCol).letter}$1`;
    const tl = ws.getCell(5, 4).address;
    ws.addConditionalFormatting({
      ref: `${tl}:${ws.getCell(r, last).address}`,
      rules: [{ type: 'expression', priority: 1, formulae: [`AND(TRIM(${inputRef})<>"",${tl}<>"",ISNUMBER(SEARCH(SUBSTITUTE(${inputRef}," ",""),${tl})))`], style: { fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: 'FFFFE066' } }, font: { bold: true, color: { argb: 'FFB91C1C' } } } }],
    });
    ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 }, horizontalCentered: true };
    void nameCells;
    return ws;
  }

  /* ---------- 감독 시수표 ---------- */
  function sheetHours(wb, ds, ctx) {
    const ws = wb.addWorksheet('감독 시수표');
    const ab = { main: '정', sub: '부', conv: '별도', wait: '자습', hall: '복도' };
    const KINDS = Object.keys(ab);
    const fillK = (t) => (t === 'wait' ? C.wait : t === 'conv' ? C.conv : undefined);
    // 교시마다 그 교시에 있는 감독 종류만 열로
    const cols = [];
    for (const s of ctx.slots) {
      const types = KINDS.filter((t) => ctx.duties.some((d) => d.slotKey === s.key && TT.dKind(d) === t));
      types.forEach((t) => cols.push({ s, t }));
    }
    const c0 = 3;
    const cEnd = c0 + cols.length - 1;
    const cSum = cEnd + 1;
    const N = KINDS.length; // 종류별 합계 열 수
    box(ws, 1, 1, 1, cSum + N + 3, `[${ctx.title ? ctx.title + ' ' : ''}감독 시수표]`, { bold: true, size: 14, border: false, align: 'left' });
    box(ws, 2, 1, 4, 1, '순번', { bold: true, fill: C.head });
    box(ws, 2, 2, 4, 2, '이름', { bold: true, fill: C.head });
    // 날짜 / 교시 / 종류 머리글
    let i = 0;
    while (i < cols.length) {
      let n = 1;
      while (i + n < cols.length && cols[i + n].s.dayKey === cols[i].s.dayKey) n++;
      box(ws, 2, c0 + i, 2, c0 + i + n - 1, cols[i].s.dayLabel, { bold: true, fill: C.grade });
      let j = i;
      while (j < i + n) {
        let m = 1;
        while (j + m < i + n && cols[j + m].s.key === cols[j].s.key) m++;
        box(ws, 3, c0 + j, 3, c0 + j + m - 1, cols[j].s.period, { bold: true, fill: C.head, size: 9 });
        j += m;
      }
      i += n;
    }
    cols.forEach((x, k) => put(ws, 4, c0 + k, ab[x.t], { size: 9, fill: fillK(x.t) || C.head }));
    box(ws, 2, cSum, 3, cSum + N, '감독 시수 합', { bold: true, fill: C.grade });
    [...KINDS.map((t) => ab[t]), '합'].forEach((t, k) => put(ws, 4, cSum + k, t, { bold: true, fill: C.head }));
    box(ws, 2, cSum + N + 1, 4, cSum + N + 1, '조정\n(이월·혜택)', { bold: true, fill: C.head, size: 9 });
    box(ws, 2, cSum + N + 2, 4, cSum + N + 2, '최종', { bold: true, fill: C.head });
    box(ws, 2, cSum + N + 3, 4, cSum + N + 3, '비고', { bold: true, fill: C.head });
    let r = 5;
    ds.teachers.forEach((t, n) => {
      const st = ctx.stats.get(t.id);
      put(ws, r, 1, n + 1);
      put(ws, r, 2, t.name, { bold: true });
      cols.forEach((x, k) => {
        const has = (st.bySlot[x.s.key] || []).filter((d) => TT.dKind(d) === x.t).length;
        put(ws, r, c0 + k, has || null, { fill: has ? fillK(x.t) || 'FFEEF2FF' : undefined });
      });
      const L = (c) => ws.getColumn(c).letter;
      // 종류별 합계는 수식으로 (엑셀에서 손으로 고쳐도 다시 계산되도록)
      KINDS.forEach((type, k) => {
        const refs = cols.map((x, kk) => (x.t === type ? `${L(c0 + kk)}${r}` : null)).filter(Boolean);
        put(ws, r, cSum + k, refs.length ? { formula: `SUM(${refs.join(',')})`, result: st[type] } : 0);
      });
      put(ws, r, cSum + N, { formula: `SUM(${L(cSum)}${r}:${L(cSum + N - 1)}${r})`, result: st.total }, { bold: true });
      put(ws, r, cSum + N + 1, +t.adjust || null);
      put(ws, r, cSum + N + 2, { formula: `${L(cSum + N)}${r}+N(${L(cSum + N + 1)}${r})`, result: st.total + (+t.adjust || 0) }, { bold: true });
      put(ws, r, cSum + N + 3, [t.exclude ? '감독 제외' : '', t.homeroom ? '담임' : '', t.fixed ? `${t.fixed} 전담` : '', t.max != null && t.max !== '' ? `최대 ${t.max}회` : '', t.note || ''].filter(Boolean).join(', '), { align: 'left', size: 9 });
      if (t.exclude) for (let c = 1; c <= cSum + N + 3; c++) ws.getCell(r, c).font = { name: '맑은 고딕', size: 9, color: { argb: 'FF9CA3AF' } };
      r++;
    });
    // 합계 줄
    put(ws, r, 1, '', { fill: C.head });
    put(ws, r, 2, '합계', { bold: true, fill: C.head });
    for (let c = c0; c <= cSum + N + 2; c++) {
      const L = ws.getColumn(c).letter;
      put(ws, r, c, { formula: `SUM(${L}5:${L}${r - 1})` }, { bold: true, fill: C.head });
    }
    put(ws, r, cSum + N + 3, '', { fill: C.head });
    ws.getColumn(1).width = 5; ws.getColumn(2).width = 9;
    for (let c = c0; c <= cEnd; c++) ws.getColumn(c).width = 4.2;
    for (let c = cSum; c <= cSum + N + 2; c++) ws.getColumn(c).width = 6;
    ws.getColumn(cSum + N + 3).width = 30;
    ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 4 }];
    ws.pageSetup = { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '2:4', margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } };
    return ws;
  }

  /* ---------- 교사별 감독 일정 ---------- */
  function sheetTeacher(wb, ds, ctx) {
    const ws = wb.addWorksheet('교사별 감독 일정');
    const days = [...new Set(ctx.slots.map((s) => s.dayKey))];
    const slotOf = new Map(ctx.slots.map((s) => [s.key, s]));
    box(ws, 1, 1, 1, days.length + 3, `${ctx.title ? ctx.title + ' ' : ''}교사별 감독 일정`, { bold: true, size: 14, border: false, align: 'left' });
    put(ws, 2, 1, '순번', { bold: true, fill: C.head });
    put(ws, 2, 2, '이름', { bold: true, fill: C.head });
    put(ws, 2, 3, '횟수', { bold: true, fill: C.head });
    days.forEach((d, k) => put(ws, 2, 4 + k, ctx.slots.find((s) => s.dayKey === d).dayLabel, { bold: true, fill: C.grade }));
    let r = 3;
    ds.teachers.filter((t) => !t.exclude || ctx.stats.get(t.id).total).forEach((t, n) => {
      const st = ctx.stats.get(t.id);
      put(ws, r, 1, n + 1);
      put(ws, r, 2, t.name, { bold: true });
      put(ws, r, 3, st.total);
      let lines = 1;
      days.forEach((d, k) => {
        const list = Object.entries(st.bySlot).filter(([sk]) => slotOf.get(sk).dayKey === d).flatMap(([sk, arr]) => arr.map((x) => ({ s: slotOf.get(sk), x })));
        list.sort((a, b) => ctx.slots.indexOf(a.s) - ctx.slots.indexOf(b.s));
        const text = list.map(({ s, x }) => {
          const gs = [...new Set([x.gradeId, ...(x.also || []).map((a) => a.gradeId)])].map((id) => ds.grades.find((y) => y.id === id).grade);
          return `${s.period} ${TT.dDutyName(x)} ${gs.join('·')}학년 ${x.label}`;
        }).join('\n');
        lines = Math.max(lines, list.length);
        put(ws, r, 4 + k, text, { align: 'left', size: 9 });
      });
      ws.getRow(r).height = Math.max(18, lines * 14 + 4);
      r++;
    });
    ws.getColumn(1).width = 5; ws.getColumn(2).width = 9; ws.getColumn(3).width = 5;
    days.forEach((d, k) => (ws.getColumn(4 + k).width = 24));
    ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 2 }];
    ws.pageSetup = { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '2:2', margins: { left: 0.4, right: 0.4, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } };
    return ws;
  }

  TT.dBuildWorkbook = (ds, ExcelJS, sel = { sheets: true, hours: true, teacher: true }) => {
    ExcelJS = ExcelJS || root.ExcelJS;
    const wb = new ExcelJS.Workbook();
    const ctx = context(ds);
    if (sel.sheets) for (const day of [...new Set(ctx.slots.map((s) => s.dayKey))]) sheetDay(wb, ds, ctx, day);
    if (sel.hours) sheetHours(wb, ds, ctx);
    if (sel.teacher) sheetTeacher(wb, ds, ctx);
    return wb;
  };

  /** 교사 명단 양식 (내려받아 채운 뒤 1단계에 올림). 명단이 이미 있으면 채워서 */
  TT.TEACHER_COLS = ['순번', '이름', '성별', '담임', '감독 제외', '최대 횟수', '조정', '별도 고사실 전담', '기타 사항'];
  TT.dTeacherTemplate = (ds, ExcelJS, convNames = []) => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('교사명단', { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' } });
    const widths = [6, 12, 7, 9, 9, 9, 7, 16, 30];
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    TT.TEACHER_COLS.forEach((v, i) => put(ws, 1, i + 1, v, { bold: true, fill: C.head }));
    ws.getRow(1).height = 24;
    const list = ds.teachers.length ? ds.teachers : [];
    const N = Math.max(150, list.length + 30);
    for (let i = 0; i < N; i++) {
      const t = list[i];
      const r = i + 2;
      const vals = t
        ? [i + 1, t.name, t.gender || '', t.homeroom ? 'O' : '', t.exclude ? 'O' : '', t.max ?? '', t.adjust || '', t.fixed || '', t.note || '']
        : [i + 1, '', '', '', '', '', '', '', ''];
      vals.forEach((v, c) => put(ws, r, c + 1, v === '' ? null : v, { align: c === 8 ? 'left' : 'center', color: c === 0 ? 'FF9CA3AF' : undefined }));
    }
    // 목록 고르기·숫자 확인: 열마다 한 범위로
    const col = (c) => `${String.fromCharCode(64 + c)}2:${String.fromCharCode(64 + c)}${N + 1}`;
    const pick = (list) => ({ type: 'list', allowBlank: true, formulae: [`"${list.join(',')}"`] });
    const num = (lo, hi, msg) => ({ type: 'whole', allowBlank: true, operator: 'between', formulae: [lo, hi], showErrorMessage: true, error: msg });
    ws.dataValidations.add(col(3), pick(['남', '여']));
    ws.dataValidations.add(col(4), pick(['O']));
    ws.dataValidations.add(col(5), pick(['O']));
    ws.dataValidations.add(col(6), num(0, 99, '숫자만 적으세요 (비우면 제한 없음)'));
    ws.dataValidations.add(col(7), num(-20, 20, '숫자만 적으세요 (예: 1, -1)'));
    if (convNames.length) ws.dataValidations.add(col(8), pick(convNames));
    const g = wb.addWorksheet('작성 방법');
    g.getColumn(1).width = 18;
    g.getColumn(2).width = 80;
    put(g, 1, 1, '교사 명단 작성 방법', { bold: true, size: 14, border: false, align: 'left' });
    const rows = [
      ['이름 (필수)', '꼭 적습니다. 한 줄에 한 명. (순번은 비워 두어도 됩니다)'],
      ['성별', '남 / 여 — [감독 배치 → 배치 조건]에서 "남녀 정·부 감독"을 쓸 때 필요합니다.'],
      ['담임', '담임이면 O (또는 1-3처럼 반을 적어도 됨). 비우면 담임 아님. "담임은 1교시 되도록 빼기" 조건에 씁니다.'],
      ['감독 제외', '이번 시험에 감독하지 않으면 O (예: 평가본부, 영양교사).'],
      ['최대 횟수', '이번 시험에 감독을 최대 몇 번까지 할지 숫자 (예: 4). 비우면 제한 없음.'],
      ['조정', '이월·혜택. +1이면 이미 1회 한 것으로 쳐서 1회 덜, -1이면 1회 더. 비우면 0.'],
      ['별도 고사실 전담', '별도 고사실(통합교육반·보건실 등) 이름. 적으면 그 방의 시험 감독과 자습 감독을 모두 이 선생님이 맡습니다. 학년 배치의 고사실 이름과 같게 적으세요.' + (convNames.length ? ` (지금 별도 고사실: ${convNames.join(', ')})` : '')],
      ['기타 사항', '메모 (교과, 부서 등). 배치에는 쓰지 않습니다.'],
      ['', ''],
      ['올리기', "다 적은 뒤 저장하고 [감독 배치 → 2 교사 명단]에 끌어다 놓습니다. 같은 이름의 교사는 엑셀에 적힌 값으로 바뀝니다."],
    ];
    rows.forEach(([a, b], i) => {
      put(g, i + 3, 1, a, { bold: true, align: 'left', border: !!a, fill: a && i < 8 ? C.head : undefined });
      put(g, i + 3, 2, b, { align: 'left', border: !!a });
      g.getRow(i + 3).height = 32;
    });
    return wb;
  };
})(typeof window !== 'undefined' ? window : globalThis);
