/* 감독 배치 (평가 총괄) — 계산 부분 (화면과 무관, tests/director_tests.js 로 검증)
 *
 * 학년 담당이 저장한 프로젝트(.json)를 학년마다 불러와 교시별 배치(시험실·편의반·자습실)를 다시 계산하고,
 * 교시마다 감독 자리를 만든 뒤 교사에게 공평하게 나눈다.
 *
 *   감독 자리(duty)
 *     시험실  : 정감독(main) 1 + 부감독(sub) 1
 *     편의반  : 감독 1 (main) — 편의반 학생이 시험·자습 모두 그 방에 있으므로 교시마다. 전담 교사(teacher.fixed = 방 이름)가 있으면 그 교사
 *     자습실  : 이웃한 자습실 최대 waitMax개를 1명(wait)   — 직접 묶기/나누기 가능 (dstate.groups)
 *     복도    : 시험실 hallSize개마다 1명(hall)           — 직접 묶기/나누기·없음 가능 (dstate.groups)
 *     배치도가 있으면 다른 층의 방끼리는 묶지 않음
 *   자동 배치: 감독 횟수(정·부·자습·복도 모두 1회, + 조정값)가 적은 교사부터,
 *             같으면 그 종류(정/부/자습/복도)를 덜 한 교사, 그날 덜 한 교사, 바로 앞 교시에 쉰 교사 순
 *   직접 지정(dstate.manual)이 자동(dstate.auto)보다 먼저
 */
