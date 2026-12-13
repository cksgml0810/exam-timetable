/* 감독 배치(평가 총괄) 검증:  node tests/director_tests.js  — 만든 가상 데이터로 실행 */
const XLSX = require('../app/vendor/xlsx.full.min.js');
global.XLSX = XLSX;
for (const f of ['parse', 'state', 'conflict', 'stats', 'autoplan', 'placement', 'floorplan']) require(`../app/js/core/${f}.js`);
require('../app/js/director/core.js');
require('../app/js/director/export.js');
const ExcelJS = require('../app/vendor/exceljs.min.js');
const TT = globalThis.TT;

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? '✓' : '✗'} ${name}` + (ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
};

/** 가상 학년: classes개 반 × 30명, 1~3반만 물리 선택 */
function gradeProject(grade, classes, schedule) {
  const rows = [['학년도', '학기', '학년', '편제명', '개설과목(학점)', '개설강의실', '계열/학년/학과', '반', '번호', '성명']];
  for (let c = 1; c <= classes; c++) for (let n = 1; n <= 30; n++) {
    rows.push(['2027', '1', grade, '보통', '문학(4)', `${c}(${grade}학년 ${c}반)`, '', c, n, `학생${c}-${n}`]);
    if (c <= 3) rows.push(['2027', '1', grade, '보통', '물리학Ⅰ(3)', `${c}(${grade}학년 ${c}반)`, '', c, n, `학생${c}-${n}`]);
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 's');
  const st = TT.defaultState();
  TT.applyImport(st, TT.parseWorkbook(new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })), XLSX), 'fake.xlsx');
  st.meta.grade = grade;
  st.rooms.forEach((r) => (r.cap = 35));
  st.days = [{ id: 'd1', date: '2027-07-01' }, { id: 'd2', date: '2027-07-02' }];
  st.evalSubjects = { '문학(4)': true, '물리학Ⅰ(3)': true };
  st.schedule = schedule;
  return JSON.parse(JSON.stringify(st));
}

const g1 = gradeProject('1', 6, { 'd1|p1': ['문학(4)'], 'd2|p1': ['물리학Ⅰ(3)'] });
const g2 = gradeProject('2', 9, { 'd1|p1': ['물리학Ⅰ(3)'], 'd1|p2': ['문학(4)'] });
const ds = TT.dMigrate(TT.dDefault());
ds.grades = [{ id: 'ga', grade: '1', project: g1 }, { id: 'gb', grade: '2', project: g2 }];
TT.dMigrate(ds);
ds.teachers = Array.from({ length: 40 }, (_, i) => TT.dNewTeacher('교사' + i));

/* ---- 교시 합치기 ---- */
const slots = TT.dSlots(ds);
eq('날짜·교시가 같은 학년 시험은 한 교시로', slots.map((s) => [s.dayNo, s.period, [...s.byGrade.keys()].join(',')]),
  [[1, '1교시', 'ga,gb'], [1, '2교시', 'gb'], [2, '1교시', 'ga']]);

/* ---- 감독 자리 ---- */
let duties = TT.dDuties(ds, slots);
const count = (slot, grade, type) => duties.filter((d) => d.slotKey === slot.key && d.gradeId === grade && d.type === type).length;
const s1 = slots[0];
eq('1학년 문학: 시험실 6개 → 정 6, 부 6', [count(s1, 'ga', 'main'), count(s1, 'ga', 'sub')], [6, 6]);
eq('1학년 문학: 복도 6실 / 5개씩 → 2명 (3+3)', duties.filter((d) => d.slotKey === s1.key && d.gradeId === 'ga' && d.type === 'hall').map((d) => d.rooms.length), [3, 3]);
eq('1학년 문학: 자습 없음', count(s1, 'ga', 'wait'), 0);
const examN = s1.byGrade.get('gb').rooms.filter((x) => x.kind === 'exam').length;
const waitN = s1.byGrade.get('gb').rooms.filter((x) => x.kind === 'wait').length;
eq('2학년 물리: 시험실 + 자습실 = 9개 방', examN + waitN, 9);
eq('2학년 물리: 자습 감독은 방 3개까지 한 명', duties.filter((d) => d.slotKey === s1.key && d.gradeId === 'gb' && d.type === 'wait').every((d) => d.rooms.length <= 3), true);
eq('2학년 물리: 자습 감독 수 = ceil(자습실/3)', count(s1, 'gb', 'wait'), Math.ceil(waitN / 3));

/* ---- 구역 직접 나누기 ---- */
const gb = ds.grades[1];
const waitRooms = TT.dGroups(ds, s1.key, gb, s1.byGrade.get('gb'), 'wait').rooms.map((r) => r.id);
ds.groups[TT.dGroupKey(s1.key, 'gb', 'wait')] = waitRooms.map((id) => [id]);
duties = TT.dDuties(ds);
eq('자습실 방마다 1명으로 바꾸기', count(s1, 'gb', 'wait'), waitN);
ds.groups[TT.dGroupKey(s1.key, 'gb', 'wait')] = [waitRooms.slice(1)];
eq('방 목록이 맞지 않는 저장값은 무시(자동으로)', TT.dGroups(ds, s1.key, gb, s1.byGrade.get('gb'), 'wait').manual, false);
delete ds.groups[TT.dGroupKey(s1.key, 'gb', 'wait')];
ds.settings.hallSize = 0;
eq('복도 감독 0 → 복도 없음', TT.dDuties(ds).filter((d) => d.type === 'hall').length, 0);
ds.settings.hallSize = 5;
duties = TT.dDuties(ds);

/* ---- 복도 감독 일부만 ---- */
const hallKey = TT.dGroupKey(s1.key, 'gb', 'hall');
ds.groups[hallKey] = [];
eq('복도 감독 없음(빈 구역)은 그대로 지킴', TT.dDuties(ds).filter((d) => d.slotKey === s1.key && d.gradeId === 'gb' && d.type === 'hall').length, 0);
const examIds = s1.byGrade.get('gb').rooms.filter((x) => x.kind === 'exam').map((x) => x.room.id);
ds.groups[hallKey] = [[examIds[0]]];
eq('복도 감독은 일부 시험실만 넣어도 됨', TT.dDuties(ds).filter((d) => d.slotKey === s1.key && d.gradeId === 'gb' && d.type === 'hall').map((d) => d.rooms), [[examIds[0]]]);
delete ds.groups[hallKey];

/* ---- 교실 배치도: 층이 다르면 묶지 않고, 배치도 위치 순서로 묶음 ---- */
const cell = (r, c, text, i) => ({ key: `f${i}:${r}-${c}`, r, c, rs: 1, cs: 1, text });
const floor = (i, name, names) => ({ id: 'f' + i, name, rows: 1, cols: names.length, colW: names.map(() => 1), rowH: [1], cells: names.map((t, c) => cell(0, c, t, i)) });
// 3층: 2-4 2-3 2-2 2-1 (오른쪽→왼쪽 번호), 2층: 2-5 ~ 2-9
ds.floorPlan = { fileName: 'plan.hwpx', floors: [floor(0, '3층', ['2-4', '2-3', '2-2', '2-1']), floor(1, '2층', ['2-5', '2-6', '2-7', '2-8', '2-9'])] };
eq('배치도 자동 연결 (2학년 9개 방)', TT.dLinks(ds, gb).size, 9);
const s2 = TT.dSlots(ds).find((x) => x.key === s1.key);
const waitG = TT.dGroups(ds, s2.key, gb, s2.byGrade.get('gb'), 'wait');
const nameOfId = (id) => g2.rooms.find((r) => r.id === id).name;
const floorOfName = (n) => (['2-1', '2-2', '2-3', '2-4'].includes(n) ? 3 : 2);
eq('자습 구역은 층을 넘지 않음', waitG.groups.every((grp) => new Set(grp.map((id) => floorOfName(nameOfId(id)))).size === 1), true);
const planSeq = ['2-4', '2-3', '2-2', '2-1', '2-5', '2-6', '2-7', '2-8', '2-9'];
eq('배치도 위치 순서(층 → 왼쪽부터)', waitG.rooms.map((r) => r.name), planSeq.filter((n) => waitG.rooms.some((r) => r.name === n)));
ds.planLinks = { gb: { [g2.rooms.find((r) => r.name === '2-9').id]: '-' } };
eq('직접 "배치도에 없음"으로 지정', TT.dLinks(ds, gb).size, 8);
ds.floorPlan = null; ds.planLinks = {};
duties = TT.dDuties(ds);

/* ---- 자동 배치 ---- */
ds.auto = TT.dAutoAssign(ds, duties);
let r = TT.dResolve(ds, duties);
eq('모든 자리 배정, 문제 없음', [r.issues.length, duties.every((d) => r.assign.get(d.key)?.tid)], [0, true]);
const busy = new Map();
let double = 0;
for (const d of duties) {
  const k = d.slotKey + '|' + r.assign.get(d.key).tid;
  if (busy.has(k)) double++;
  busy.set(k, 1);
}
eq('한 교시에 한 사람이 두 자리 맡지 않음', double, 0);
let st = TT.dStats(ds, duties, r.assign);
const totals = ds.teachers.map((t) => st.get(t.id).total);
eq(`총 감독 횟수 차이 ≤ 1 (${duties.length}자리 / 40명)`, Math.max(...totals) - Math.min(...totals) <= 1, true);
const mains = ds.teachers.map((t) => st.get(t.id).main);
eq('정감독 횟수 차이 ≤ 1', Math.max(...mains) - Math.min(...mains) <= 1, true);
eq('같은 seed → 같은 결과', JSON.stringify(TT.dAutoAssign(ds, duties)), JSON.stringify(ds.auto));

/* ---- 제외·불가·최대·조정 ---- */
const [t0, t1, t2, t3] = ds.teachers;
t0.exclude = true;
ds.off[t1.id] = Object.fromEntries(slots.map((s) => [s.key, true]));
t2.max = 1;
t3.adjust = 5;
ds.auto = TT.dAutoAssign(ds, duties);
r = TT.dResolve(ds, duties);
st = TT.dStats(ds, duties, r.assign);
eq('감독 제외 교사 0회', st.get(t0.id).total, 0);
eq('모든 교시 불가 교사 0회', st.get(t1.id).total, 0);
eq('최대 1회 교사', st.get(t2.id).total <= 1, true);
eq('조정 +5 교사는 덜 받음', st.get(t3.id).total <= Math.min(...ds.teachers.slice(4).map((t) => st.get(t.id).total)), true);

/* ---- 직접 지정 ---- */
const d0 = duties[0];
ds.manual[d0.key] = t0.id;
r = TT.dResolve(ds, duties);
eq('직접 지정이 자동보다 먼저', r.assign.get(d0.key), { tid: t0.id, manual: true });
eq('제외 교사를 직접 지정하면 확인 표시', r.issues.some((i) => i.key === d0.key && i.kind === 'exclude'), true);
const d1 = duties.find((d) => d.slotKey === d0.slotKey && d.key !== d0.key);
ds.manual[d1.key] = t0.id;
eq('같은 교시 두 자리면 겹침 표시', TT.dResolve(ds, duties).issues.some((i) => i.kind === 'double'), true);
ds.manual = {};
ds.auto = TT.dAutoAssign(ds, duties);

/* ---- 별도 고사실 전담 ---- */
g1.rooms.push({ id: 'cv', name: '보건실', type: 'convenience', cls: null, cap: 5 });
g1.special = { [g1.data.students[0].id]: true };
g1.schedule = { ...g1.schedule };
TT.dPlacement(g1); // 캐시 갱신 확인용
const g1b = JSON.parse(JSON.stringify(g1));
ds.grades[0].project = g1b;
ds.teachers[10].fixed = ' 보건 실 ';
duties = TT.dDuties(ds);
const conv = duties.filter((d) => d.conv);
eq('별도 고사실은 정감독만', [conv.length > 0, duties.some((d) => d.type === 'sub' && d.rooms.includes('cv'))], [true, false]);
ds.auto = TT.dAutoAssign(ds, duties);
r = TT.dResolve(ds, duties);
eq('별도 고사실은 전담 교사에게 (띄어쓰기 무시)', conv.map((d) => r.assign.get(d.key).tid === ds.teachers[10].id), conv.map(() => true));
eq('별도 고사실은 시험·자습 교시 모두 감독 자리 (전담 교사가 계속)', conv.length, TT.dSlots(ds).filter((x) => x.byGrade.has(ds.grades[0].id)).length);
// 전담 2명: 자동이면 정·부 둘 다
ds.teachers[11].fixed = '보건실';
duties = TT.dDuties(ds);
let convD = duties.filter((d) => d.conv);
eq('전담 2명 → 별도 고사실 정·부 2자리', [convD.filter((d) => d.type === 'main').length, convD.filter((d) => d.type === 'sub').length], [conv.length, conv.length]);
ds.auto = TT.dAutoAssign(ds, duties);
r = TT.dResolve(ds, duties);
eq('전담 2명이 정·부 함께', convD.every((d) => [ds.teachers[10].id, ds.teachers[11].id].includes(r.assign.get(d.key).tid)) && r.issues.filter((i) => i.kind === 'double').length, 0);
// 감독 1명으로 정하면 두 전담 교사가 번갈아
ds.rules.convStaff = { 보건실: 1 };
duties = TT.dDuties(ds);
convD = duties.filter((d) => d.conv);
ds.auto = TT.dAutoAssign(ds, duties);
r = TT.dResolve(ds, duties);
const byFx = [10, 11].map((k) => convD.filter((d) => r.assign.get(d.key).tid === ds.teachers[k].id).length);
eq('감독 1명 + 전담 2명 → 정감독만, 번갈아 고르게', [convD.every((d) => d.type === 'main'), byFx[0] + byFx[1] === convD.length, Math.abs(byFx[0] - byFx[1]) <= 1], [true, true, true]);
ds.rules.convStaff = {};
ds.teachers[11].fixed = '';
// 여러 학년이 같은 이름의 별도 고사실을 쓰면 감독은 하나
{
  const g2b = JSON.parse(JSON.stringify(ds.grades[1].project));
  g2b.rooms.push({ id: 'cv2', name: '보건 실', type: 'convenience', cls: null, cap: 5 });
  g2b.special = { [g2b.data.students[0].id]: true };
  const keep = ds.grades[1].project;
  ds.grades[1].project = g2b;
  const D = TT.dDuties(ds);
  const shared = TT.dSlots(ds).filter((x) => x.byGrade.has('ga') && x.byGrade.has('gb'));
  const cv = D.filter((d) => d.conv && shared.some((x) => x.key === d.slotKey));
  eq('두 학년이 함께 쓰는 별도 고사실 → 교시마다 감독 1자리', cv.length, shared.length);
  eq('함께 쓰는 학년도 그 자리로 찾음', cv.every((d) => TT.dCovers(d, 'gb', 'cv2') && TT.dCovers(d, 'ga', 'cv')), true);
  ds.grades[1].project = keep;
}

/* ---- 배치 조건: 담임은 1교시 되도록 빼기 ---- */
ds.teachers.forEach((t, i) => { t.exclude = false; t.max = null; t.adjust = 0; t.homeroom = i % 2 === 0; t.gender = i % 3 === 0 ? '여' : '남'; });
ds.off = {};
ds.rules.homeroomAvoid = ['1교시'];
duties = TT.dDuties(ds);
ds.auto = TT.dAutoAssign(ds, duties);
r = TT.dResolve(ds, duties);
const tById = new Map(ds.teachers.map((t) => [t.id, t]));
const nonHr = ds.teachers.filter((t) => !t.homeroom).length;
const hrCheck = slots.filter((x) => x.period === '1교시').map((x) => {
  const list = duties.filter((d) => d.slotKey === x.key && !d.conv); // 별도 고사실 전담은 담임이어도 그대로
  return [list.filter((d) => tById.get(r.assign.get(d.key).tid).homeroom).length, Math.max(0, list.length - nonHr)];
});
eq(`1교시: 담임은 비담임(${nonHr}명)으로 모자랄 때만 (담임 수, 꼭 필요한 수)`, hrCheck.map((x) => x[0]), hrCheck.map((x) => x[1]));
st = TT.dStats(ds, duties, r.assign);
const tot = ds.teachers.map((t) => st.get(t.id).total);
eq('담임 조건이 있어도 총 횟수 차이 ≤ 1', Math.max(...tot) - Math.min(...tot) <= 1, true);
ds.rules.homeroomAvoid = [];

/* ---- 배치 조건: 남녀 정·부 감독 ---- */
const mixSlot = slots[0];
ds.rules.mixed = { [`${mixSlot.key}|ga`]: true, [`${mixSlot.key}|gb`]: true };
ds.auto = TT.dAutoAssign(ds, duties);
r = TT.dResolve(ds, duties);
const pairs = duties.filter((d) => d.slotKey === mixSlot.key && d.type === 'main' && !d.conv);
const gOf = (k) => tById.get(r.assign.get(k).tid).gender;
eq(`남녀 정·부 (${pairs.length}개 시험실 모두)`, pairs.every((d) => gOf(d.key) !== gOf(TT.dPartnerKey(d))), true);
eq('남녀 조건 문제 없음', r.issues.filter((i) => i.kind === 'gender').length, 0);
const others = duties.filter((d) => d.slotKey !== mixSlot.key && d.type === 'main' && !d.conv);
eq('조건 없는 교시는 같은 성별도 가능 (정·부 모두 남자인 방이 있음)', others.some((d) => gOf(d.key) === '남' && gOf(TT.dPartnerKey(d)) === '남'), true);
const pd = pairs[0];
const busyNow = new Set(duties.filter((d) => d.slotKey === mixSlot.key).map((d) => r.assign.get(d.key).tid));
ds.manual[TT.dPartnerKey(pd)] = ds.teachers.find((t) => t.gender === gOf(pd.key) && !busyNow.has(t.id)).id;
eq('직접 같은 성별로 바꾸면 확인 표시', TT.dResolve(ds, duties).issues.some((i) => i.kind === 'gender'), true);
ds.manual = {};
ds.rules.mixed = {};
ds.teachers[0].exclude = true;
ds.auto = TT.dAutoAssign(ds, duties);
r = TT.dResolve(ds, duties);

/* ---- 연속·하루 제한 ---- */
{
  const save = JSON.stringify({ rules: ds.rules, teachers: ds.teachers, manual: ds.manual, off: ds.off });
  ds.teachers.forEach((t) => { t.exclude = false; t.max = null; t.adjust = 0; t.homeroom = false; t.fixed = ''; });
  ds.rules.homeroomAvoid = []; ds.rules.mixed = {}; ds.manual = {}; ds.off = {};
  const D = TT.dDuties(ds);
  const day1 = slots.filter((x) => x.dayNo === 1).map((x) => x.key);
  const n1 = D.filter((d) => day1.includes(d.slotKey)).length;
  const runIssues = () => TT.dResolve(ds, D).issues.filter((i) => i.kind === 'rule');
  ds.rules.consecMax = 1;
  ds.auto = TT.dAutoAssign(ds, D);
  const need = Math.max(0, n1 - ds.teachers.length); // 1일차 두 교시를 다 하는 교사는 이만큼 어쩔 수 없음
  eq('연속 감독 피하기: 어쩔 수 없는 만큼만 연속', runIssues().length, need);
  ds.rules.consecMax = 0; ds.rules.dayMax = 1;
  ds.auto = TT.dAutoAssign(ds, D);
  eq('하루 최대 1회: 어쩔 수 없는 만큼만 넘김', runIssues().length, need);
  ds.teachers = ds.teachers.concat(Array.from({ length: 40 }, (_, i) => TT.dNewTeacher('보충' + i)));
  ds.auto = TT.dAutoAssign(ds, D);
  eq('교사가 넉넉하면 하루 최대 1회 지킴', runIssues().length, 0);
  // 편의반(별도 고사실) 전담 교사는 연속·하루 제한 예외
  ds.teachers[0].fixed = '보건실';
  const tf = ds.teachers[0].id;
  ds.manual = { [D.filter((d) => d.slotKey === day1[0])[0].key]: tf, [D.filter((d) => d.slotKey === day1[1])[0].key]: tf };
  eq('편의반 전담 교사는 연속·하루 제한 경고 없음', runIssues().filter((i) => i.tid === tf).length, 0);
  ds.teachers[0].fixed = ''; ds.manual = {};
  // 직접 바꾸면 경고
  const two = D.filter((d) => d.slotKey === day1[0]).slice(0, 1).concat(D.filter((d) => d.slotKey === day1[1]).slice(0, 1));
  const t0 = ds.teachers[0].id;
  ds.manual = { [two[0].key]: t0, [two[1].key]: t0 };
  const iss = runIssues().filter((i) => i.tid === t0);
  eq('직접 넣어 하루 2회가 되면 경고', iss.length === 1 && /하루 최대 1회/.test(iss[0].text), true);
  // '-' = 직접 비움: 자동 배치가 채우지 않고 미배정 경고도 없음
  ds.manual = { [two[0].key]: '-' };
  ds.auto = TT.dAutoAssign(ds, D);
  const rr = TT.dResolve(ds, D);
  eq('직접 비운 자리는 비어 있고 경고 없음', [rr.assign.get(two[0].key).tid, rr.assign.get(two[0].key).manual, rr.issues.some((i) => i.key === two[0].key)], [null, true, false]);
  const back = JSON.parse(save);
  ds.rules = back.rules; ds.teachers = back.teachers; ds.manual = back.manual; ds.off = back.off;
  ds.auto = TT.dAutoAssign(ds);
}

/* ---- 명단 엑셀: 성별·담임 열 ---- */
{
  const wbT = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbT, XLSX.utils.aoa_to_sheet([['순번', '이름', '성별', '담임', '비고'], [1, '가교사', '남', '1-3', ''], [2, '나교사', '여', '', '강사'], [3, '다교사', 'F', 'O', '']]), 's');
  const res = TT.dParseTeachers(new Uint8Array(XLSX.write(wbT, { type: 'buffer', bookType: 'xlsx' })), XLSX);
  eq('명단의 성별·담임 열 읽기', res.list.map((x) => [x.name, x.gender, x.homeroom]), [['가교사', '남', true], ['나교사', '여', false], ['다교사', '여', true]]);
  const wbN = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wbN, XLSX.utils.aoa_to_sheet([['이름', '기타 사항'], ['라교사', '2학년 담임'], ['마교사', '평가본부']]), 's');
  eq('담임 열이 없으면 비고의 "담임"으로', TT.dParseTeachers(new Uint8Array(XLSX.write(wbN, { type: 'buffer', bookType: 'xlsx' })), XLSX).list.map((x) => x.homeroom), [true, false]);
}

/* ---- 엑셀 ---- */
ds.title = '2027학년도 1학기 기말고사';
const wb = TT.dBuildWorkbook(ds, ExcelJS);
eq('시트: 날짜별 감독표 + 시수표 + 교사별 일정', wb.worksheets.map((w) => w.name), ['1일차 7.1(목)', '2일차 7.2(금)', '감독 시수표', '교사별 감독 일정']);
const ws = wb.worksheets[0];
eq('감독표 제목', ws.getCell(1, 1).value, '2027학년도 1학기 기말고사 1일차 감독표');
const cells = [];
ws.eachRow((row) => row.eachCell((c) => cells.push(String(c.value ?? ''))));
eq('감독표에 정·부·복도 줄', ['정', '부', '복도'].every((x) => cells.includes(x)), true);
const day1 = duties.filter((d) => d.dayKey === slots[0].dayKey);
const nm = new Map(ds.teachers.map((t) => [t.id, t.name]));
const placedNames = day1.map((d) => nm.get(r.assign.get(d.key).tid));
eq('1일차 감독 이름이 모두 감독표에', placedNames.every((n) => cells.includes(n)), true);
eq('이름 칸 조건부 서식', ws.conditionalFormattings?.length || ws._conditionalFormattings?.length || 0, 1);
const hs = wb.getWorksheet('감독 시수표');
let sumRow = null;
hs.eachRow((row, i) => { if (row.getCell(2).value === '합계') sumRow = i; });
eq('시수표: 교사 수 + 머리글 4줄 + 합계', sumRow, 4 + ds.teachers.length + 1);
const totalCol = hs.getRow(4).values.indexOf('합');
const teacherTotal = (i) => hs.getCell(5 + i, totalCol).value.result || 0;
st = TT.dStats(ds, duties, r.assign);
eq('시수표 합계 = 계산 결과', ds.teachers.map((_, i) => teacherTotal(i)), ds.teachers.map((t) => st.get(t.id).total));
const ts = wb.getWorksheet('교사별 감독 일정');
eq('교사별 일정: 제외 교사(0회)는 빠짐', ts.rowCount, 2 + ds.teachers.length - 1);

/* ---- 교사 명단 양식: 내려받기 → 채우기 → 다시 올리기 ---- */
const tplDs = TT.dDefault();
tplDs.teachers = [TT.dNewTeacher('가교사', '국어', { gender: '남', homeroom: true }), TT.dNewTeacher('나교사', '', { gender: '여' })];
tplDs.teachers[1].max = 4; tplDs.teachers[1].fixed = '보건실'; tplDs.teachers[0].adjust = -1;
const tpl = TT.dTeacherTemplate(tplDs, ExcelJS, ['보건실']);
eq('양식 시트', tpl.worksheets.map((w) => w.name), ['교사명단', '작성 방법']);
eq('양식 머리글', tpl.worksheets[0].getRow(1).values.slice(1), TT.TEACHER_COLS);
eq('양식 성별 칸 목록 고르기', tpl.worksheets[0].dataValidations.model['C2:C' + (tpl.worksheets[0].rowCount)]?.formulae, ['"남,여"']);
const tws = tpl.worksheets[0];
tws.getCell(4, 2).value = '다교사'; tws.getCell(4, 3).value = '여'; tws.getCell(4, 5).value = 'O';

wb.xlsx.writeBuffer().then(async (buf) => {
  eq('엑셀 파일 만들기', buf.byteLength > 5000, true);
  const back = TT.dParseTeachers(new Uint8Array(await tpl.xlsx.writeBuffer()), XLSX);
  eq('양식 다시 읽기: 시트·인원', [back.sheet, back.list.length], ['교사명단', 3]);
  eq('양식 다시 읽기: 값', back.list.map((x) => [x.name, x.gender, x.homeroom, x.exclude, x.max, x.adjust, x.fixed]),
    [['가교사', '남', true, false, null, -1, ''], ['나교사', '여', false, false, 4, 0, '보건실'], ['다교사', '여', false, true, null, 0, '']]);
  const merged = TT.dMergeTeacher({ ...tplDs.teachers[0], homeroom: true, max: 3 }, { ...back.list[0], homeroom: false, max: null });
  eq('다시 올리면 엑셀 값으로 (담임 해제·최대 지움)', [merged.homeroom, merged.max], [false, null]);
  console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과');
  process.exit(fails ? 1 : 0);
});
