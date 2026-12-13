/* 감독 배치 (평가 총괄) — 화면
 * 1 학년 배치 불러오기 · 2 교사 명단 · 3 감독 구역 · 4 감독 배치 · 5 엑셀 출력
 * 작업 내용은 학년 배치와 따로 브라우저에 저장(tt.director.v1)되고, 상단 [감독 프로젝트 저장]으로 .json 파일로 옮길 수 있다.
 */
(function (root) {
  const TT = root.TT;
  const { h } = TT;
  const KEY = 'tt.director.v1';

  /* ---------- 저장소 ---------- */
  const listeners = new Set();
  const dstore = {
    state: TT.dDefault(),
    subscribe(fn) { listeners.add(fn); },
    update(mut) { mut(dstore.state); dstore.persist(); listeners.forEach((fn) => fn(dstore.state)); },
    persist() {
      try { localStorage.setItem(KEY, JSON.stringify(dstore.state)); dstore.savedAt = new Date(); } catch (e) { console.warn('감독 배치 자동 저장 실패', e); }
    },
    load() {
      try { const raw = localStorage.getItem(KEY); if (raw) dstore.state = TT.dMigrate(JSON.parse(raw)); } catch (e) { console.warn(e); }
    },
    replace(next) { dstore.state = TT.dMigrate(next); dstore.persist(); listeners.forEach((fn) => fn(dstore.state)); },
  };
  TT.dstore = dstore;
  const up = dstore.update;

  /* 한 번 그릴 때 쓰는 계산 결과 (교시·감독 자리·배정) */
  function calc(ds) {
    const slots = TT.dSlots(ds);
    const duties = TT.dDuties(ds, slots);
    const { assign, issues } = TT.dResolve(ds, duties);
    const stats = TT.dStats(ds, duties, assign);
    return { slots, duties, assign, issues, stats, byKey: new Map(duties.map((d) => [d.key, d])) };
  }
  const tName = (ds) => { const m = new Map(ds.teachers.map((t) => [t.id, t.name])); return (id) => m.get(id) || ''; };
  const gradeOf = (ds, id) => ds.grades.find((g) => g.id === id);
  const examTitle = (ds) => {
    if (ds.title) return ds.title;
    const m = ds.grades[0]?.project.meta;
    return m ? `${m.year ? m.year + '학년도 ' : ''}${m.semester ? m.semester + '학기 ' : ''}${m.examName || ''}`.trim() : '';
  };
  TT.dExamTitle = examTitle;

  /* ---------- 상단 ---------- */
  TT.directorTopbar = (ds) => {
    const input = h('input', {
      type: 'file', accept: '.json', style: { display: 'none' },
      onchange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const obj = JSON.parse(await f.text());
          if (obj.kind !== 'director') throw new Error('감독 배치 프로젝트가 아닙니다. 학년 담당의 파일은 [1 학년 배치 불러오기]에서 불러오세요.');
          dstore.replace(obj);
          TT.toast('감독 배치 프로젝트를 불러왔습니다.', 'ok');
        } catch (err) { TT.toast(err.message, 'err'); }
      },
    });
    return h('header.topbar',
      h('div.title', `${examTitle(ds) || '시험'} 감독 배치`),
      h('div.actions', input,
        h('button.btn.ghost', { onclick: () => input.click() }, '감독 프로젝트 열기'),
        h('button.btn.ghost', {
          onclick: () => TT.download(`감독배치_${examTitle(ds) || '시험'}.json`.replace(/\s+/g, '_'), new Blob([JSON.stringify(ds)], { type: 'application/json' })),
        }, '감독 프로젝트 저장'),
        h('button.btn.ghost.danger', { onclick: () => confirm('감독 배치 작업을 모두 지우고 새로 시작할까요? (학년 배치 작업은 그대로입니다)') && dstore.replace(TT.dDefault()) }, '새로 시작')));
  };

  function dropzone(text, sub, accept, multiple, onFiles) {
    const input = h('input', { type: 'file', accept, multiple: multiple || null, style: { display: 'none' }, onchange: (e) => e.target.files.length && onFiles([...e.target.files]) });
    const zone = h('div.dropzone.slim', {
      onclick: () => input.click(),
      ondragover: (e) => { e.preventDefault(); zone.classList.add('over'); },
      ondragleave: () => zone.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); zone.classList.remove('over'); e.dataTransfer.files.length && onFiles([...e.dataTransfer.files]); },
    }, input, h('div.dz-icon', '⇪'), h('div', h('strong', text), sub ? h('p.muted', sub) : null));
    return zone;
  }

  /* ---------- 1. 교사 명단 ---------- */
  async function importTeachers(file) {
    try {
      const { sheet, list } = TT.dParseTeachers(new Uint8Array(await file.arrayBuffer()));
      const ds = dstore.state;
      if (ds.teachers.length && !confirm(`'${sheet}' 시트에서 ${list.length}명을 읽었습니다. 지금 명단을 바꿀까요? (같은 이름은 설정을 그대로 둡니다)`)) return;
      up((s) => {
        const old = new Map(s.teachers.map((t) => [t.name, t]));
        s.teachers = list.map((x) => {
          const t = old.get(x.name);
          return t ? TT.dMergeTeacher(t, x) : TT.dNewTeacher(x.name, x.note, x);
        });
      });
      TT.toast(`교사 ${list.length}명을 불러왔습니다 ('${sheet}' 시트).`, 'ok');
    } catch (e) { TT.toast(e.message, 'err'); }
  }

  function convRoomNames(ds) {
    return [...new Set(ds.grades.flatMap((g) => g.project.rooms.filter((r) => r.type === 'convenience').map((r) => r.name)))];
  }

  function renderTeachers(ds) {
    const paste = h('textarea.notice-input', { rows: 3, placeholder: '이름을 한 줄에 한 명씩 붙여 넣고 [추가]를 누르세요' });
    const setT = (i, k, v) => up((s) => (s.teachers[i][k] = v));
    const convs = convRoomNames(ds);
    const active = ds.teachers.filter((t) => !t.exclude).length;
    const rows = ds.teachers.map((t, i) => h('tr' + (t.exclude ? '.row-off' : ''),
      h('td.muted', i + 1),
      h('td', h('input', { value: t.name, style: { width: '90px' }, onchange: (e) => setT(i, 'name', e.target.value.trim()) })),
      h('td.center', h('input', { type: 'checkbox', checked: t.exclude, onchange: (e) => setT(i, 'exclude', e.target.checked) })),
      h('td', h('select', { class: t.gender ? '' : 'unset', onchange: (e) => setT(i, 'gender', e.target.value) },
        ['', '남', '여'].map((v) => h('option', { value: v, selected: (t.gender || '') === v }, v || '-')))),
      h('td.center', h('input', { type: 'checkbox', checked: !!t.homeroom, title: '담임 교사', onchange: (e) => setT(i, 'homeroom', e.target.checked) })),
      h('td', h('input.cap-input', { type: 'number', value: t.adjust || 0, title: '이월·혜택: +1이면 이미 1회 한 것으로 쳐서 이번에 1회 덜 배정, −1이면 1회 더', onchange: (e) => setT(i, 'adjust', +e.target.value || 0) })),
      h('td', h('input.cap-input', { type: 'number', min: 0, value: t.max ?? '', placeholder: '-', title: '이번 시험 최대 감독 횟수 (비우면 제한 없음)', onchange: (e) => setT(i, 'max', e.target.value === '' ? null : +e.target.value) })),
      h('td', h('select', { onchange: (e) => setT(i, 'fixed', e.target.value) },
        h('option', { value: '' }, '-'),
        [...new Set([...convs, t.fixed].filter(Boolean))].map((n) => h('option', { value: n, selected: t.fixed === n }, n)))),
      h('td', h('input', { value: t.note || '', style: { width: '100%', minWidth: '160px' }, onchange: (e) => setT(i, 'note', e.target.value) })),
      h('td', h('button.btn.icon-btn.danger', { title: '삭제', onclick: () => confirm(`${t.name} 선생님을 명단에서 지울까요?`) && up((s) => s.teachers.splice(i, 1)) }, '×'))));
    return h('div.stack',
      h('div.card',
        h('h3', '교사 명단 불러오기'),
        ds.grades.length ? null : h('div.alert.info', '먼저 [1 학년 배치 불러오기]를 하면 별도 고사실(편의반) 전담 교사를 고를 수 있고, 양식에도 편의반 이름이 목록으로 들어갑니다.', h('button.btn', { style: { marginLeft: '8px' }, onclick: () => TT.go(1) }, '1 학년 배치 불러오기')),
        dropzone('감독 시수표나 교사 명단 엑셀을 끌어다 놓거나 클릭하세요', "'이름' 열과 (있으면) 성별·담임·감독 제외·최대 횟수·조정·별도 고사실 전담·기타 열을 읽습니다. 시트가 여럿이면 명단이 가장 긴 시트를 씁니다.", '.xlsx,.xls,.xlsm', false, (f) => importTeachers(f[0])),
        h('div.btn-row', h('button.btn', {
          onclick: async () => {
            const wb = TT.dTeacherTemplate(dstore.state, root.ExcelJS, convRoomNames(dstore.state));
            const buf = await wb.xlsx.writeBuffer();
            TT.download(dstore.state.teachers.length ? '교사명단_지금명단.xlsx' : '교사명단_양식.xlsx', new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
          },
        }, ds.teachers.length ? '⬇ 교사 명단 양식 받기 (지금 명단 채워서)' : '⬇ 교사 명단 양식 받기'),
        h('span.muted', ' 이름·성별·담임·감독 제외·최대 횟수·조정·별도 고사실 전담을 적어 위에 올리면 됩니다.')),
        h('div.rule-row', paste, h('button.btn', {
          onclick: () => {
            const names = paste.value.split(/\n|,|\t/).map((x) => x.trim()).filter(Boolean);
            if (!names.length) return;
            up((s) => { const have = new Set(s.teachers.map((t) => t.name)); names.filter((n) => !have.has(n)).forEach((n) => s.teachers.push(TT.dNewTeacher(n))); });
          },
        }, '추가'))),
      h('div.card',
        h('div.card-head', h('div', h('h3', `교사 ${ds.teachers.length}명`), h('p.muted', `감독 가능 ${active}명 · 감독 제외 ${ds.teachers.length - active}명 · 남 ${ds.teachers.filter((t) => t.gender === '남').length} · 여 ${ds.teachers.filter((t) => t.gender === '여').length} · 성별 모름 ${ds.teachers.filter((t) => !t.gender).length} · 담임 ${ds.teachers.filter((t) => t.homeroom).length}`))),
        h('div.help',
          h('p', h('strong', '감독 제외'), ' — 이번 시험에 감독하지 않는 교사 (예: 시험 없는 학년 담임, 평가본부, 영양교사).'),
          h('p', h('strong', '조정'), ' — 이월·혜택. +1이면 이미 1회 한 것으로 쳐서 이번에 1회 덜, −1이면 1회 더 배정합니다.'),
          h('p', h('strong', '성별'), " — [4 감독 배치]에서 '남녀 정·부 감독' 조건을 쓸 때 필요합니다. 명단 엑셀에 '성별' 열(남/여)이 있으면 자동으로 읽습니다."),
          h('p', h('strong', '담임'), " — '담임은 1교시 감독 되도록 빼기' 같은 조건에 씁니다. 명단 엑셀의 '담임' 열이나 비고의 '담임' 글자로 자동 표시합니다."),
          h('p', h('strong', '최대'), ' — 이번 시험 최대 감독 횟수 (예: 강사·순회교사 3회, 부장 4회). 비우면 제한 없음.'),
          h('p', h('strong', '별도 고사실 전담'), ' — 특수·보건교사처럼 편의반 고사실(통합교육반, 진로활동실 등)의 감독을 맡는 교사. 그 방은 시험 교시와 자습 교시 모두 이 교사가 들어갑니다 (편의반 학생은 시험이 없는 교시에 그 방에서 자습). 학년 배치를 불러오면 고를 수 있습니다.'),
          h('p', h('strong', '감독할 수 없는 교시'), '는 [4 감독 배치 → 교사별 시수표]에서 빈칸을 눌러 표시합니다.')),
        ds.teachers.length ? h('div.table-scroll', h('table.tbl.teacher-tbl',
          h('thead', h('tr', h('th', '#'), h('th', '이름'), h('th.center', '감독 제외'), h('th', '성별'), h('th.center', '담임'), h('th', '조정'), h('th', '최대'), h('th', '별도 고사실 전담'), h('th', '비고'), h('th', ''))),
          h('tbody', rows))) : h('p.muted', '아직 교사가 없습니다.')));
  }

  /* ---------- 2. 학년 배치 불러오기 ---------- */
  /** 학년 배치 하나 넣기 (같은 학년이 있으면 확인 후 바꿈). 넣었으면 true */
  function addGrade(obj, fileName, ask = true) {
    if (obj.kind === 'director') throw new Error('감독 배치 프로젝트입니다. 상단 [감독 프로젝트 열기]로 여세요.');
    if (!obj.data || !obj.rooms) throw new Error('학년 배치 프로젝트(.json)가 아닙니다.');
    const project = TT.migrate(JSON.parse(JSON.stringify(obj)));
    let grade = String(project.meta?.grade || '').trim();
    if (!grade) grade = (prompt(`${fileName}: 몇 학년 파일인가요?`) || '').trim();
    if (!grade) return false;
    const ds = dstore.state;
    const old = ds.grades.find((g) => g.grade === grade);
    if (old && ask && !confirm(`${grade}학년 배치가 이미 있습니다. ${fileName}(으)로 바꿀까요? (직접 정한 감독은 같은 자리에 그대로 둡니다)`)) return false;
    up((s) => {
      const g = { id: old ? old.id : 'g' + grade, grade, fileName, project };
      if (old) s.grades[s.grades.indexOf(s.grades.find((x) => x.id === old.id))] = g;
      else s.grades.push(g);
      s.grades.sort((a, b) => String(a.grade).localeCompare(String(b.grade), 'ko', { numeric: true }));
    });
    return true;
  }

  async function importGrades(files) {
    for (const f of files) {
      try {
        if (addGrade(JSON.parse(await f.text()), f.name)) TT.toast(`${f.name}: 불러왔습니다.`, 'ok');
      } catch (e) { TT.toast(`${f.name}: ${e.message}`, 'err'); }
    }
  }

  /** 이 컴퓨터(브라우저)의 [학년 배치] 작업을 그대로 가져오기 — 한 사람이 여러 학년을 할 때 */
  function localGrades() {
    return TT.GRADES.map((g) => ({ g, st: TT.store.peek(g) })).filter((x) => x.st?.data);
  }
  /** 불러온 학년 파일과 이 컴퓨터의 [학년 배치]가 다른지 (다르면 바뀐 점 몇 가지) */
  const sigCache = new WeakMap();
  const sigOf = (p) => JSON.stringify([p.rooms, p.special, p.convRoom, p.excluded, p.schedule, p.days, p.periods, p.placement, p.splits, p.waitCounts, p.crossMap, p.cross]);
  /** 불러온 파일(바뀌지 않음)만 기억, 이 컴퓨터의 학년 배치는 매번 새로 */
  const projSig = (p, cache) => {
    if (!p) return '';
    if (!cache) return sigOf(p);
    if (!sigCache.has(p)) sigCache.set(p, sigOf(p));
    return sigCache.get(p);
  };
  function localDiff(g) {
    const local = TT.store.peek(g.grade);
    if (!local?.data || projSig(local) === projSig(g.project, true)) return null;
    const out = [];
    const conv = (p) => p.rooms.filter((r) => r.type === 'convenience').map((r) => r.name);
    const a = conv(g.project), b = conv(local);
    const add = b.filter((x) => !a.includes(x)), del = a.filter((x) => !b.includes(x));
    if (add.length) out.push(`편의반 추가: ${add.join(', ')}`);
    if (del.length) out.push(`편의반 없어짐: ${del.join(', ')}`);
    const n = (p) => Object.values(p.special || {}).filter(Boolean).length;
    if (n(g.project) !== n(local)) out.push(`편의반 학생 ${n(g.project)}명 → ${n(local)}명`);
    if (g.project.rooms.length !== local.rooms.length) out.push(`고사실 ${g.project.rooms.length}개 → ${local.rooms.length}개`);
    if (JSON.stringify(g.project.schedule) !== JSON.stringify(local.schedule)) out.push('시간표');
    return out.length ? out : ['고사실·학생 배치'];
  }
  function reimportLocal(g) {
    const st = TT.store.peek(g.grade);
    if (st && addGrade(st, `이 컴퓨터의 ${g.grade}학년 배치`, false)) TT.toast(`${g.grade}학년 배치를 다시 가져왔습니다.`, 'ok');
  }

  function importLocal() {
    const list = localGrades();
    const done = [];
    for (const { g, st } of list) {
      if (!Object.values(st.schedule || {}).some((v) => v.length)) continue;
      try { if (addGrade(st, `이 컴퓨터의 ${g}학년 배치`)) done.push(g); } catch (e) { TT.toast(`${g}학년: ${e.message}`, 'err'); }
    }
    TT.toast(done.length ? `${done.join('·')}학년 배치를 가져왔습니다.` : '가져올 학년 배치가 없습니다 (시간표를 짠 학년만 가져옵니다).', done.length ? 'ok' : 'info');
  }

  function needOf(duties, slotKey) {
    const c = { main: 0, sub: 0, conv: 0, wait: 0, hall: 0 };
    duties.filter((d) => d.slotKey === slotKey).forEach((d) => c[TT.dKind(d)]++);
    return c;
  }
  const availCount = (ds, slotKey) => ds.teachers.filter((t) => !t.exclude && !(ds.off[t.id] || {})[slotKey]).length;

  function renderGrades(ds) {
    const { slots, duties } = calc(ds);
    const cards = ds.grades.map((g) => {
      const p = g.project;
      const { pl, idx } = TT.dPlacement(p);
      const noDate = p.days.some((d) => !d.date);
      const convRooms = p.rooms.filter((r) => r.type === 'convenience');
      const specialN = idx.active.filter((st) => (p.special || {})[st.id]).length;
      return h('div.grade-card',
        h('div.card-head',
          h('div', h('h3', `${g.grade}학년`), h('p.muted', `${g.fileName} · 학생 ${idx.active.length}명 · 시험 ${pl.slots.length}교시 · 고사실 ${p.rooms.length}개`)),
          h('button.btn.ghost.danger', { onclick: () => confirm(`${g.grade}학년 배치를 지울까요?`) && up((s) => (s.grades = s.grades.filter((x) => x.id !== g.id))) }, '지우기')),
        p.fixed ? (p.fixed.sig === TT.fixSig(p) ? h('div.alert.info', `🔒 1~6단계 확정 그대로 (${new Date(p.fixed.at).toLocaleDateString('ko-KR')} 확정)`) : h('div.alert.warn', '확정한 뒤 시간표 등이 바뀌었습니다. 날짜·시간표를 확인하세요.'))
          : p.unfixedAt ? h('div.alert.warn', `학년 담당이 확정을 풀었습니다 (${new Date(p.unfixedAt).toLocaleString('ko-KR')}). 날짜·시간표가 다른 학년과 맞는지 확인하세요.`)
            : h('div.alert', { style: { background: 'var(--surface-2)' } }, '1~6단계 확정 전 파일입니다.'),
        (() => {
          const diff = localDiff(g);
          return diff ? h('div.alert.warn',
            h('div', h('strong', `이 컴퓨터의 [학년 배치] ${g.grade}학년이 불러온 파일과 다릅니다`), ` (${diff.join(' · ')})`),
            h('div', '감독 배치는 불러올 때의 파일 내용을 씁니다. 학년 배치를 고친 뒤라면 다시 가져오세요. 학년 담당에게 받은 파일이 최신이면 그대로 두면 됩니다.'),
            h('button.btn', { style: { marginTop: '6px' }, onclick: () => reimportLocal(g) }, `이 컴퓨터의 ${g.grade}학년 배치로 다시 가져오기`)) : null;
        })(),
        specialN || convRooms.length ? h('div.muted', `별도 고사실(편의반): ${convRooms.map((r) => r.name).join(', ') || '없음'} · 편의반 학생 ${specialN}명`) : null,
        specialN && !convRooms.length ? h('div.alert.warn', '편의반 학생이 있지만 편의반 고사실이 없습니다. 학년 배치 3단계에서 편의반을 추가해야 별도 고사실 감독이 생깁니다.') : null,
        noDate ? h('div.alert.warn', '시험 날짜가 비어 있는 날이 있습니다. 학년 담당이 2단계에서 날짜를 넣어야 다른 학년과 같은 날로 맞춰집니다 (지금은 "n일차"로 맞춥니다).') : null,
        pl.errors.length ? h('div.alert.warn', `학년 배치에 확인할 것 ${pl.errors.length}건 (정원 초과 등) — 학년 담당 7단계에서 확인하세요.`) : null);
    });
    const head = h('tr', h('th', '날짜'), h('th', '교시'), ds.grades.map((g) => h('th', `${g.grade}학년`)), h('th.num', '정'), h('th.num', '부'), h('th.num', '별도'), h('th.num', '자습'), h('th.num', '복도'), h('th.num', '필요'), h('th.num', '가능 교사'));
    const rows = slots.map((s) => {
      const c = needOf(duties, s.key);
      const need = c.main + c.sub + c.conv + c.wait + c.hall;
      const av = availCount(ds, s.key);
      return h('tr',
        h('td', s.dayLabel), h('td', `${s.period}${s.time ? ' ' + s.time : ''}`),
        ds.grades.map((g) => {
          const sl = s.byGrade.get(g.id);
          if (!sl) return h('td.muted', '-');
          const k = (kind) => sl.rooms.filter((x) => x.kind === kind).length;
          return h('td', h('div', sl.subjects.map(TT.shortName).join(', ')), h('small.muted', `시험 ${k('exam')} · 자습 ${k('wait')}` + (k('conv') ? ` · 별도 ${k('conv')}` : '')));
        }),
        h('td.num', c.main), h('td.num', c.sub), h('td.num', c.conv || ''), h('td.num', c.wait), h('td.num', c.hall),
        h('td.num', h('strong', need)),
        ds.teachers.length ? h('td.num', { class: av < need ? 'text-err' : '' }, av) : h('td.num.muted', '-'));
    });
    return h('div.stack',
      h('div.card',
        h('h3', '학년 배치 불러오기'),
        dropzone('학년 담당이 저장한 프로젝트(.json)를 끌어다 놓거나 클릭하세요 (여러 개 가능, 순서 상관없음)', '학년 담당: 상단 [프로젝트 저장]으로 만든 파일. 파일 안의 학년을 읽어 자리를 찾고, 같은 학년을 다시 올리면 새 파일로 바뀝니다.', '.json', true, importGrades),
        localGrades().length ? h('div.local-grades',
          h('span', `이 컴퓨터의 [학년 배치]에 ${localGrades().map(({ g, st }) => `${g}학년${Object.values(st.schedule || {}).some((v) => v.length) ? '' : '(시간표 없음)'}`).join(', ')} 작업이 있습니다.`),
          h('button.btn', { onclick: importLocal, title: '파일로 저장하지 않고 이 컴퓨터의 학년 배치를 바로 가져옵니다. 학년 배치를 고친 뒤에는 다시 누르세요.' }, '이 컴퓨터에서 가져오기')) : null,
        ds.grades.length ? h('div.stack', cards) : h('p.muted', '아직 불러온 학년이 없습니다.')),
      slots.length ? h('div.card',
        h('h3', '교시별 감독 인원'),
        h('p.muted', '시험실은 정·부 2명, 별도 고사실(학년 배치의 편의반)은 1~2명 ([4 감독 배치 → 배치 조건]에서 정함), 자습·복도는 [3 감독 구역]에서 정한 구역마다 1명입니다. 가능 교사는 감독 제외·불가 교시를 뺀 인원입니다.'),
        h('div.table-scroll', h('table.tbl', h('thead', head), h('tbody', rows)))) : null);
  }

  /* ---------- 3. 감독 구역 ---------- */
  let zoneSlot = null;
  let zoneKind = 'wait'; // 배치도에서 고치는 구역: 'wait' 자습 | 'hall' 복도
  let zoneSel = null; // { gradeId, roomId } 배치도에서 고른 방

  const groupKeyOf = (s, g, kind) => TT.dGroupKey(s.key, g.id, kind);
  const saveGroups = (s, g, kind, next) => up((st) => {
    st.groups = { ...st.groups };
    if (next) st.groups[groupKeyOf(s, g, kind)] = next.filter((x) => x.length);
    else delete st.groups[groupKeyOf(s, g, kind)];
  });
  /** 방 하나를 다른 구역으로 옮기기 (toId 없으면 혼자 새 구역, toId === null 이면 구역에서 빼기) */
  function moveRoom(groups, id, toId) {
    const next = groups.map((grp) => grp.filter((x) => x !== id));
    if (toId === null) return next.filter((x) => x.length);
    if (toId === undefined) { next.push([id]); return next.filter((x) => x.length); }
    const k = next.findIndex((grp) => grp.includes(toId));
    if (k < 0) next.push([toId, id]); else next[k].push(id);
    return next.filter((x) => x.length);
  }

  function groupEditor(ds, s, g, kind) {
    const sl = s.byGrade.get(g.id);
    const { groups, manual, rooms } = TT.dGroups(ds, s.key, g, sl, kind);
    const links = TT.dLinks(ds, g);
    const save = (next) => saveGroups(s, g, kind, next);
    if (!rooms.length) return null;
    const count = new Map(sl.rooms.map((x) => [x.room.id, x.students.length]));
    const inGroup = new Map();
    groups.forEach((grp, gi) => grp.forEach((id) => inGroup.set(id, gi)));
    const pos = new Map(rooms.map((r, i) => [r.id, i]));
    // i번째 방과 i+1번째 방 사이: 같은 구역이면 나누기(앞쪽 방들 / 뒤쪽 방들), 다르면 두 구역 합치기
    const toggleBoundary = (i) => {
      const a = rooms[i].id, b = rooms[i + 1].id;
      const ga = inGroup.get(a), gb = inGroup.get(b);
      let next;
      if (ga === gb) {
        next = groups.flatMap((grp, gi) => (gi === ga ? [grp.filter((id) => pos.get(id) <= i), grp.filter((id) => pos.get(id) > i)] : [grp]));
      } else {
        next = groups.map((grp, gi) => (gi === ga ? [...grp, ...groups[gb]] : gi === gb ? [] : grp));
      }
      save(next);
    };
    const parts = [];
    rooms.forEach((r, i) => {
      const gi = inGroup.get(r.id);
      const where = links.get(r.id) ? ' · ' + links.get(r.id).floor.name : '';
      parts.push(gi == null
        ? h('button.zone-room.none', { title: `${r.name} — 눌러서 복도 감독 구역에 넣기`, onclick: () => save(moveRoom(groups, r.id)) }, h('strong', r.name), h('small', `복도 없음${where}`))
        : h('span.zone-room.g' + (gi % 6), { title: `${r.name} ${count.get(r.id)}명` }, h('strong', r.name), h('small', `${count.get(r.id)}명${where}`)));
      if (i < rooms.length - 1 && gi != null && inGroup.get(rooms[i + 1].id) != null) {
        const same = inGroup.get(rooms[i + 1].id) === gi;
        parts.push(h('button.zone-cut' + (same ? '' : '.cut'), { title: same ? '여기서 나누기' : '두 구역 합치기', onclick: () => toggleBoundary(i) }, same ? '·' : '｜'));
      }
    });
    const label = kind === 'wait' ? '자습 감독' : '복도 감독';
    return h('div.zone-row',
      h('div.zone-head',
        h('strong', `${label} ${groups.length}명`),
        h('span.muted', kind === 'wait' ? ` (자습실 ${rooms.length}개)` : ` (시험실 ${rooms.length}개)`),
        manual ? h('span.badge.warn', '직접 지정') : h('span.muted', ' 자동'),
        h('span.btn-row',
          kind === 'hall' && groups.length ? h('button.btn.ghost', { onclick: () => save([]) }, '복도 감독 없음') : null,
          kind === 'hall' && !groups.length ? h('button.btn.ghost', { onclick: () => save(ds.settings.hallSize > 0 ? null : [rooms.map((r) => r.id)]) }, '복도 감독 넣기') : null,
          kind === 'wait' ? h('button.btn.ghost', { onclick: () => save([rooms.map((r) => r.id)]) }, '모두 1명') : null,
          h('button.btn.ghost', { onclick: () => save(rooms.map((r) => [r.id])) }, '방마다 1명'),
          manual ? h('button.btn.ghost', { onclick: () => save(null) }, '자동으로') : null)),
      h('div.zone-rooms', parts));
  }

  /* ---------- 교실 배치도 (감독 배치용) ---------- */
  async function importPlan(file) {
    try {
      const floors = TT.parseHwpx(new Uint8Array(await file.arrayBuffer()));
      up((s) => { s.floorPlan = { fileName: file.name, floors }; s.planLinks = {}; });
      TT.toast(`교실 배치도를 불러왔습니다 (${floors.length}개 층).`, 'ok');
    } catch (e) { TT.toast(e.message, 'err'); }
  }

  /** 배치도 카드: 올리기·바꾸기, 학년별 연결 확인과 직접 연결 */
  function planCard(ds) {
    const { plan, from } = TT.dPlan(ds);
    const zone = dropzone(plan ? '다른 배치도로 바꾸기 (.hwpx)' : '교실 배치도(한글 .hwpx)를 끌어다 놓거나 클릭하세요',
      '층마다 표로 그린 배치도. 칸 글자(예: 2-3, 지성관)로 고사실과 자동 연결합니다.', '.hwpx', false, (f) => importPlan(f[0]));
    if (!plan) return h('div.card', h('h3', '교실 배치도'), h('p.muted', '배치도를 올리면 교실 구조를 보면서 자습·복도 구역을 정하고 감독을 바꿀 수 있습니다. 같은 층·이웃한 방끼리 자동으로 묶습니다.'), zone);
    const cells = TT.planCells({ floorPlan: plan });
    const rows = ds.grades.map((g) => {
      const links = TT.dLinks(ds, g);
      const used = new Set(TT.dSlots(ds).flatMap((s) => (s.byGrade.get(g.id)?.rooms || []).filter((x) => x.kind !== 'empty').map((x) => x.room.id)));
      const rooms = g.project.rooms.filter((r) => used.has(r.id));
      const miss = rooms.filter((r) => !links.has(r.id));
      const setLink = (rid, key) => up((s) => {
        s.planLinks = { ...s.planLinks };
        const cur = { ...(s.planLinks[g.id] || (from === g ? g.project.planLinks : null) || {}) };
        if (key) cur[rid] = key; else delete cur[rid];
        s.planLinks[g.id] = cur;
      });
      return h('details.plan-grade', { open: miss.length ? true : null },
        h('summary', `${g.grade}학년: 시험에 쓰는 방 ${rooms.length}개 중 ${rooms.length - miss.length}개 연결`, miss.length ? h('span.badge.warn', `연결 안 됨 ${miss.length}`) : h('span.badge.ok', '모두 연결')),
        h('div.plan-links', rooms.map((r) => {
          const l = links.get(r.id);
          return h('label.plan-link' + (l ? '' : '.miss'), h('span', r.name),
            h('select', { onchange: (e) => setLink(r.id, e.target.value) },
              h('option', { value: '', selected: !l || !l.manual }, l && !l.manual ? `자동: ${l.floor.name} ${l.cell.text.replace(/\n/g, ' ')}` : '자동 (못 찾음)'),
              h('option', { value: '-' }, '배치도에 없음'),
              cells.map((c) => h('option', { value: c.key, selected: l?.manual && l.cell.key === c.key }, `${c.floor} · ${c.text}`))));
        })));
    });
    return h('div.card',
      h('div.card-head', h('div', h('h3', '교실 배치도'), h('p.muted', from ? `${from.grade}학년 담당이 올린 배치도(${plan.fileName || ''})를 씁니다. 다른 파일을 올리면 그 배치도로 바뀝니다.` : `${plan.fileName} · ${plan.floors.length}개 층`)),
        ds.floorPlan ? h('button.btn.ghost.danger', { onclick: () => confirm('올린 배치도를 지울까요?') && up((s) => { s.floorPlan = null; s.planLinks = {}; }) }, '배치도 지우기') : null),
      zone, ...rows);
  }

  /** 학년이 여럿일 때 방 이름 앞에 학년 (이름에 이미 '1-3'처럼 학년이 있으면 생략) */
  const roomTitle = (g, room, multi) => (multi && !String(room.name).startsWith(`${g.grade}-`) ? `${g.grade}학년 ${room.name}` : room.name);
  const ZONE_NO = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  const zno = (i) => ZONE_NO[i] || `(${i + 1})`;

  /** 한 교시 모든 학년의 방을 배치도에 (mark(g, x, cellKey) → 칸 표시) */
  function slotPlanMap(ds, s, markRoom) {
    const { plan } = TT.dPlan(ds);
    const byCell = new Map();
    const used = new Set();
    for (const g of ds.grades) {
      const sl = s.byGrade.get(g.id);
      if (!sl) continue;
      const links = TT.dLinks(ds, g);
      for (const x of sl.rooms) {
        const l = links.get(x.room.id);
        if (!l) continue;
        if (x.kind !== 'empty' || !byCell.has(l.cell.key)) byCell.set(l.cell.key, { g, x });
        used.add(l.floor.id);
      }
    }
    const floors = plan.floors.filter((f) => used.has(f.id));
    return TT.floorMap({ floors: floors.length ? floors : plan.floors, mark: (key) => (byCell.has(key) ? markRoom(byCell.get(key).g, byCell.get(key).x) : null) });
  }

  /** 3단계 배치도: 구역 색칠, 방을 눌러 구역 옮기기 */
  function zoneMap(ds, s) {
    const info = new Map(); // 학년id → { groups, inGroup }
    for (const g of ds.grades) {
      const sl = s.byGrade.get(g.id);
      if (!sl) continue;
      const { groups } = TT.dGroups(ds, s.key, g, sl, zoneKind);
      const inGroup = new Map();
      groups.forEach((grp, gi) => grp.forEach((id) => inGroup.set(id, gi)));
      info.set(g.id, { groups, inGroup });
    }
    const target = zoneKind === 'wait' ? 'wait' : 'exam';
    if (zoneSel && !ds.grades.some((g) => g.id === zoneSel.gradeId && s.byGrade.get(g.id)?.rooms.some((x) => x.room.id === zoneSel.roomId && x.kind === target))) zoneSel = null;
    const click = (g, x) => {
      if (x.kind !== target) return;
      if (!zoneSel || zoneSel.gradeId !== g.id) { zoneSel = { gradeId: g.id, roomId: x.room.id }; TT.render(); return; }
      if (zoneSel.roomId === x.room.id) { zoneSel = null; TT.render(); return; }
      const { groups } = info.get(g.id);
      const selIn = info.get(g.id).inGroup.has(zoneSel.roomId);
      saveGroups(s, g, zoneKind, selIn ? moveRoom(groups, x.room.id, zoneSel.roomId) : moveRoom(moveRoom(groups, zoneSel.roomId), x.room.id, zoneSel.roomId));
    };
    const multi = ds.grades.filter((g) => s.byGrade.has(g.id)).length > 1;
    const mark = (g, x) => {
      const n = x.students.length;
      const gl = multi && !String(x.room.name).startsWith(`${g.grade}-`) ? `${g.grade}학년 ` : '';
      const kindText = { exam: '시험', wait: '자습', conv: '편의반', empty: '비어 있음' }[x.kind];
      if (x.kind !== target) {
        return { cls: 'k-' + x.kind + ' fm-dim', name: x.room.name, lines: [gl + kindText + (n ? ` ${n}명` : '')], title: `${g.grade}학년 ${x.room.name} · ${kindText}` };
      }
      const { inGroup, groups } = info.get(g.id);
      const gi = inGroup.get(x.room.id);
      const sel = zoneSel && zoneSel.gradeId === g.id;
      const mate = sel && gi != null && inGroup.get(zoneSel.roomId) === gi;
      return {
        cls: 'fm-pick ' + (gi == null ? 'z-none' : 'z-g' + ((gi + (g.grade * 2)) % 6)) + (sel && zoneSel.roomId === x.room.id ? ' fm-sel' : mate ? ' fm-mate' : ''),
        name: x.room.name,
        lines: [gl + kindText + ` ${n}명`, gi == null ? '복도 감독 없음' : `${zoneKind === 'wait' ? '자습' : '복도'} ${zno(gi)} (${groups[gi].length}실)`],
        title: `${g.grade}학년 ${x.room.name} — 눌러서 고르고, 다른 방을 누르면 그 방을 이 구역으로 옮깁니다`,
        onclick: () => click(g, x),
      };
    };
    let selBar = h('p.muted', zoneKind === 'wait'
      ? '자습실을 하나 누른 뒤, 같은 감독에게 맡길 다른 자습실을 누르세요. 같은 번호·같은 색 방은 자습 감독 1명이 봅니다.'
      : '시험실을 하나 누른 뒤, 같은 복도 감독에게 맡길 다른 시험실을 누르세요. 같은 번호·같은 색 방은 복도 감독 1명이 봅니다.');
    if (zoneSel) {
      const g = gradeOf(ds, zoneSel.gradeId);
      const { groups, inGroup } = info.get(g.id);
      const room = g.project.rooms.find((r) => r.id === zoneSel.roomId);
      const gi = inGroup.get(room.id);
      selBar = h('div.zone-sel',
        h('span', h('strong', `${g.grade}학년 ${room.name}`), gi == null ? ' — 복도 감독 없음' : ` — ${zoneKind === 'wait' ? '자습' : '복도'} ${zno(gi)}: ${groups[gi].map((id) => g.project.rooms.find((r) => r.id === id).name).join(', ')}`),
        h('span.muted', ' · 다른 방을 누르면 이 구역으로 옮깁니다'),
        h('span.btn-row',
          gi != null && groups[gi].length > 1 ? h('button.btn.ghost', { onclick: () => saveGroups(s, g, zoneKind, moveRoom(groups, room.id)) }, '이 방만 따로 (감독 1명 더)') : null,
          zoneKind === 'hall' && gi != null ? h('button.btn.ghost', { onclick: () => saveGroups(s, g, zoneKind, moveRoom(groups, room.id, null)) }, '복도 감독에서 빼기') : null,
          zoneKind === 'hall' && gi == null ? h('button.btn.ghost', { onclick: () => saveGroups(s, g, zoneKind, moveRoom(groups, room.id)) }, '복도 감독 넣기') : null,
          h('button.btn.ghost', { onclick: () => { zoneSel = null; TT.render(); } }, '고르기 취소')));
    }
    return h('div.card',
      h('div.card-head', h('h3', '배치도에서 구역 정하기'),
        h('div.chips',
          h('button.chip' + (zoneKind === 'wait' ? '.on' : ''), { onclick: () => { zoneKind = 'wait'; zoneSel = null; TT.render(); } }, '자습 감독 구역'),
          h('button.chip' + (zoneKind === 'hall' ? '.on' : ''), { onclick: () => { zoneKind = 'hall'; zoneSel = null; TT.render(); } }, '복도 감독 구역'))),
      selBar,
      slotPlanMap(ds, s, mark));
  }

  function renderZones(ds) {
    const { slots } = calc(ds);
    if (!slots.length) return h('div.card', h('p', '먼저 [1 학년 배치 불러오기]에서 학년 담당의 프로젝트를 불러오세요.'), h('button.btn.primary', { onclick: () => TT.go(1) }, '학년 배치 불러오기'));
    if (!slots.some((s) => s.key === zoneSlot)) zoneSlot = slots[0].key;
    const s = slots.find((x) => x.key === zoneSlot);
    const set = (k, v) => up((st) => (st.settings[k] = v));
    const settings = h('div.card',
      h('h3', '기본 구역'),
      h('div.rule-row',
        h('label.rule', h('span', '자습 감독 1명이'), h('input.cap-input', { type: 'number', min: 1, value: ds.settings.waitMax, onchange: (e) => set('waitMax', Math.max(1, +e.target.value || 1)) }), h('span', '개 방까지 (이웃한 방)')),
        h('label.rule', h('span', '복도 감독 1명이 시험실'), h('input.cap-input', { type: 'number', min: 0, value: ds.settings.hallSize, onchange: (e) => set('hallSize', Math.max(0, +e.target.value || 0)) }), h('span', '개까지 (0 = 없음)')),
        h('label.rule', h('span', '입실 시간: 시험'), h('input.cap-input', { type: 'number', min: 0, value: ds.settings.entryMin, onchange: (e) => set('entryMin', Math.max(0, +e.target.value || 0)) }), h('span', '분 전'))),
      h('p.muted', '교실 배치도가 있으면 배치도의 위치 순서(같은 층, 왼쪽→오른쪽)로 이웃한 방을 묶고, 다른 층의 방끼리는 묶지 않습니다. 배치도가 없으면 고사실 목록 순서로 묶습니다. 교시마다 배치도에서 방을 눌러 옮기거나, 아래 목록에서 방 사이의 ｜·를 눌러 나누거나 합칠 수 있습니다.'));
    const tabs = h('div.slot-tabs', slots.map((x) => h('button.slot-tab' + (x.key === zoneSlot ? '.on' : ''), { onclick: () => { zoneSlot = x.key; TT.render(); } },
      h('span.st-title', `${x.dayLabel} ${x.period}`),
      h('span.st-sub', ds.grades.filter((g) => x.byGrade.has(g.id)).map((g) => `${g.grade}학년`).join(', ')))));
    const cards = ds.grades.filter((g) => s.byGrade.has(g.id)).map((g) => {
      const sl = s.byGrade.get(g.id);
      return h('div.card',
        h('div.card-head', h('div', h('h3', `${g.grade}학년 · ${sl.subjects.map(TT.shortName).join(', ')}`),
          h('p.muted', `시험실 ${sl.rooms.filter((x) => x.kind === 'exam').length}개 (정·부 ${sl.rooms.filter((x) => x.kind === 'exam').length * 2}명) · 편의반 ${sl.rooms.filter((x) => x.kind === 'conv').length}개`))),
        groupEditor(ds, s, g, 'wait') || h('p.muted', '이 교시에는 자습실이 없습니다.'),
        groupEditor(ds, s, g, 'hall') || h('p.muted', '이 교시에는 시험실이 없어 복도 감독이 없습니다.'));
    });
    return h('div.stack', settings, planCard(ds), tabs, TT.dPlan(ds).plan ? zoneMap(ds, s) : null, ...cards);
  }

  /* ---------- 4. 감독 배치 ---------- */
  let view = 'sheet';
  let viewDay = null;
  let findName = '';
  const isHit = (nm) => { const q = findName.replace(/\s+/g, ''); return !!q && !!nm && nm.includes(q); };

  /* ---------- 직접 바꾸기: 되돌리기 · 맞바꾸기 ---------- */
  const history = []; // 직접 지정 이전 상태 (되돌리기)
  function setManual(mut, msg) {
    history.push(JSON.stringify(dstore.state.manual));
    if (history.length > 50) history.shift();
    up((s) => { s.manual = { ...s.manual }; mut(s.manual); });
    if (msg) TT.toast(msg, 'ok');
  }
  function undo() {
    if (!history.length) return;
    const prev = JSON.parse(history.pop());
    up((s) => (s.manual = prev));
    TT.toast('직접 바꾼 것을 하나 되돌렸습니다.', 'ok');
  }
  /** 두 감독 자리의 교사를 맞바꿈 (빈자리면 옮김) */
  function swapDuties(ds, c, a, b) {
    if (a.key === b.key) return;
    const ta = c.assign.get(a.key)?.tid || null;
    const tb = c.assign.get(b.key)?.tid || null;
    if (!ta && !tb) return;
    const name = tName(ds);
    setManual((m) => { m[a.key] = tb || '-'; m[b.key] = ta || '-'; },
      ta && tb ? `맞바꿈: ${name(ta)} ↔ ${name(tb)}` : `${name(ta || tb)} 선생님을 옮겼습니다.`);
  }

  /** 교사 t를 감독 자리 d에 넣으면 생기는 조건 경고 */
  function ruleWarn(ds, c, t, d) {
    if (t.fixed) return '';
    const R = ds.rules;
    const st = c.stats.get(t.id);
    const daySlots = c.slots.filter((s) => s.dayKey === d.dayKey);
    const i = daySlots.findIndex((s) => s.key === d.slotKey);
    const busy = (s) => s && s.key !== d.slotKey && (st.bySlot[s.key] || []).length > 0;
    const out = [];
    const dayMax = R.dayMax == null || R.dayMax === '' ? 0 : +R.dayMax;
    if (dayMax) {
      const n = daySlots.filter((s) => busy(s)).length + 1;
      if (n > dayMax) out.push(`이날 ${n}회째 (최대 ${dayMax})`);
    }
    if (+R.consecMax) {
      let run = 1;
      for (let k = i - 1; busy(daySlots[k]); k--) run++;
      for (let k = i + 1; busy(daySlots[k]); k++) run++;
      if (run > +R.consecMax) out.push(`${run}교시 연속`);
    }
    return out.join(' · ');
  }

  function pickTeacher(ds, c, d) {
    const name = tName(ds);
    const cur = c.assign.get(d.key);
    const busyAt = new Map(); // 교사id → 그 교시 다른 감독
    c.duties.filter((x) => x.slotKey === d.slotKey && x.key !== d.key).forEach((x) => { const t = c.assign.get(x.key)?.tid; if (t) busyAt.set(t, x); });
    const mixed = TT.dMixed(ds, d);
    const partner = mixed ? c.assign.get(TT.dPartnerKey(d))?.tid : null;
    const pt = partner && ds.teachers.find((t) => t.id === partner);
    const warnOf = (t) => [
      mixed && pt && pt.id !== t.id && pt.gender && t.gender === pt.gender ? `${d.type === 'main' ? '부' : '정'}감독(${pt.name})과 같은 성별` : '',
      mixed && !t.gender ? '성별 모름' : '',
      TT.dAvoidHR(ds, t, d.slotKey) ? '담임 — 피할 교시' : '',
      ruleWarn(ds, c, t, d),
    ].filter(Boolean).join(' · ');
    const list = ds.teachers.filter((t) => t.id !== cur?.tid).map((t) => {
      const st = c.stats.get(t.id);
      const other = busyAt.get(t.id);
      const why = t.exclude ? '감독 제외' : (ds.off[t.id] || {})[d.slotKey] ? '불가 교시' : (t.max != null && t.max !== '' && st.total >= +t.max) ? `최대 ${t.max}회` : '';
      return { t, st, why, other, score: st.total + (+t.adjust || 0), warn: warnOf(t) };
    });
    const order = (a, b) => a.score - b.score || a.st[TT.dKind(d)] - b.st[TT.dKind(d)] || a.t.name.localeCompare(b.t.name, 'ko');
    const groups = [
      ['추천 — 이 교시에 비어 있는 교사 (감독 횟수 적은 순)', list.filter((x) => !x.other && !x.why && !x.warn)],
      ['조건 경고 — 넣을 수는 있지만 조건과 다름', list.filter((x) => !x.other && !x.why && x.warn)],
      ['맞바꾸기 — 이 교시 다른 자리를 감독 중 (누르면 두 자리를 맞바꿈)', list.filter((x) => x.other && !x.why)],
      ['안 됨 — 감독 제외·불가 교시·최대 횟수 (눌러서 그래도 넣을 수 있음)', list.filter((x) => x.why)],
    ].map(([t, l]) => [t, l.sort(order)]);
    let close;
    const set = (tid) => { setManual((m) => { if (tid) m[d.key] = tid; else delete m[d.key]; }); close(); };
    const swapWith = (x) => { swapDuties(ds, c, d, x); close(); };
    const g = gradeOf(ds, d.gradeId);
    const item = ({ t, st, why, other, score, warn }) => h('button.pick-item' + (why ? '.busy' : '') + (other ? '.swap' : '') + (warn && !why ? '.warn' : ''), {
      'data-name': t.name,
      onclick: () => (other ? swapWith(other) : set(t.id)),
    },
    h('strong', t.name, t.gender ? h('span.tg.' + (t.gender === '남' ? 'm' : 'f'), t.gender) : null, t.homeroom ? h('span.tg.hr', '담임') : null, t.fixed ? h('span.tg.fx', '전담') : null),
    other ? h('small.pk-swap', `⇄ 지금 ${TT.dDutyName(other)} ${other.label}`) : null,
    warn && !why ? h('small.pk-warn', warn) : null,
    h('span', `${score}회${t.adjust ? ` (조정 ${t.adjust > 0 ? '+' : ''}${t.adjust})` : ''}`), h('small', `정${st.main} 부${st.sub}${st.conv ? ` 별도${st.conv}` : ''} 자습${st.wait} 복도${st.hall}`),
    why ? h('small', why) : null);
    const listBox = h('div.stack', groups.filter(([, l]) => l.length).map(([title, l]) => h('div.pick-group', h('div.pick-title', title, h('small.muted', ` ${l.length}명`)), h('div.pick-list', l.map(item)))));
    // 이름 찾기: 다시 그리지 않고 보이기/숨기기만 (한글 입력이 끊기지 않게)
    const filter = (q) => {
      q = q.replace(/\s+/g, '');
      listBox.querySelectorAll('.pick-item').forEach((el) => { el.style.display = !q || el.dataset.name.includes(q) ? '' : 'none'; });
      listBox.querySelectorAll('.pick-group').forEach((gEl) => { gEl.style.display = [...gEl.querySelectorAll('.pick-item')].some((el) => el.style.display !== 'none') ? '' : 'none'; });
    };
    const search = h('input.pick-search', {
      placeholder: '이름으로 찾기 (Enter = 첫 번째 교사 넣기)',
      oninput: (e) => filter(e.target.value),
      oncompositionend: (e) => filter(e.target.value),
      onkeydown: (e) => {
        if (e.key !== 'Enter' || e.isComposing) return;
        const first = [...listBox.querySelectorAll('.pick-item')].find((el) => el.style.display !== 'none');
        if (first) first.click();
      },
    });
    const body = h('div.stack',
      h('p.muted', `${g.grade}학년 · ${d.conv ? TT.dDutyName(d) + ' 감독' : TT.DUTY_TYPES[d.type] + (d.type === 'main' || d.type === 'sub' ? '감독' : ' 감독')} · ${d.label} — 지금: ${cur?.tid ? name(cur.tid) : '없음'}${cur?.manual ? ' (직접 지정)' : ''}`),
      mixed ? h('div.alert.info', `남녀 정·부 감독 교시입니다.${pt ? ` ${d.type === 'main' ? '부' : '정'}감독: ${pt.name}(${pt.gender || '성별 모름'}) → ${pt.gender === '남' ? '여' : pt.gender === '여' ? '남' : '반대 성별'} 교사를 고르세요.` : ''}`) : null,
      h('div.btn-row', search,
        cur?.manual ? h('button.btn', { onclick: () => set(null) }, '자동 배치 결과로 되돌리기') : null,
        cur?.tid ? h('button.btn.ghost', { onclick: () => { setManual((m) => (m[d.key] = '-')); close(); } }, '이 자리 비우기') : null),
      listBox);
    close = TT.modal(`감독 바꾸기 — ${d.label}`, body, { wide: true });
    setTimeout(() => search.focus(), 50);
  }

  /* ---------- 이름 찾기: 다시 그리지 않고 칠하기만 (한글 입력이 끊기지 않게) ---------- */
  function applyFind() {
    const q = findName.replace(/\s+/g, '');
    let n = 0;
    document.querySelectorAll('[data-tn]').forEach((el) => {
      const hit = !!q && el.dataset.tn.split('|').some((x) => x && x.includes(q));
      el.classList.toggle(el.dataset.hitcls || 'hit', hit);
      if (hit) n++;
    });
    const out = document.getElementById('find-count');
    if (out) out.textContent = q ? (n ? `${n}곳` : '없음') : '';
  }

  /** 날짜 하나의 감독표 (보내 준 감독표 모양: 교시마다 고사실 · 응시 학반 · 과목 · 정 · 부 · 복도) */
  function sheetDay(ds, c, day) {
    const name = tName(ds);
    const issueKeys = new Map(c.issues.filter((i) => i.kind !== 'rule').map((i) => [i.key, i.text]));
    const ruleKeys = new Map(c.issues.filter((i) => i.kind === 'rule').map((i) => [i.key, i.text]));
    const cell = (d, extra = {}) => {
      const a = c.assign.get(d.key);
      const nm = a?.tid ? name(a.tid) : '';
      const hit = isHit(nm);
      const rule = ruleKeys.has(d.key);
      return h('td.duty', {
        ...extra,
        class: [a?.manual ? 'manual' : '', issueKeys.has(d.key) ? 'issue' : rule ? 'rule' : '', hit ? 'hit' : '', 't-' + d.type].join(' '),
        title: (issueKeys.get(d.key) || ruleKeys.get(d.key) || `${TT.DUTY_TYPES[d.type]} · ${d.label}${a?.manual ? ' (직접 지정)' : ''}`) + ' — 눌러서 바꾸기, 다른 칸으로 끌어서 맞바꾸기',
        'data-tn': nm,
        draggable: nm ? 'true' : null,
        ondragstart: (e) => { e.dataTransfer.setData('text/plain', d.key); e.dataTransfer.effectAllowed = 'move'; },
        ondragover: (e) => { e.preventDefault(); e.currentTarget.classList.add('drop'); },
        ondragleave: (e) => e.currentTarget.classList.remove('drop'),
        ondrop: (e) => {
          e.preventDefault();
          e.currentTarget.classList.remove('drop');
          const from = c.byKey.get(e.dataTransfer.getData('text/plain'));
          if (from) swapDuties(ds, c, from, d);
        },
        onclick: () => pickTeacher(ds, c, d),
      }, nm || (a?.manual ? '(비움)' : '미배정'));
    };
    return c.slots.filter((s) => s.dayKey === day).map((s) => {
      const cols = []; // { g, x }
      for (const g of ds.grades) {
        const sl = s.byGrade.get(g.id);
        if (!sl) continue;
        const order = new Map(g.project.rooms.map((r, i) => [r.id, i]));
        sl.rooms.filter((x) => x.kind !== 'empty').sort((a, b) => order.get(a.room.id) - order.get(b.room.id)).forEach((x) => cols.push({ g, x }));
      }
      const dutyAt = (type, gid, rid) => c.duties.find((d) => d.slotKey === s.key && d.type === type && TT.dCovers(d, gid, rid));
      const gradeHead = h('tr', h('th.rowhead', { rowspan: 2 }, h('div', s.period), h('small', s.time)),
        ds.grades.filter((g) => s.byGrade.has(g.id)).map((g) => h('th.grade-head', { colspan: cols.filter((x) => x.g === g).length }, `${g.grade}학년`)));
      const shortName = (x) => (x.room.type === 'class' && /^\d+-\d+$/.test(x.room.name) ? `${x.room.cls}반` : x.room.name);
      const roomRow = h('tr', cols.map(({ x }) => h('th.k-' + x.kind, shortName(x))));
      const clsRow = h('tr', h('th.rowhead', '응시 학반'), cols.map(({ g, x }) => h('td.muted', TT.dRoomClasses(g, x))));
      // 과목: 같은 글자가 이어지면 합침
      const subjText = ({ x }) => (x.kind === 'exam' ? [...new Set(x.sections.map((q) => TT.shortName(q.subject)))].join(', ') : x.kind === 'wait' ? '자습' : '편의반 ' + TT.dConvSubj(x));
      const subjCells = [];
      cols.forEach((col, i) => {
        const t = subjText(col);
        const prev = subjCells[subjCells.length - 1];
        if (prev && prev.t === t && cols[i - 1].g === col.g) prev.n++;
        else subjCells.push({ t, n: 1, kind: col.x.kind });
      });
      const subjRow = h('tr', h('th.rowhead', '과목'), subjCells.map((x) => h('td.dsubj.k-' + x.kind, { colspan: x.n }, x.kind === 'exam' ? `<${x.t}>` : x.t)));
      // 정·부·복도: 자습 구역은 세 줄을 합친 칸 하나
      const rowsOut = { main: [], sub: [], hall: [] };
      let i = 0;
      while (i < cols.length) {
        const { g, x } = cols[i];
        if (x.kind === 'wait') {
          const d = dutyAt('wait', g.id, x.room.id);
          let n = 1;
          while (i + n < cols.length && cols[i + n].g === g && cols[i + n].x.kind === 'wait' && dutyAt('wait', g.id, cols[i + n].x.room.id) === d) n++;
          rowsOut.main.push(d ? cell(d, { colspan: n, rowspan: 3 }) : h('td', { colspan: n, rowspan: 3 }));
          i += n;
          continue;
        }
        const m = dutyAt('main', g.id, x.room.id);
        rowsOut.main.push(m ? cell(m) : h('td'));
        const sb = dutyAt('sub', g.id, x.room.id);
        rowsOut.sub.push(sb ? cell(sb) : h('td.muted', x.kind === 'conv' ? '-' : ''));
        i++;
      }
      // 복도: 자습 칸을 건너뛰며, 같은 구역이 이어지면 합침
      i = 0;
      while (i < cols.length) {
        const { g, x } = cols[i];
        if (x.kind === 'wait') { i++; continue; }
        const d = x.kind === 'exam' ? dutyAt('hall', g.id, x.room.id) : null;
        let n = 1;
        while (d && i + n < cols.length && cols[i + n].x.kind === 'exam' && dutyAt('hall', g.id, cols[i + n].x.room.id) === d) n++;
        rowsOut.hall.push(d ? cell(d, { colspan: n }) : h('td', { colspan: n }));
        i += n;
      }
      return h('div.duty-block',
        h('table.duty-tbl',
          h('thead', gradeHead, roomRow),
          h('tbody', clsRow, subjRow,
            h('tr', h('th.rowhead', '정'), rowsOut.main),
            h('tr', h('th.rowhead', '부'), rowsOut.sub),
            h('tr', h('th.rowhead', '복도'), rowsOut.hall))));
    });
  }

  /** 배치도로 보기: 한 교시의 모든 방에 감독 이름. 방을 누르면 그 방 감독을 바꿈 */
  let viewSlot = null;
  function mapView(ds, c, s) {
    const name = tName(ds);
    const issueKeys = new Set(c.issues.map((i) => i.key));
    const multi = ds.grades.filter((g) => s.byGrade.has(g.id)).length > 1;
    const hallNo = new Map(); // 복도 감독key → 번호
    const waitNo = new Map();
    for (const d of c.duties.filter((x) => x.slotKey === s.key)) {
      const m = d.type === 'hall' ? hallNo : d.type === 'wait' ? waitNo : null;
      if (m) m.set(d.key, [...m.keys()].filter((k) => k.includes('|' + d.gradeId + '|')).length);
    }
    const mark = (g, x) => {
      const list = c.duties.filter((d) => d.slotKey === s.key && TT.dCovers(d, g.id, x.room.id));
      const nm = (d) => (c.assign.get(d.key)?.tid ? name(c.assign.get(d.key).tid) : '미배정');
      const label = (d) => (d.type === 'hall' ? `복도${zno(hallNo.get(d.key))}` : d.type === 'wait' ? `자습${zno(waitNo.get(d.key))}` : d.conv ? `별도${d.type === 'sub' ? '(부)' : ''}` : TT.DUTY_TYPES[d.type]);
      const order = { main: 0, sub: 1, wait: 2, hall: 3 };
      list.sort((a, b) => order[a.type] - order[b.type]);
      const hit = list.some((d) => isHit(nm(d)));
      const bad = list.some((d) => issueKeys.has(d.key));
      const kindText = { exam: '시험', wait: '자습', conv: '편의반', empty: '비어 있음' }[x.kind];
      const open = () => {
        if (list.length === 1) return pickTeacher(ds, c, list[0]);
        let close = null;
        const body = h('div.stack', list.map((d) => h('button.btn', { onclick: () => { close(); pickTeacher(ds, c, d); } }, `${label(d)} 감독 — ${nm(d)}${d.rooms.length > 1 ? ` (${d.label})` : ''}`)));
        close = TT.modal(`${g.grade}학년 ${x.room.name} 감독`, body);
      };
      return {
        cls: 'k-' + x.kind + (list.length ? ' fm-pick' : '') + (hit ? ' fm-hit' : '') + (bad ? ' fm-over' : ''),
        name: roomTitle(g, x.room, multi),
        lines: list.length ? list.map((d) => `${label(d)} ${nm(d)}`) : [kindText],
        title: list.map((d) => `${label(d)} 감독 ${nm(d)} · ${d.label}`).join('\n') || kindText,
        onclick: list.length ? open : null,
        attrs: { 'data-tn': list.map(nm).join('|'), 'data-hitcls': 'fm-hit' },
      };
    };
    return slotPlanMap(ds, s, mark);
  }

  /** 교사별 시수표: 교사 × 교시, 빈칸을 누르면 감독 불가 교시로 표시 */
  function hoursTable(ds, c) {
    const toggleOff = (tid, sk) => up((s) => { s.off = { ...s.off }; const m = { ...(s.off[tid] || {}) }; if (m[sk]) delete m[sk]; else m[sk] = true; s.off[tid] = m; });
    const ab = { main: '정', sub: '부', conv: '별', wait: '자', hall: '복' };
    const days = [...new Set(c.slots.map((s) => s.dayKey))];
    const head1 = h('tr', h('th', { rowspan: 2 }, '이름'), days.map((d) => h('th', { colspan: c.slots.filter((s) => s.dayKey === d).length }, c.slots.find((s) => s.dayKey === d).dayLabel)),
      h('th', { colspan: 5 }, '감독 횟수'), h('th', { rowspan: 2 }, '조정'), h('th', { rowspan: 2 }, '합'));
    const head2 = h('tr', c.slots.map((s) => h('th', s.period.replace('교시', ''))), h('th', '정'), h('th', '부'), h('th', '별도'), h('th', '자습'), h('th', '복도'));
    const rows = ds.teachers.map((t) => {
      const st = c.stats.get(t.id);
      const hit = isHit(t.name);
      return h('tr' + (t.exclude ? '.row-off' : '') + (hit ? '.hit' : ''), { 'data-tn': t.name },
        h('td', h('strong', t.name), t.exclude ? h('small.muted', ' 제외') : null),
        c.slots.map((s) => {
          const ds_ = st.bySlot[s.key] || [];
          const off = (ds.off[t.id] || {})[s.key];
          if (ds_.length) {
            const d = ds_[0];
            return h('td.hcell.t-' + TT.dKind(d) + (ds_.length > 1 ? '.issue' : ''), { title: ds_.map((x) => `${TT.dDutyName(x)} ${gradeOf(ds, x.gradeId).grade}학년 ${x.label}`).join('\n'), onclick: () => pickTeacher(ds, c, d) }, ds_.map((x) => ab[TT.dKind(x)]).join(''));
          }
          return h('td.hcell' + (off ? '.off' : ''), { title: off ? '감독 불가 — 눌러서 해제' : '눌러서 감독 불가로 표시', onclick: () => toggleOff(t.id, s.key) }, off ? '×' : '');
        }),
        h('td.num', st.main), h('td.num', st.sub), h('td.num', st.conv || ''), h('td.num', st.wait), h('td.num', st.hall),
        h('td.num', t.adjust ? (t.adjust > 0 ? '+' : '') + t.adjust : ''),
        h('td.num', h('strong', st.total + (+t.adjust || 0))));
    });
    const need = h('tr.sum', h('td', '배정 / 필요'), c.slots.map((s) => {
      const list = c.duties.filter((d) => d.slotKey === s.key);
      const got = list.filter((d) => c.assign.get(d.key)?.tid).length;
      return h('td.num', { class: got < list.length ? 'text-err' : '' }, `${got}/${list.length}`);
    }), h('td', { colspan: 7 }));
    return h('div.table-scroll', h('table.tbl.hours-tbl', h('thead', head1, head2), h('tbody', rows, need)));
  }

  /** 배치 조건: 담임 피할 교시, 남녀 정·부 감독 교시 */
  function rulesCard(ds, c) {
    const R = ds.rules;
    const setR = (fn) => up((st) => { st.rules = { ...st.rules }; fn(st.rules); });
    const periods = [...new Set(c.slots.map((s) => s.period))];
    const hr = ds.teachers.filter((t) => t.homeroom && !t.exclude).length;
    const genders = { 남: 0, 여: 0, '': 0 };
    ds.teachers.filter((t) => !t.exclude).forEach((t) => genders[t.gender || '']++);
    const grades = ds.grades;
    const hasExam = (s, g) => (s.byGrade.get(g.id)?.rooms || []).some((x) => x.kind === 'exam');
    const mk = (s, g) => `${s.key}|${g.id}`;
    const mixedN = Object.values(R.mixed).filter(Boolean).length;
    const toggleAll = (on, pred) => setR((r) => { r.mixed = { ...r.mixed }; c.slots.forEach((s) => grades.forEach((g) => { if (hasExam(s, g) && pred(s, g)) { if (on) r.mixed[mk(s, g)] = true; else delete r.mixed[mk(s, g)]; } })); });
    const table = h('table.tbl.rules-tbl',
      h('thead', h('tr', h('th', '교시'), grades.map((g) => h('th', h('label.check', { style: { justifyContent: 'center' } },
        h('input', { type: 'checkbox', checked: c.slots.filter((s) => hasExam(s, g)).every((s) => R.mixed[mk(s, g)]), onchange: (e) => toggleAll(e.target.checked, (s, gg) => gg === g) }),
        `${g.grade}학년`))))),
      h('tbody', c.slots.map((s) => h('tr',
        h('td', `${s.dayLabel} ${s.period}`),
        grades.map((g) => (hasExam(s, g)
          ? h('td' + (R.mixed[mk(s, g)] ? '.on' : ''), h('input', { type: 'checkbox', checked: !!R.mixed[mk(s, g)], title: `${s.dayLabel} ${s.period} ${g.grade}학년 시험실 정·부를 남녀로`, onchange: (e) => setR((r) => { r.mixed = { ...r.mixed }; if (e.target.checked) r.mixed[mk(s, g)] = true; else delete r.mixed[mk(s, g)]; }) }))
          : h('td.muted', '-')))))));
    return h('div.card',
      h('h3', '배치 조건'),
      h('div.rule-row',
        h('span', h('strong', '담임 교사'), ` (${hr}명)는 이 교시 감독에서 되도록 빼기:`),
        periods.map((p) => h('label.check', h('input', { type: 'checkbox', checked: R.homeroomAvoid.includes(p), onchange: (e) => setR((r) => { r.homeroomAvoid = e.target.checked ? [...r.homeroomAvoid, p] : r.homeroomAvoid.filter((x) => x !== p); }) }), p)),
        hr ? null : h('small.muted', '— [2 교사 명단]에서 담임을 표시하세요.')),
      h('p.muted', '담임 교사는 그 교시에 다른 교사로 채울 수 없을 때만 들어갑니다. 교사마다 최대 횟수(예: 4회)·감독 제외는 [2 교사 명단]에서, 감독할 수 없는 교시는 아래 [교사별 시수표]에서 빈칸을 눌러 정합니다.'),
      numRules(ds, c, setR),
      h('p.muted', '다른 교사로 채울 수 있으면 지키고, 사람이 모자라면 어쩔 수 없이 넘깁니다 (넘긴 곳은 아래에 주황색으로 알려 줍니다). 편의반(별도 고사실) 전담 교사는 이 두 조건의 예외입니다 (매 교시 그 방을 맡을 수 있음).'),
      convCard(ds),
      h('details', { open: mixedN ? true : null },
        h('summary', h('strong', '남녀 정·부 감독'), ` — 체크한 교시·학년의 시험실은 정감독·부감독을 반드시 남녀 한 명씩 (${mixedN ? mixedN + '곳 사용 중' : '사용 안 함'})`),
        h('p.muted', `감독 가능 교사: 남 ${genders['남']} · 여 ${genders['여']}` + (genders[''] ? ` · 성별 모름 ${genders['']} (남녀 조건 자리에는 들어가지 않습니다)` : '') + '. 학년 이름을 누르면 그 학년 모든 교시를 한 번에 체크합니다.'),
        genders['남'] && genders['여'] ? null : h('div.alert.warn', '남녀 조건을 쓰려면 [2 교사 명단]에서 교사의 성별을 넣어 주세요.'),
        h('div.table-scroll', table),
        mixedN ? h('button.btn.ghost', { onclick: () => setR((r) => (r.mixed = {})) }, '모두 해제') : null),
      h('p.muted', '조건을 바꾼 뒤에는 [자동 배치 다시 하기]를 누르세요. 직접 지정한 칸은 그대로 남습니다.'));
  }

  /** 연속 감독 · 하루 최대: 숫자 단추 (교시 수에 맞게) */
  function numRules(ds, c, setR) {
    const R = ds.rules;
    const perDay = Math.max(2, ...ds.grades.map((g) => g.project.periods.length), ...[...new Set(c.slots.map((s) => s.dayKey))].map((d) => c.slots.filter((s) => s.dayKey === d).length));
    const consec = +R.consecMax || 0;
    const dayMax = R.dayMax == null || R.dayMax === '' ? 0 : +R.dayMax;
    const btns = (cur, max, on) => h('div.num-btns',
      h('button.nb' + (cur === 0 ? '.on' : ''), { onclick: () => on(0) }, '제한 없음'),
      Array.from({ length: max }, (_, i) => i + 1).map((n) => h('button.nb' + (cur === n ? '.on' : ''), { onclick: () => on(n) }, n)));
    // 미리보기: 하루 n교시에 연속 제한·하루 최대를 지키며 가장 많이 감독하는 모양
    const pattern = [];
    let run = 0, cnt = 0;
    for (let i = 0; i < perDay; i++) {
      const ok = (!consec || run < consec) && (!dayMax || cnt < dayMax);
      pattern.push(ok);
      if (ok) { run++; cnt++; } else run = 0;
    }
    return h('div.num-rules',
      h('div.nr-row', h('span.nr-label', '연속 감독'), btns(consec, perDay - 1, (n) => setR((r) => (r.consecMax = n))), h('span.muted', consec ? `교시까지 연속 (${consec === 1 ? '연달아 감독하지 않음' : `${consec + 1}교시 연속은 피함`})` : '')),
      h('div.nr-row', h('span.nr-label', '하루 최대'), btns(dayMax, perDay - 1, (n) => setR((r) => (r.dayMax = n || null))), h('span.muted', dayMax ? '회까지' : '')),
      consec || dayMax ? h('div.nr-row', h('span.nr-label', '예시'),
        h('div.nr-pattern', pattern.map((ok, i) => h('span.np' + (ok ? '.on' : ''), { title: ok ? '감독' : '쉼' }, `${i + 1}`))),
        h('span.muted', `하루 ${perDay}교시일 때 한 선생님이 가장 많이 감독하는 모양 (색칠 = 감독)`)) : null);
  }

  /** 별도 고사실: 전담 교사 · 감독 인원 */
  function convCard(ds) {
    const rooms = convRoomNames(ds);
    if (!rooms.length) return null;
    const norm = (x) => String(x || '').replace(/\s+/g, '');
    const setStaff = (nm, v) => up((st) => { st.rules = { ...st.rules, convStaff: { ...(st.rules.convStaff || {}) } }; if (v) st.rules.convStaff[norm(nm)] = v; else delete st.rules.convStaff[norm(nm)]; });
    // 방마다 편의반 학생 수 (학년별)
    const students = new Map();
    for (const g of ds.grades) {
      const { idx } = TT.dPlacement(g.project);
      const conv = TT.convAssign(g.project, idx);
      for (const r of g.project.rooms.filter((x) => x.type === 'convenience')) {
        const k = norm(r.name);
        const c = [...conv.values()].filter((a) => a.roomId === r.id).length;
        if (!students.has(k)) students.set(k, []);
        if (c) students.get(k).push(`${g.grade}학년 ${c}명`);
      }
    }
    return h('div.conv-rules',
      h('strong', '별도 고사실'),
      rooms.map((nm) => {
        const fx = TT.dConvTeachers(ds, nm);
        const n = TT.dConvStaff(ds, nm);
        const set = ds.rules.convStaff?.[norm(nm)];
        const who = students.get(norm(nm)) || [];
        return h('div.rule-row',
          h('span', h('strong', nm), who.length ? h('small.muted', ` (학생 ${who.join(', ')})`) : h('small.text-err', ' (편의반 학생 없음 — 감독 자리 없음)'), ' — 전담 ', fx.length ? fx.map((t) => t.name).join(', ') : h('span.text-err', '없음 ([2 교사 명단]에서 지정)')),
          h('span', '· 한 교시 감독'),
          h('select', { onchange: (e) => setStaff(nm, e.target.value === '' ? null : +e.target.value) },
            h('option', { value: '', selected: !set }, `자동 (전담 수 = ${Math.min(2, Math.max(1, fx.length))}명)`),
            h('option', { value: 1, selected: set === 1 }, '1명'),
            h('option', { value: 2, selected: set === 2 }, '2명 (정·부)')),
          h('small.muted', !fx.length ? '전담 교사가 없어 다른 교사가 고르게 맡음' : n === 1 ? (fx.length >= 2 ? `전담 ${fx.length}명이 번갈아 (고르게)` : '전담 교사 1명') : fx.length >= 2 ? '전담 2명이 함께 (정·부)' : `전담 ${fx.length}명 + 나머지는 다른 교사`));
      }));
  }

  function renderAssign(ds) {
    const c = calc(ds);
    if (!c.slots.length) return h('div.card', h('p', '먼저 [1 학년 배치 불러오기]에서 학년 담당의 프로젝트를 불러오세요.'), h('button.btn.primary', { onclick: () => TT.go(1) }, '학년 배치 불러오기'));
    if (!ds.teachers.length) return h('div.card', h('p', '먼저 [2 교사 명단]에서 교사를 불러오세요.'), h('button.btn.primary', { onclick: () => TT.go(2) }, '교사 명단'));
    const empty = c.issues.filter((i) => i.kind === 'empty').length;
    const other = c.issues.filter((i) => i.kind !== 'empty' && i.kind !== 'rule');
    const rules = c.issues.filter((i) => i.kind === 'rule');
    const hasAuto = Object.keys(ds.auto).length > 0;
    const manualN = c.duties.filter((d) => c.assign.get(d.key)?.manual).length;
    const run = (seedInc) => up((s) => { if (seedInc) s.seed = (s.seed || 1) + 1; s.auto = TT.dAutoAssign(s); });
    const act = ds.teachers.filter((t) => !t.exclude).map((t) => c.stats.get(t.id).total + (+t.adjust || 0));
    const top = h('div.card',
      h('div.card-head',
        h('div', h('h3', '감독 배치'),
          h('p.muted', `감독 자리 ${c.duties.length}개 · 감독 교사 ${act.length}명 · 1인당 ${act.length ? Math.min(...act) : 0}~${act.length ? Math.max(...act) : 0}회` + (manualN ? ` · 직접 지정 ${manualN}자리` : ''))),
        h('div.btn-row',
          h('button.btn.primary', { onclick: () => run(false) }, hasAuto ? '자동 배치 다시 하기' : '자동 배치'),
          hasAuto ? h('button.btn', { onclick: () => run(true), title: '같은 규칙으로 다른 조합을 만듭니다' }, '다른 조합으로') : null,
          history.length ? h('button.btn', { onclick: undo, title: '직접 바꾼 것을 하나씩 되돌립니다' }, `↶ 되돌리기 (${history.length})`) : null,
          manualN ? h('button.btn.ghost', { onclick: () => confirm('직접 지정한 감독을 모두 지울까요?') && setManual((m) => Object.keys(m).forEach((k) => delete m[k])) }, '직접 지정 모두 지우기') : null)),
      empty ? h('div.alert.warn', `감독이 정해지지 않은 자리 ${empty}개` + (hasAuto ? ' — 감독할 수 있는 교사가 모자랍니다. 감독 제외·최대 횟수·불가 교시를 확인하세요.' : ' — [자동 배치]를 누르세요.')) : null,
      other.length ? h('div.alert.err', other.slice(0, 6).map((i) => h('div', i.text)), other.length > 6 ? h('div', `… 외 ${other.length - 6}건`) : null) : null,
      rules.length ? h('details.alert.warn', h('summary', `연속·하루 제한을 넘긴 곳 ${rules.length}건 (사람이 모자라 어쩔 수 없는 경우 포함 — 눌러서 보기)`), rules.map((i) => h('div', i.text))) : null,
      h('p.muted', '자동 배치는 감독 횟수(정·부·자습·복도 모두 1회, 조정 포함)가 적은 교사부터 정하고, 횟수가 같으면 정·부·자습·복도를 고르게 섞습니다. 칸을 눌러 감독을 바꾸거나, 이름 칸을 다른 칸으로 끌어다 놓아 두 교사를 맞바꿀 수 있습니다. 바꾼 칸은 [직접 지정]으로 남고 자동 배치를 다시 해도 그대로입니다.'));
    const days = [...new Set(c.slots.map((s) => s.dayKey))];
    if (!days.includes(viewDay)) viewDay = days[0];
    const tabs = h('div.rule-row',
      h('div.chips.sheet-tabs',
        h('button.chip' + (view === 'sheet' ? '.on' : ''), { onclick: () => { view = 'sheet'; TT.render(); } }, '날짜별 감독표'),
        h('button.chip' + (view === 'hours' ? '.on' : ''), { onclick: () => { view = 'hours'; TT.render(); } }, '교사별 시수표'),
        TT.dPlan(ds).plan ? h('button.chip' + (view === 'map' ? '.on' : ''), { onclick: () => { view = 'map'; TT.render(); } }, '배치도로 보기') : null),
      h('div.find-box', h('input#find-name', { placeholder: '이름으로 찾기', value: findName, oninput: (e) => { findName = e.target.value.trim(); applyFind(); }, oncompositionend: (e) => { findName = e.target.value.trim(); applyFind(); } }),
        h('small#find-count.muted', findName ? '' : '')));
    let body;
    if (view === 'sheet') {
      body = h('div.card',
        h('div.chips', days.map((d) => h('button.chip' + (d === viewDay ? '.on' : ''), { onclick: () => { viewDay = d; TT.render(); } }, c.slots.find((s) => s.dayKey === d).dayLabel))),
        h('p.muted', '감독 칸을 누르면 바꾸고, 이름을 다른 칸으로 끌어다 놓으면 두 교사를 맞바꿉니다. 진한 테두리는 직접 지정, 빨간 칸은 확인이 필요한 칸, 주황 칸은 연속·하루 제한을 넘긴 칸입니다.'),
        sheetDay(ds, c, viewDay));
    } else if (view === 'map' && TT.dPlan(ds).plan) {
      if (!c.slots.some((x) => x.key === viewSlot)) viewSlot = c.slots[0].key;
      body = h('div.card',
        h('div.slot-tabs', c.slots.map((x) => h('button.slot-tab' + (x.key === viewSlot ? '.on' : ''), { onclick: () => { viewSlot = x.key; TT.render(); } },
          h('span.st-title', `${x.dayLabel} ${x.period}`),
          h('span.st-sub', ds.grades.filter((g) => x.byGrade.has(g.id)).map((g) => `${g.grade}학년`).join(', '))))),
        h('p.muted', '방을 누르면 그 방의 감독을 바꿀 수 있습니다. 같은 번호의 자습·복도는 감독 1명이 함께 봅니다. 이름으로 찾으면 노란색, 확인이 필요한 방은 빨간 테두리입니다.'),
        mapView(ds, c, c.slots.find((x) => x.key === viewSlot)));
    } else {
      body = h('div.card', h('p.muted', '정·부·별(도 고사실)·자(습)·복(도). 감독 칸을 누르면 바꾸고, 빈칸을 누르면 그 교시를 감독 불가(×)로 표시합니다 (자동 배치를 다시 하면 반영).'), hoursTable(ds, c));
    }
    setTimeout(applyFind, 0);
    return h('div.stack', rulesCard(ds, c), top, tabs, body);
  }

  /* ---------- 5. 엑셀 출력 ---------- */
  const outSel = { sheets: true, hours: true, teacher: true };
  function renderExport(ds) {
    const c = calc(ds);
    const box = (k, label, desc) => h('label.check', h('input', { type: 'checkbox', checked: outSel[k], onchange: (e) => { outSel[k] = e.target.checked; TT.render(); } }), h('span', h('strong', label), h('small.muted', ' ' + desc)));
    return h('div.stack', h('div.card',
      h('h3', '엑셀로 내려받기'),
      h('label.field', h('span', '시험 이름'), h('input', { value: examTitle(ds), style: { width: '320px' }, onchange: (e) => up((s) => (s.title = e.target.value.trim())) })),
      h('div.stack',
        box('sheets', '날짜별 감독표', '하루에 시트 1개. 맨 위 칸에 이름을 넣으면 그 선생님 감독 칸이 칠해집니다.'),
        box('hours', '감독 시수표', '교사 × 교시 (정·부·자습·복도), 합계·조정·비고'),
        box('teacher', '교사별 감독 일정', '교사마다 한 줄: 날짜·교시·감독 종류·장소')),
      c.issues.length ? h('div.alert.warn', `확인할 것 ${c.issues.length}건이 있습니다 (미배정 등). 그래도 내려받을 수 있습니다.`) : null,
      h('button.btn.primary', {
        disabled: !c.duties.length || !(outSel.sheets || outSel.hours || outSel.teacher) ? true : null,
        onclick: async () => {
          try {
            const wb = TT.dBuildWorkbook(ds, root.ExcelJS, outSel);
            const buf = await wb.xlsx.writeBuffer();
            TT.download(`감독표_${examTitle(ds) || '시험'}.xlsx`.replace(/\s+/g, '_'), new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
          } catch (e) { console.error(e); TT.toast('엑셀을 만들지 못했습니다: ' + e.message, 'err'); }
        },
      }, '엑셀 내려받기')));
  }

  const ok = (b, text) => (b ? { kind: 'ok', text } : null);
  TT.registerStep({ mode: 'director', n: 2, title: '교사 명단', desc: '감독할 교사를 불러오고, 감독 제외·조정(이월·혜택)·별도 고사실 전담을 정합니다.', render: renderTeachers, status: (s) => ok(s.teachers.length, `${s.teachers.length}명`) });
  TT.registerStep({ mode: 'director', n: 1, title: '학년 배치 불러오기', desc: '학년 담당이 저장한 프로젝트를 불러와 교시별 시험실·자습실을 모읍니다.', render: renderGrades, status: (s) => ok(s.grades.length, s.grades.map((g) => g.grade).join('·') + '학년') });
  TT.registerStep({ mode: 'director', n: 3, title: '감독 구역', desc: '자습실 몇 개를 한 명이 볼지, 복도 감독을 어떻게 나눌지 정합니다.', render: renderZones, status: () => null });
  TT.registerStep({
    mode: 'director', n: 4, title: '감독 배치', desc: '감독을 자동으로 고르게 배치하고, 칸을 눌러 바꿉니다.', render: renderAssign,
    status: (s) => {
      if (!s.grades.length || !s.teachers.length) return null;
      const c = calc(s);
      return c.issues.length ? { kind: 'warn', text: `확인 ${c.issues.length}건` } : { kind: 'ok', text: '배치 완료' };
    },
  });
  TT.registerStep({ mode: 'director', n: 5, title: '엑셀 출력', desc: '날짜별 감독표·감독 시수표·교사별 일정을 엑셀로 내려받습니다.', render: renderExport, status: () => null });
})(window);
