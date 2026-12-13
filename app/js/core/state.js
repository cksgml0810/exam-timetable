/* 프로젝트 상태 · 파생 색인 · 저장
 *
 * 모든 작업 내용은 state 하나에 담기며, 브라우저(localStorage)에 자동 저장되고
 * '프로젝트 저장'으로 .json 파일로 내보내 다른 컴퓨터에서 이어서 열 수 있다.
 */
(function (root) {
  const TT = (root.TT = root.TT || {});
  const STORAGE_KEY = 'tt.project.v1';
  const VERSION = 1;

  let seq = Date.now() % 100000;
  TT.uid = (p) => p + (seq++).toString(36);

  TT.ROOM_TYPES = {
    class: '학급 교실',
    special: '특별실',
    convenience: '편의반',
    study: '자습실',
  };

  TT.DEFAULT_NOTICE = [
    '★ 위 시간표에는 응시하는 과목의 고사실과 좌석 번호가 적혀 있습니다.',
    '★ 해당 고사실을 꼭 확인하여 모든 소지품을 가지고 이동합니다.',
    '★ 시험이 없는 교시에는 지정된 자습실에서 출석 확인 후 조용히 자습합니다.',
    '★ 시험 시작 5분 전까지 입실합니다.',
  ].join('\n');

  TT.defaultState = () => ({
    version: VERSION,
    step: 1,
    meta: { year: '', semester: '', grade: '', examName: '중간고사' },
    data: null, // { fileName, importedAt, rowCount, students, sections }
    excluded: {}, // 학번 → true : 시험 미응시(제외)
    special: {}, // 학번 → true : 편의반 대상
    convRoom: {}, // 학번 → 편의반 고사실id : 7단계에서 직접 옮긴 편의반 학생 (없으면 자동)
    extraClasses: [], // 데이터에 없지만 추가한 반 번호
    days: [1, 2, 3, 4].map((n) => ({ id: 'd' + n, date: '' })),
    periods: [
      { id: 'p1', name: '1교시', time: '08:50~09:40' },
      { id: 'p2', name: '2교시', time: '10:10~11:00' },
      { id: 'p3', name: '3교시', time: '11:30~12:20' },
    ],
    off: {}, // 'dayId|periodId' → true : 그 날 쓰지 않는 교시
    rooms: [],
    evalSubjects: {}, // 과목명 → true
    schedule: {}, // 'dayId|periodId' → [과목명...]
    seatCols: 5, // 좌석배치: 5열
    seatRows: 7, //          × 열마다 7석 (= 35석)
    planRules: { maxPerDay: 2, minPerDay: 1, mode: 'all' }, // 자동 배치 목표
    locked: {}, // 과목명 → true : 자동 배치 때 움직이지 않음(🔒)
    placement: {}, // 'dayId|periodId' → { 분반id: 고사실id } : 수동 지정
    splits: {}, // 'dayId|periodId' → { 분반id: { roomId, count } } : 분반 일부(학번 뒤쪽 count명)를 다른 방으로
    roomMode: 'cluster', // 시험실: 'cluster' 한 묶음으로 모으기 | 'own' 분반을 자기 반 교실에
    clusterAt: 'front', // 묶음 위치: 'front' 앞 번호부터 | 'best' 분반 교실이 가장 많이 들어가는 위치
    roomRoles: {}, // 'dayId|periodId' → { 고사실id: 'exam'|'wait'|'off' } : 방 용도 직접 지정
    waitMode: 'even', // 자습 배치: 'even' 학번순 고르게 | 'fewest' 자습실 수 최소 | 'own' 자기 반 교실 우선
    crossSeat: false, // 교차 배치: 반 단위 분반은 자기 반 교실에서 시험 보지 않음 (부정행위 방지)
    crossMap: {}, // 반 → 고사실id : 교차 배치에서 직접 정한 교실 (없으면 한 칸씩 밀기)
    waitCounts: {}, // 'dayId|periodId' → { 고사실id: 인원 } : 자습실 인원 직접 지정 (0 = 사용 안 함)
    seatMode: 'id', // 좌석: 'id' 학번순 | 'random' 무작위
    seatSeed: 1,
    studentNotice: TT.DEFAULT_NOTICE, // 학생별 시간표 아래 공통 안내 문구 (빈칸이면 넣지 않음)
    roomNotice: '', // 고사실 시간표 아래 공통 안내 문구 (빈칸이면 넣지 않음)
    floorPlan: null, // 교실 배치도 { fileName, floors } : 3단계에서 한글(.hwpx) 파일로 불러옴
    planLinks: {}, // 고사실id → 배치도 칸 key ('-' = 배치도에 없음) : 이름이 달라 직접 연결한 방
    fixed: null, // { at, sig } : 평가 총괄이 1~6단계를 확정(잠금). 학년 담당은 7단계부터 작업
    unfixedAt: null, // 확정을 풀었던 때 (평가 총괄 확인용)
  });

  /* ---------- 기초 정보 공통 · 확정 ---------- */
  /** 학년끼리 같은 기초 정보: 학년도·학기·고사명·시험 일자·교시 */
  TT.basicsOf = (st) => ({ year: st.meta.year, semester: st.meta.semester, examName: st.meta.examName, days: st.days, periods: st.periods, off: st.off });
  TT.applyBasics = (st, b) => {
    const c = JSON.parse(JSON.stringify(b));
    Object.assign(st.meta, { year: c.year, semester: c.semester, examName: c.examName });
    st.days = c.days;
    st.periods = c.periods;
    st.off = c.off || {};
    const days = new Set(st.days.map((d) => d.id));
    const periods = new Set(st.periods.map((p) => p.id));
    for (const k of Object.keys(st.schedule)) {
      const [d, p] = k.split('|');
      if (!days.has(d) || !periods.has(p)) delete st.schedule[k];
    }
    return st;
  };
  /** 확정 표시: 1~6단계 내용(일자·교시·평가 과목·시간표)의 지문 */
  TT.fixSig = (st) => {
    const text = JSON.stringify([st.days, st.periods, st.off, Object.keys(st.evalSubjects).filter((k) => st.evalSubjects[k]).sort(), st.schedule]);
    let h = 0;
    for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  };

  TT.slotKey = (dayId, periodId) => dayId + '|' + periodId;

  /** 과목명에서 학점 표시 제거: '미적분Ⅰ(4)' → '미적분Ⅰ' */
  TT.shortName = (s) => String(s).replace(/\(\d+\)$/, '');

  /* ---------- 날짜 표시 ---------- */
  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  TT.dayLabel = (state, dayId, opts = {}) => {
    const i = state.days.findIndex((d) => d.id === dayId);
    const d = state.days[i];
    const base = `${i + 1}일차`;
    if (!d || !d.date) return base;
    const dt = new Date(d.date + 'T00:00:00');
    const md = `${dt.getMonth() + 1}/${dt.getDate()}(${WEEK[dt.getDay()]})`;
    return opts.short ? md : `${base} · ${md}`;
  };

  /* ---------- 반 목록 ---------- */
  TT.classList = (state) => {
    const set = new Set(state.extraClasses);
    if (state.data) state.data.students.forEach((s) => set.add(s.cls));
    return [...set].sort((a, b) => a - b);
  };

  /* ---------- 파생 색인 (데이터·제외 학생이 바뀔 때만 다시 계산) ---------- */
  let memo = { key: null, value: null };
  TT.index = (state) => {
    if (!state.data) return null;
    const key = state.data.importedAt + '|' + Object.keys(state.excluded).filter((k) => state.excluded[k]).sort().join(',');
    if (memo.key === key) return memo.value;

    const all = state.data.students;
    const active = all.filter((s) => !state.excluded[s.id]);
    const activeSet = new Set(active.map((s) => s.id));
    const studentById = new Map(all.map((s) => [s.id, s]));

    const subjects = [];
    const subjectByName = new Map();
    const studentSubjects = new Map(active.map((s) => [s.id, []]));
    const studentSection = new Map(); // 학번|과목 → section

    for (const sec of state.data.sections) {
      let subj = subjectByName.get(sec.subject);
      if (!subj) {
        subj = { name: sec.subject, group: sec.group, sections: [], members: new Set() };
        subjectByName.set(sec.subject, subj);
        subjects.push(subj);
      }
      const members = sec.members.filter((id) => activeSet.has(id));
      subj.sections.push({ ...sec, activeMembers: members });
      for (const id of members) {
        if (!subj.members.has(id)) studentSubjects.get(id).push(sec.subject);
        subj.members.add(id);
        studentSection.set(id + '|' + sec.subject, sec);
      }
    }
    subjects.forEach((s) => (s.count = s.members.size));

    const value = { all, active, studentById, subjects, subjectByName, studentSubjects, studentSection };
    memo = { key, value };
    return value;
  };

  /** 데이터 가져온 직후 기본값 채우기 */
  TT.applyImport = (state, parsed, fileName) => {
    state.data = {
      fileName,
      importedAt: new Date().toISOString(),
      rowCount: parsed.rowCount,
      students: parsed.students,
      sections: parsed.sections,
    };
    state.meta.year = state.meta.year || parsed.meta.year;
    state.meta.semester = state.meta.semester || parsed.meta.semester;
    state.meta.grade = state.meta.grade || parsed.meta.grade;
    state.excluded = {};
    state.special = {};
    state.convRoom = {};
    state.evalSubjects = {};
    state.schedule = {};
    if (!state.rooms.length) state.rooms = TT.defaultRooms(state);
  };

  TT.defaultRooms = (state) => {
    const g = state.meta.grade || '';
    return TT.classList(state).map((c) => ({
      id: TT.uid('r'),
      name: g ? `${g}-${c}` : `${c}반`,
      type: 'class',
      cls: c,
      cap: 35,
    }));
  };

  /* ---------- 저장소: 학년마다 따로 (tt.project.v1.g1 / g2 / g3) ---------- */
  TT.GRADES = ['1', '2', '3'];
  const keyOf = (g) => `${STORAGE_KEY}.g${g}`;
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { localStorage.setItem(k, v); },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* 무시 */ } },
  };
  const COMMON_KEY = 'tt.common.v1';
  const common = () => { try { return JSON.parse(ls.get(COMMON_KEY) || 'null'); } catch (e) { return null; } };
  const fresh = (g) => {
    const st = TT.defaultState();
    const c = common();
    if (c) TT.applyBasics(st, c);
    st.meta.grade = g;
    return st;
  };
  const readGrade = (g) => {
    try { const raw = ls.get(keyOf(g)); return raw ? TT.migrate(JSON.parse(raw)) : null; } catch (e) { return null; }
  };
  const listeners = new Set();
  const store = {
    grade: '1',
    state: TT.defaultState(),
    savedAt: null,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    notify() { listeners.forEach((fn) => fn(store.state)); },
    /** mutator(state)로 상태를 바꾸고 저장 + 다시 그리기 */
    update(mutator) {
      const before = JSON.stringify(TT.basicsOf(store.state));
      mutator(store.state);
      store.persist();
      if (!store.state.fixed && JSON.stringify(TT.basicsOf(store.state)) !== before) store.syncBasics();
      store.notify();
    },
    /** 기초 정보를 다른 학년(확정하지 않은 학년)에도 똑같이 */
    syncBasics() {
      const b = TT.basicsOf(store.state);
      try { ls.set(COMMON_KEY, JSON.stringify(b)); } catch (e) { /* 무시 */ }
      for (const g of TT.GRADES) {
        if (g === store.grade) continue;
        const st = readGrade(g);
        if (!st || st.fixed) continue;
        TT.applyBasics(st, b);
        try { ls.set(keyOf(g), JSON.stringify(st)); } catch (e) { console.warn(e); }
      }
    },
    /** 다른 학년 작업 고치기 (지금 학년이면 update와 같음) */
    patchGrade(g, mutator) {
      if (g === store.grade) return store.update(mutator);
      const st = readGrade(g);
      if (!st) return;
      mutator(st);
      ls.set(keyOf(g), JSON.stringify(st));
      store.notify();
    },
    persist() {
      try {
        ls.set(keyOf(store.grade), JSON.stringify(store.state));
        store.savedAt = new Date();
      } catch (e) {
        console.warn('자동 저장 실패', e);
      }
    },
    /** 다른 학년 작업 읽기 (없으면 null) */
    peek(g) { return g === store.grade ? store.state : readGrade(g); },
    load() {
      // 예전(학년 구분 없던) 작업은 그 학년 칸으로 옮김
      const legacy = ls.get(STORAGE_KEY);
      if (legacy) {
        try {
          const st = JSON.parse(legacy);
          const g = TT.GRADES.includes(String(st.meta?.grade)) ? String(st.meta.grade) : '1';
          if (!ls.get(keyOf(g))) { ls.set(keyOf(g), legacy); ls.set('tt.grade', g); }
          ls.del(STORAGE_KEY);
        } catch (e) { console.warn(e); }
      }
      const g = ls.get('tt.grade');
      store.grade = TT.GRADES.includes(g) ? g : '1';
      store.state = readGrade(store.grade) || fresh(store.grade);
      store.state.meta.grade = store.state.meta.grade || store.grade;
      return store.state;
    },
    /** 학년 바꾸기: 지금 학년 저장 → 그 학년 작업 불러오기 */
    switchGrade(g) {
      if (g === store.grade) return;
      store.persist();
      store.grade = g;
      try { ls.set('tt.grade', g); } catch (e) { /* 무시 */ }
      store.state = readGrade(g) || fresh(g);
      store.notify();
    },
    replace(next) {
      store.state = TT.migrate(next);
      store.state.meta.grade = store.grade;
      store.persist();
      store.notify();
    },
    reset() { store.replace(fresh(store.grade)); },
    toJSON() { return JSON.stringify(store.state, null, 1); },
  };
  TT.store = store;

  /** 예전 버전 저장본에 빠진 항목 채우기 */
  TT.migrate = (s) => {
    const d = TT.defaultState();
    if (s.seatRows === undefined) s.seatCols = d.seatCols; // 예전 기본값(6열) → 5열×7석
    for (const k of Object.keys(d)) if (s[k] === undefined) s[k] = d[k];
    s.version = VERSION;
    return s;
  };
})(typeof window !== 'undefined' ? window : globalThis);