(function (root) {
  const TT = (root.TT = root.TT || {});

  TT.DUTY_TYPES = { main: '정', sub: '부', wait: '자습', hall: '복도' };
  /** 감독 자리 d가 학년 gid의 방 rid를 맡는지 (여러 학년이 함께 쓰는 별도 고사실 포함) */
  TT.dCovers = (d, gid, rid) => (d.gradeId === gid && d.rooms.includes(rid)) || !!d.also?.some((a) => a.gradeId === gid && a.roomId === rid);
  /** 시수 표시용 종류: 별도 고사실 감독은 정·부와 따로 '별도' */
  TT.DUTY_KINDS = { main: '정', sub: '부', conv: '별도', wait: '자습', hall: '복도' };
  TT.dKind = (d) => (d.conv ? 'conv' : d.type);
  /** 감독 자리 이름 (예: '정', '별도(정)') */
  TT.dDutyName = (d) => (d.conv ? `별도 고사실${d.type === 'sub' ? '(부)' : ''}` : TT.DUTY_TYPES[d.type]);

  TT.dDefault = () => ({
    kind: 'director',
    version: 1,
    step: 1,
    title: '',
    teachers: [], // { id, name, note, exclude, adjust, max, fixed }
    grades: [], // { id, grade, fileName, project }
    off: {}, // 교사id → { 교시key: true } : 감독할 수 없는 교시
    groups: {}, // '교시key|학년id|wait|hall' → [[고사실id...]...] : 직접 묶은 자습·복도 구역
    auto: {}, // 감독key → 교사id : 자동 배치 결과
    manual: {}, // 감독key → 교사id : 직접 지정
    settings: { waitMax: 3, hallSize: 5, entryMin: 20 },
    rules: {
      homeroomAvoid: [], // 담임 교사가 되도록 감독하지 않을 교시 이름 (예: ['1교시'])
      mixed: {}, // '교시key|학년id' → true : 정·부 감독을 반드시 남녀로
      consecMax: 0, // 연속 감독 최대 교시 수 (0 = 제한 없음, 1 = 연속 금지, 2 = 3연속 금지)
      dayMax: null, // 하루 감독 최대 횟수 (null = 제한 없음)
      convStaff: {}, // 별도 고사실 이름(띄어쓰기 없이) → 감독 인원 1|2 (없으면 전담 교사 수, 최대 2)
    },
    seed: 1,
    floorPlan: null, // { fileName, floors } : 평가 총괄이 올린 교실 배치도 (없으면 학년 담당이 올린 것)
    planLinks: {}, // 학년id → { 고사실id: 배치도 칸 key | '-' } : 직접 연결
  });

  TT.dMigrate = (s) => {
    const d = TT.dDefault();
    for (const k of Object.keys(d)) if (s[k] === undefined) s[k] = d[k];
    s.settings = { ...d.settings, ...(s.settings || {}) };
    s.rules = { ...d.rules, ...(s.rules || {}) };
    for (const t of s.teachers) { if (t.gender === undefined) t.gender = ''; if (t.homeroom === undefined) t.homeroom = false; }
    for (const g of s.grades) if (g.project) TT.migrate(g.project);
    return s;
  };

  /* ---------- 교사 명단 읽기 (시수표 엑셀: '이름' 열, '기타/비고' 열) ---------- */
  TT.dParseTeachers = function (u8, XLSX) {
    XLSX = XLSX || root.XLSX;
    const wb = XLSX.read(u8, { type: 'array' });
    let best = null;
    for (const name of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: false, defval: '' });
      for (let r = 0; r < Math.min(rows.length, 15); r++) {
        const row = rows[r].map((v) => String(v).replace(/\s+/g, ''));
        const nc = row.findIndex((v) => v === '이름' || v === '성명' || v === '교사명');
        if (nc < 0) continue;
        const noteCol = row.findIndex((v) => /기타|비고/.test(v));
        const genderCol = row.findIndex((v) => /^성별$/.test(v));
        const hrCol = row.findIndex((v) => /^(담임|담임여부|담임반|학급)$/.test(v));
        const exCol = row.findIndex((v) => /^(감독)?제외(여부)?$/.test(v));
        const maxCol = row.findIndex((v) => /^최대/.test(v));
        const adjCol = row.findIndex((v) => /^조정/.test(v));
        const fixCol = row.findIndex((v) => /별도|전담/.test(v));
        const list = [];
        const seen = new Set();
        for (const rr of rows.slice(r + 1)) {
          const nm = String(rr[nc] || '').trim();
          if (!nm || /^\d+$/.test(nm) || /합계|계$/.test(nm) || seen.has(nm)) continue;
          seen.add(nm);
          const note = noteCol >= 0 ? String(rr[noteCol] || '').trim() : '';
          const gv = genderCol >= 0 ? String(rr[genderCol] || '').trim() : '';
          const hv = hrCol >= 0 ? String(rr[hrCol] || '').trim() : '';
          const cellOf = (c) => (c >= 0 ? String(rr[c] || '').trim() : '');
          const yes = (v) => !!v && !/^(x|n|no|아니오|아니요|-|0|false)$/i.test(v);
          const item = {
            name: nm, note,
            gender: /^(남|남자|M|male)$/i.test(gv) ? '남' : /^(여|여자|F|female)$/i.test(gv) ? '여' : '',
            homeroom: hrCol >= 0 ? yes(hv) : /담임/.test(note),
          };
          // 열이 있을 때만 (없으면 지금 설정 그대로)
          if (hrCol >= 0) item.homeroomCol = true;
          if (exCol >= 0) item.exclude = yes(cellOf(exCol));
          if (maxCol >= 0) { const v = cellOf(maxCol).replace(/[^\d]/g, ''); item.max = v === '' ? null : +v; }
          if (adjCol >= 0) { const v = parseInt(cellOf(adjCol).replace(/[^\d+-]/g, ''), 10); item.adjust = Number.isFinite(v) ? v : 0; }
          if (fixCol >= 0) item.fixed = cellOf(fixCol).replace(/^-$/, '');
          list.push(item);
        }
        if (!best || list.length >= best.list.length) best = { sheet: name, list };
        break;
      }
    }
    if (!best || !best.list.length) throw new Error("교사 명단을 찾지 못했습니다. '이름' 열이 있는 엑셀 파일인지 확인하세요.");
    return best;
  };

  TT.dNewTeacher = (name, note = '', extra = {}) => ({
    id: TT.uid('t'), name, note, exclude: !!extra.exclude, adjust: +extra.adjust || 0, max: extra.max ?? null, fixed: extra.fixed || '',
    gender: extra.gender || '', homeroom: !!extra.homeroom,
  });
  /** 다시 불러온 명단 값으로 기존 교사 설정 덮기 (엑셀에 그 열이 있을 때만) */
  TT.dMergeTeacher = (t, x) => {
    const o = { ...t, note: x.note || t.note, gender: x.gender || t.gender, homeroom: x.homeroom || t.homeroom };
    for (const k of ['exclude', 'max', 'adjust', 'fixed']) if (x[k] !== undefined) o[k] = x[k];
    if (x.homeroomCol) o.homeroom = x.homeroom;
    return o;
  };

  /* ---------- 배치 조건 ---------- */
  /** 이 감독 자리가 '남녀 정·부' 조건인지 */
  TT.dMixed = (ds, d) => (d.type === 'main' || d.type === 'sub') && !d.conv && !!ds.rules.mixed[`${d.slotKey}|${d.gradeId}`];
  /** 같은 시험실의 짝 (정 ↔ 부) */
  TT.dPartnerKey = (d) => (d.type === 'main' ? d.key.replace('|main|', '|sub|') : d.key.replace('|sub|', '|main|'));
  /** 별도 고사실 전담 교사 (감독 제외가 아닌) */
  TT.dConvTeachers = (ds, roomName) => ds.teachers.filter((t) => !t.exclude && t.fixed && norm(t.fixed) === norm(roomName));
  /** 별도 고사실 감독 인원: 직접 정한 값, 없으면 전담 교사 수 (1~2) */
  TT.dConvStaff = (ds, roomName) => {
    const v = ds.rules.convStaff?.[norm(roomName)];
    if (v === 1 || v === 2) return v;
    return Math.min(2, Math.max(1, TT.dConvTeachers(ds, roomName).length));
  };
  /** 편의반 과목 표시 (시험이 없는 학생은 '자습') */
  TT.dConvSubj = (x) => [...new Set(x.students.map((q) => (q.subject ? TT.shortName(q.subject) : '자습')))].join(', ');
  /** 연속·하루 제한을 따르지 않아도 되는 교사 (별도 고사실 전담) */
  const ruleFree = (t) => !!t.fixed;
  /** 담임 교사가 피할 교시인지 */
  TT.dAvoidHR = (ds, t, slotKey) => !!t.homeroom && ds.rules.homeroomAvoid.includes(slotKey.split('|').pop());

  /* ---------- 학년 프로젝트 → 교시별 배치 ---------- */
  const placeCache = new WeakMap();
  TT.dPlacement = (project) => {
    if (!placeCache.has(project)) {
      const idx = TT.index(project);
      placeCache.set(project, { idx, pl: TT.placeAll(project, idx), links: TT.planLinks(project) });
    }
    return placeCache.get(project);
  };

  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  /** 학년 프로젝트의 교시 → 공통 교시 key ('2026-12-10|1교시' / 날짜가 없으면 '1일차|1교시') */
  function slotInfo(project, sl) {
    const di = project.days.findIndex((d) => d.id === sl.dayId);
    const day = project.days[di];
    const pi = project.periods.findIndex((p) => p.id === sl.periodId);
    const p = project.periods[pi];
    const dayKey = day.date || `${di + 1}일차`;
    let dayLabel = `${di + 1}일차`;
    if (day.date) {
      const dt = new Date(day.date + 'T00:00:00');
      dayLabel = `${dt.getMonth() + 1}/${dt.getDate()}(${WEEK[dt.getDay()]})`;
    }
    return { key: `${dayKey}|${p.name}`, dayKey, dayLabel, period: p.name, time: p.time || '', pi };
  }

  /** 전체 교시 목록 (날짜·교시순) : { key, dayKey, dayLabel, period, time, byGrade: Map 학년id → 배치 교시 } */
  TT.dSlots = (ds) => {
    const map = new Map();
    for (const g of ds.grades) {
      const { pl } = TT.dPlacement(g.project);
      for (const sl of pl.slots) {
        const info = slotInfo(g.project, sl);
        if (!map.has(info.key)) map.set(info.key, { ...info, byGrade: new Map() });
        const x = map.get(info.key);
        if (!x.time && info.time) x.time = info.time;
        x.byGrade.set(g.id, sl);
      }
    }
    const days = [...new Set([...map.values()].map((x) => x.dayKey))].sort();
    const dayNo = new Map(days.map((d, i) => [d, i + 1]));
    return [...map.values()]
      .map((x) => ({ ...x, dayNo: dayNo.get(x.dayKey) }))
      .sort((a, b) => a.dayNo - b.dayNo || a.pi - b.pi || a.period.localeCompare(b.period));
  };

  /** n개를 최대 m개씩 고르게 나누기: 5개·3 → [3,2], 4개·3 → [2,2] */
  function chunk(list, m) {
    if (!list.length) return [];
    if (!m || m < 1) return [list];
    const k = Math.ceil(list.length / m);
    const out = [];
    let i = 0;
    for (let g = 0; g < k; g++) {
      const size = Math.floor(list.length / k) + (g < list.length % k ? 1 : 0);
      out.push(list.slice(i, i + size));
      i += size;
    }
    return out;
  }

  /** 자동 구역: 순서대로, 이웃이 아니면(다른 층·다른 줄) 끊고, 최대 m개씩 */
  function autoGroups(rooms, m, near) {
    const runs = [];
    rooms.forEach((r, i) => {
      if (!i || !near(rooms[i - 1].id, r.id)) runs.push([]);
      runs[runs.length - 1].push(r.id);
    });
    return runs.flatMap((run) => chunk(run, m));
  }

  TT.dGroupKey = (slotKey, gradeId, kind) => `${slotKey}|${gradeId}|${kind}`;

  /* ---------- 교실 배치도 ---------- */
  /** 쓸 배치도: 평가 총괄이 올린 것, 없으면 처음 학년 중 배치도를 올린 학년의 것 */
  TT.dPlan = (ds) => {
    if (ds.floorPlan?.floors?.length) return { plan: ds.floorPlan, from: null };
    const g = ds.grades.find((x) => x.project.floorPlan?.floors?.length);
    return g ? { plan: g.project.floorPlan, from: g } : { plan: null, from: null };
  };
  const linkCache = new WeakMap();
  /** 학년 고사실id → { floor, cell, manual } (배치도와 연결된 방만) */
  TT.dLinks = (ds, g) => {
    const { plan, from } = TT.dPlan(ds);
    if (!plan) return new Map();
    const manual = ds.planLinks[g.id] || (from === g ? g.project.planLinks : null) || {};
    const sig = JSON.stringify(manual);
    const hit = linkCache.get(g.project);
    if (hit && hit.plan === plan && hit.sig === sig) return hit.links;
    const links = TT.planLinks({ floorPlan: plan, rooms: g.project.rooms, meta: g.project.meta, planLinks: manual });
    linkCache.set(g.project, { plan, sig, links });
    return links;
  };
  /** 배치도 위치 순서 (층 → 위→아래 → 왼→오른쪽). 연결 안 된 방은 뒤로 */
  function planOrder(ds, g) {
    const { plan } = TT.dPlan(ds);
    const links = TT.dLinks(ds, g);
    const fi = new Map((plan?.floors || []).map((f, i) => [f.id, i]));
    const order = new Map(g.project.rooms.map((r, i) => [r.id, i]));
    return (a, b) => {
      const la = links.get(a.id), lb = links.get(b.id);
      if (la && lb) return fi.get(la.floor.id) - fi.get(lb.floor.id) || la.cell.r - lb.cell.r || la.cell.c - lb.cell.c;
      if (la || lb) return la ? -1 : 1;
      return order.get(a.id) - order.get(b.id);
    };
  }

  /** 자습·복도 구역: 직접 정한 묶음이 지금 방들과 맞으면 그대로, 아니면 자동
   *  (자습실은 모든 방이 들어 있어야 함, 복도는 일부 방만 넣어도 됨 = 나머지는 복도 감독 없음) */
  TT.dGroups = (ds, slotKey, g, sl, kind) => {
    const links = TT.dLinks(ds, g);
    const rooms = sl.rooms.filter((x) => (kind === 'wait' ? x.kind === 'wait' : x.kind === 'exam')).map((x) => x.room)
      .sort(planOrder(ds, g));
    const ids = new Set(rooms.map((r) => r.id));
    const saved = ds.groups[TT.dGroupKey(slotKey, g.id, kind)];
    if (saved) {
      const flat = saved.flat();
      const known = flat.every((id) => ids.has(id)) && new Set(flat).size === flat.length;
      const ok = known && (kind === 'hall' || flat.length === ids.size);
      if (ok) return { groups: saved.filter((x) => x.length), manual: true, rooms };
    }
    const m = kind === 'wait' ? ds.settings.waitMax : ds.settings.hallSize;
    if (kind === 'hall' && !(m > 0)) return { groups: [], manual: false, rooms };
    // 이웃: 배치도에서 같은 층이고 같은 줄(세로 위치가 겹침). 배치도에 없는 방끼리는 목록 순서대로 이웃
    const near = (a, b) => {
      const la = links.get(a), lb = links.get(b);
      if (!la || !lb) return !la && !lb;
      return la.floor.id === lb.floor.id && la.cell.r < lb.cell.r + lb.cell.rs && lb.cell.r < la.cell.r + la.cell.rs;
    };
    return { groups: autoGroups(rooms, m, near), manual: false, rooms };
  };

  /** 모든 감독 자리 */
  TT.dDuties = (ds, slots = TT.dSlots(ds)) => {
    const out = [];
    for (const s of slots) {
      const convSeen = new Map(); // 같은 교시 같은 이름의 별도 고사실(여러 학년 학생이 함께) → 감독 하나
      for (const g of ds.grades) {
        const sl = s.byGrade.get(g.id);
        if (!sl) continue;
        const roomName = new Map(g.project.rooms.map((r) => [r.id, r.name]));
        const base = { slotKey: s.key, dayKey: s.dayKey, gradeId: g.id };
        const order = new Map(g.project.rooms.map((r, i) => [r.id, i]));
        const used = sl.rooms.filter((x) => x.kind === 'exam' || x.kind === 'conv').sort((a, b) => order.get(a.room.id) - order.get(b.room.id));
        for (const x of used) {
          const conv = x.kind === 'conv';
          if (conv && convSeen.has(norm(x.room.name))) {
            convSeen.get(norm(x.room.name)).forEach((d) => d.also.push({ gradeId: g.id, roomId: x.room.id }));
            continue;
          }
          const made = [{ ...base, key: `${s.key}|${g.id}|main|${x.room.id}`, type: 'main', rooms: [x.room.id], label: x.room.name, conv }];
          if (!conv || TT.dConvStaff(ds, x.room.name) >= 2) made.push({ ...base, key: `${s.key}|${g.id}|sub|${x.room.id}`, type: 'sub', rooms: [x.room.id], label: x.room.name, conv });
          if (conv) { made.forEach((d) => (d.also = [])); convSeen.set(norm(x.room.name), made); }
          out.push(...made);
        }
        for (const kind of ['wait', 'hall']) {
          for (const grp of TT.dGroups(ds, s.key, g, sl, kind).groups) {
            out.push({ ...base, key: `${s.key}|${g.id}|${kind}|${grp[0]}`, type: kind, rooms: grp, label: grp.map((id) => roomName.get(id)).join('·') });
          }
        }
      }
    }
    return out;
  };

  function rng(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const convName = (ds, d) => {
    const g = ds.grades.find((x) => x.id === d.gradeId);
    return g?.project.rooms.find((r) => r.id === d.rooms[0])?.name || '';
  };
  const norm = (s) => String(s || '').replace(/\s+/g, '');

  /** 자동 배치 → { 감독key: 교사id } (직접 지정한 자리는 빼고) */
  TT.dAutoAssign = (ds, duties = TT.dDuties(ds)) => {
    const slots = [...new Set(duties.map((d) => d.slotKey))];
    const all = TT.dSlots(ds);
    const slotIndex = new Map(all.map((s, i) => [s.key, i]));
    const prevOf = new Map(all.map((s, i) => [s.key, i > 0 && all[i - 1].dayKey === s.dayKey ? all[i - 1].key : null]));
    const nextOf = new Map(all.map((s, i) => [s.key, i < all.length - 1 && all[i + 1].dayKey === s.dayKey ? all[i + 1].key : null]));
    const consecMax = +ds.rules.consecMax || 0;
    const dayMax = ds.rules.dayMax == null || ds.rules.dayMax === '' ? 0 : +ds.rules.dayMax;
    slots.sort((a, b) => slotIndex.get(a) - slotIndex.get(b));
    const teachers = ds.teachers.filter((t) => !t.exclude);
    const rnd = rng(ds.seed || 1);
    const tie = new Map(teachers.map((t) => [t.id, rnd()]));
    const total = new Map(teachers.map((t) => [t.id, +t.adjust || 0]));
    const done = new Map(teachers.map((t) => [t.id, 0])); // 이번 시험 감독 수 (최대 횟수 비교)
    const convDone = new Map(teachers.map((t) => [t.id, 0])); // 별도 고사실 감독 수 (전담 교사끼리 번갈아)
    const byType = new Map(teachers.map((t) => [t.id, { main: 0, sub: 0, wait: 0, hall: 0 }]));
    const byDay = new Map(teachers.map((t) => [t.id, {}]));
    const busy = new Map(); // 교시key → Set(교사id)
    const add = (tid, d) => {
      if (!total.has(tid)) return;
      total.set(tid, total.get(tid) + 1);
      done.set(tid, done.get(tid) + 1);
      if (d.conv) convDone.set(tid, convDone.get(tid) + 1);
      byType.get(tid)[d.type]++;
      const day = byDay.get(tid);
      day[d.dayKey] = (day[d.dayKey] || 0) + 1;
      if (!busy.has(d.slotKey)) busy.set(d.slotKey, new Set());
      busy.get(d.slotKey).add(tid);
    };
    const valid = new Set(ds.teachers.map((t) => t.id));
    for (const d of duties) if (ds.manual[d.key] && valid.has(ds.manual[d.key])) add(ds.manual[d.key], d);

    const out = {};
    // 종류별 비율: 교사마다 (그 종류 횟수 − 비율 × 총 횟수)가 작은 쪽을 먼저 → 정·부·자습·복도가 고르게 섞임
    const ratio = {};
    for (const k of Object.keys(TT.DUTY_TYPES)) ratio[k] = duties.filter((d) => d.type === k).length / Math.max(1, duties.length);
    const lack = (tid, type) => byType.get(tid)[type] - ratio[type] * (done.get(tid) + 1);
    const TYPE_ORDER = { main: 0, sub: 1, wait: 2, hall: 3 };
    for (const sk of slots) {
      // 전담 편의반 먼저, 나머지는 정·부·자습·복도를 번갈아 (한 종류가 먼저 몰리지 않게)
      const rest = duties.filter((d) => d.slotKey === sk && ds.manual[d.key] !== '-' && !(ds.manual[d.key] && valid.has(ds.manual[d.key])));
      const seq = {};
      const list = rest.map((d) => ({ d, n: (seq[d.type] = (seq[d.type] || 0) + 1) }))
        .sort((a, b) => (b.d.conv ? 1 : 0) - (a.d.conv ? 1 : 0) || a.n - b.n || TYPE_ORDER[a.d.type] - TYPE_ORDER[b.d.type])
        .map((x) => x.d);
      const prevKey = prevOf.get(sk);
      const can = (t) => !(ds.off[t.id] || {})[sk] && !(busy.get(sk) || new Set()).has(t.id) && (t.max == null || t.max === '' || done.get(t.id) < +t.max);
      for (const d of list) {
        let pick = null;
        const mixed = TT.dMixed(ds, d);
        let need = null; // 남녀 조건: 짝이 이미 정해졌으면 반대 성별
        if (mixed) {
          const pk = TT.dPartnerKey(d);
          const ptid = out[pk] || (valid.has(ds.manual[pk]) ? ds.manual[pk] : null);
          const pg = ptid ? ds.teachers.find((t) => t.id === ptid)?.gender : '';
          need = pg === '남' ? '여' : pg === '여' ? '남' : ptid ? null : 'any';
        }
        // 연속·하루 제한을 넘기는 정도 (0이면 괜찮음)
        const isBusy = (k, tid) => !!k && !!busy.get(k)?.has(tid);
        const over = (t) => {
          if (ruleFree(t)) return 0;
          let v = 0;
          if (dayMax && (byDay.get(t.id)[d.dayKey] || 0) + 1 > dayMax) v += 2;
          if (consecMax) {
            let run = 1;
            for (let k = prevKey; isBusy(k, t.id); k = prevOf.get(k)) run++;
            for (let k = nextOf.get(sk); isBusy(k, t.id); k = nextOf.get(k)) run++;
            if (run > consecMax) v += 1;
          }
          return v;
        };
        if (d.conv) {
          // 전담 교사 중 (2명이면) 덜 한 교사, 연속을 피해서
          const nm = norm(convName(ds, d));
          const fx = teachers.filter((t) => t.fixed && norm(t.fixed) === nm && can(t));
          const run = (t) => (prevKey && busy.get(prevKey)?.has(t.id) ? 1 : 0);
          fx.sort((a, b) => convDone.get(a.id) - convDone.get(b.id) || (consecMax ? run(a) - run(b) : 0) || done.get(a.id) - done.get(b.id) || tie.get(a.id) - tie.get(b.id));
          pick = fx[0] || null;
        }
        if (!pick) {
          let cands = teachers.filter(can);
          if (need) {
            const ok = cands.filter((t) => (need === 'any' ? !!t.gender : t.gender === need));
            if (ok.length) cands = ok;
          }
          const avoid = (t) => (TT.dAvoidHR(ds, t, sk) ? 1 : 0);
          const prevBusy = (t) => (prevKey && busy.get(prevKey)?.has(t.id) ? 1 : 0);
          const ov = new Map(cands.map((t) => [t.id, over(t)]));
          cands.sort((a, b) => ov.get(a.id) - ov.get(b.id)
            || avoid(a) - avoid(b)
            || total.get(a.id) - total.get(b.id)
            || lack(a.id, d.type) - lack(b.id, d.type)
            || (byDay.get(a.id)[d.dayKey] || 0) - (byDay.get(b.id)[d.dayKey] || 0)
            || prevBusy(a) - prevBusy(b)
            || tie.get(a.id) - tie.get(b.id));
          pick = cands[0] || null;
        }
        if (pick) { out[d.key] = pick.id; add(pick.id, d); }
      }
    }
    return out;
  };

  /** 지금 배정 (직접 > 자동) + 확인할 것 */
  TT.dResolve = (ds, duties = TT.dDuties(ds)) => {
    const valid = new Map(ds.teachers.map((t) => [t.id, t]));
    const assign = new Map();
    for (const d of duties) {
      const m = ds.manual[d.key];
      const a = ds.auto[d.key];
      if (m === '-') { assign.set(d.key, { tid: null, manual: true }); continue; } // 직접 비움
      const tid = m && valid.has(m) ? m : a && valid.has(a) ? a : null;
      assign.set(d.key, { tid, manual: !!(m && valid.has(m)) });
    }
    const issues = [];
    const seen = new Map();
    for (const d of duties) {
      const { tid } = assign.get(d.key);
      if (!tid) { if (ds.manual[d.key] !== '-') issues.push({ key: d.key, kind: 'empty', text: '감독 미배정' }); continue; }
      const t = valid.get(tid);
      const k = d.slotKey + '|' + tid;
      if (seen.has(k)) issues.push({ key: d.key, kind: 'double', text: `${t.name}: 같은 교시에 감독 두 곳` });
      seen.set(k, d.key);
      if (t.exclude) issues.push({ key: d.key, kind: 'exclude', text: `${t.name}: 감독 제외 교사` });
      if ((ds.off[tid] || {})[d.slotKey]) issues.push({ key: d.key, kind: 'off', text: `${t.name}: 감독할 수 없는 교시` });
      if (d.type === 'sub' && TT.dMixed(ds, d)) {
        const m = assign.get(TT.dPartnerKey(d))?.tid;
        const mt = m && valid.get(m);
        if (mt && (!mt.gender || !t.gender)) issues.push({ key: d.key, kind: 'gender', text: `${d.label}: 남녀 정·부 감독 — 성별을 모르는 교사 (${[mt, t].filter((x) => !x.gender).map((x) => x.name).join(', ')})` });
        else if (mt && mt.gender === t.gender) issues.push({ key: d.key, kind: 'gender', text: `${d.label}: 남녀 정·부 감독이어야 하는데 정·부가 모두 ${t.gender}교사 (${mt.name}, ${t.name})` });
      }
    }
    // 연속·하루 제한 (조건과 다른 곳: kind 'rule')
    const consecMax = +ds.rules.consecMax || 0;
    const dayMax = ds.rules.dayMax == null || ds.rules.dayMax === '' ? 0 : +ds.rules.dayMax;
    if (consecMax || dayMax) {
      const all = TT.dSlots(ds);
      const pos = new Map(all.map((x, i) => [x.key, i]));
      const label = new Map(all.map((x) => [x.key, `${x.dayLabel} ${x.period}`]));
      const mine = new Map(); // 교사id → [감독...]
      for (const d of duties) {
        const tid = assign.get(d.key).tid;
        if (!tid) continue;
        if (!mine.has(tid)) mine.set(tid, []);
        mine.get(tid).push(d);
      }
      for (const [tid, list] of mine) {
        const t = valid.get(tid);
        if (ruleFree(t)) continue;
        const byDay = new Map();
        list.forEach((d) => { if (!byDay.has(d.dayKey)) byDay.set(d.dayKey, []); byDay.get(d.dayKey).push(d); });
        for (const [, ds_] of byDay) {
          ds_.sort((a, b) => pos.get(a.slotKey) - pos.get(b.slotKey));
          const day = label.get(ds_[0].slotKey).split(' ')[0];
          if (dayMax && ds_.length > dayMax) issues.push({ key: ds_[ds_.length - 1].key, kind: 'rule', tid, text: `${t.name}: ${day} 감독 ${ds_.length}회 (하루 최대 ${dayMax}회)` });
          if (consecMax) {
            let run = [ds_[0]];
            const flush = () => { if (run.length > consecMax) issues.push({ key: run[run.length - 1].key, kind: 'rule', tid, text: `${t.name}: ${day} ${run.map((x) => label.get(x.slotKey).split(' ')[1]).join('·')} 연속 감독` }); };
            for (let i = 1; i < ds_.length; i++) {
              if (pos.get(ds_[i].slotKey) === pos.get(ds_[i - 1].slotKey) + 1) run.push(ds_[i]);
              else { flush(); run = [ds_[i]]; }
            }
            flush();
          }
        }
      }
    }
    return { assign, issues };
  };

  /** 교사별 집계: { 교사id: { main, sub, wait, hall, total(+조정 제외), bySlot: { 교시key: duty } } } */
  TT.dStats = (ds, duties, assign) => {
    const st = new Map(ds.teachers.map((t) => [t.id, { main: 0, sub: 0, conv: 0, wait: 0, hall: 0, total: 0, bySlot: {} }]));
    for (const d of duties) {
      const tid = assign.get(d.key)?.tid;
      if (!tid || !st.has(tid)) continue;
      const x = st.get(tid);
      x[TT.dKind(d)]++;
      x.total++;
      (x.bySlot[d.slotKey] = x.bySlot[d.slotKey] || []).push(d);
    }
    return st;
  };

  /** 방 하나의 '실제 응시 학반' 표시: 학생들의 반 (예: '3반', '3·4반', '7개 반') */
  TT.dRoomClasses = (g, x) => {
    const { idx } = TT.dPlacement(g.project);
    const cls = [...new Set(x.students.map((s) => idx.studentById.get(s.id)?.cls).filter((c) => c != null))].sort((a, b) => a - b);
    if (!cls.length) return '';
    return cls.length <= 3 ? cls.join('·') + '반' : `${cls.length}개 반`;
  };
})(typeof window !== 'undefined' ? window : globalThis);
