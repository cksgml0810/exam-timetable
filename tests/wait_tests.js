/* 자습실 배치(자습실 수 줄이기·인원 직접 지정) 검증:  node tests/wait_tests.js  — 만든 가상 데이터로 실행 */
const XLSX = require('../app/vendor/xlsx.full.min.js');
global.XLSX = XLSX;
for (const f of ['parse', 'state', 'conflict', 'stats', 'autoplan', 'placement']) require(`../app/js/core/${f}.js`);
const TT = globalThis.TT;

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? '✓' : '✗'} ${name}` + (ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
};

// 가상 학생: 10개 반 × 30명. 1교시 물리(1~3반만 응시) → 7개 반 210명 자습
const rows = [['학년도', '학기', '학년', '편제명', '개설과목(학점)', '개설강의실', '계열/학년/학과', '반', '번호', '성명']];
for (let c = 1; c <= 10; c++) for (let n = 1; n <= 30; n++) {
  rows.push(['2027', '1', '2', '보통', '문학(4)', `${c}(2학년 ${c}반)`, '', c, n, `학생${c}-${n}`]);
  if (c <= 3) rows.push(['2027', '1', '2', '보통', '물리학Ⅰ(3)', `${c}(2학년 ${c}반)`, '', c, n, `학생${c}-${n}`]);
}
const wb = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 's');
const parsed = TT.parseWorkbook(new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })), XLSX);
const st = TT.defaultState();
TT.applyImport(st, parsed, 'fake.xlsx');
st.rooms.forEach((r) => (r.cap = 35));
st.evalSubjects = { '문학(4)': true, '물리학Ⅰ(3)': true };
st.schedule = { 'd1|p1': ['물리학Ⅰ(3)'] };
const idx = TT.index(st);
const key = 'd1|p1';
const waitRooms = (sl) => sl.rooms.filter((x) => x.kind === 'wait');
const total = (sl) => waitRooms(sl).reduce((t, x) => t + x.students.length, 0);

let sl = TT.placeSlot(st, idx, key);
eq('자습 학생 수', sl.waiting, 210);
eq('기본(고르게): 남는 방 7개 모두 자습실', waitRooms(sl).length, 7);
eq('자습실 후보 7개', sl.waitRoomIds.length, 7);

st.waitMode = 'fewest';
sl = TT.placeSlot(st, idx, key);
eq('자습실 수 최소: 210명 / 정원 35 → 6개', waitRooms(sl).length, 6);
eq('자습실 수 최소: 모두 배치', total(sl), 210);
eq('자습실 수 최소: 정원 초과 없음', sl.errors.length, 0);
eq('자습실 수 최소: 쓰지 않는 방은 비어 있음', sl.rooms.filter((x) => x.kind === 'empty').length, 1);

st.waitMode = 'even';
const ids = sl.waitRoomIds;
st.waitCounts = { [key]: { [ids[0]]: 70, [ids[1]]: 0 } };
sl = TT.placeSlot(st, idx, key);
const cnt = (id) => sl.rooms.find((x) => x.room.id === id).students.length;
eq('직접 지정: 첫 방 70명', cnt(ids[0]), 70);
eq('직접 지정: 0명 방은 사용 안 함', sl.rooms.find((x) => x.room.id === ids[1]).kind, 'empty');
eq('직접 지정: 나머지 140명은 지정 안 한 5개 방에 고르게', ids.slice(2).map(cnt), [28, 28, 28, 28, 28]);
eq('직접 지정: 정원 넘으면 오류 표시', sl.errors.some((e) => e.roomId === ids[0]), true);

st.waitCounts = { [key]: Object.fromEntries(ids.map((id) => [id, 20])) };
sl = TT.placeSlot(st, idx, key);
eq('모든 방을 직접 지정했는데 모자라면 안내', sl.errors.some((e) => /배치되지 않았습니다/.test(e.text)), true);

st.waitCounts = {};
eq('학번순으로 이어서 채움', TT.placeSlot(st, idx, key).rooms.filter((x) => x.kind === 'wait').map((x) => x.students[0].id).every((id, i, a) => !i || id > a[i - 1]), true);
eq('migrate: 예전 저장본에 waitCounts 채움', TT.migrate({ rooms: [] }).waitCounts, {});

// 교차 배치: 반 단위 분반은 자기 반 교실이 아닌 곳에서
st.waitMode = 'even'; st.waitCounts = {};
st.schedule = { 'd1|p1': ['문학(4)'], 'd1|p2': ['물리학Ⅰ(3)'] };
st.crossSeat = true;
let csl = TT.placeSlot(st, idx, 'd1|p1');
const ownCount = (sl) => sl.rooms.filter((x) => x.kind === 'exam' && x.sections.some((q) => q.label === `${x.room.cls}반`)).length;
eq('교차 배치: 전체 과목 10개 반 모두 다른 교실', [csl.rooms.filter((x) => x.kind === 'exam').length, ownCount(csl)], [10, 0]);
eq('교차 배치: 자동은 한 칸씩 밀기 (1반 → 2반 교실)', csl.rooms.find((x) => x.room.cls === 2).sections[0].label, '1반');
eq('교차 배치: 마지막 반 → 1반 교실', csl.rooms.find((x) => x.room.cls === 1).sections[0].label, '10반');
eq('교차 배치: 일부 반만 시험 (1~3반)', ownCount(TT.placeSlot(st, idx, 'd1|p2')), 0);
const r5 = st.rooms.find((r) => r.cls === 5).id;
st.crossMap = { 1: r5 };
csl = TT.placeSlot(st, idx, 'd1|p1');
eq('교차 배치: 직접 지정 (1반 → 5반 교실)', csl.rooms.find((x) => x.room.id === r5).sections.map((q) => q.label).includes('1반'), true);
st.crossMap = { 1: st.rooms.find((r) => r.cls === 1).id };
eq('교차 배치: 자기 반으로 지정하면 경고', TT.placeSlot(st, idx, 'd1|p1').errors.some((e) => e.code === '자기반'), true);
st.crossSeat = false; st.crossMap = {};
eq('교차 배치 끄면 자기 반 교실', ownCount(TT.placeSlot(st, idx, 'd1|p1')), 10);
st.schedule = { 'd1|p1': ['물리학Ⅰ(3)'] };

// 좌석배치도: 시험실과 자습실 모두 한 장씩
require('../app/js/export/excel.js');
const ExcelJS = require('../app/vendor/exceljs.min.js');
st.waitMode = 'fewest';
const pl = TT.placeAll(st, idx);
const ws = TT.buildWorkbook(st, idx, pl, ['seats'], ExcelJS).worksheets[0];
const used = pl.slots[0].rooms.filter((x) => x.students.length);
eq('좌석배치도: 시험실 + 자습실 장 수', ws.rowBreaks.length + 1, used.length);
const titles = [];
ws.eachRow((row) => { const v = row.getCell(1).value; if (typeof v === 'string' && v.startsWith('좌석배치도')) titles.push(v); });
eq('좌석배치도: 자습실 표시', titles.filter((t) => t.endsWith('(자습실)')).length, used.filter((x) => x.kind === 'wait').length);

console.log(fails ? `\n실패 ${fails}건` : '\n모두 통과');
process.exit(fails ? 1 : 0);
