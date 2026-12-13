/* 학년별 저장·기초 정보 공통·1~6단계 확정 검증:  node tests/fix_tests.js  (가상 데이터, 브라우저 저장소 흉내) */
const mem = new Map();
global.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
const XLSX = require('../app/vendor/xlsx.full.min.js');
global.XLSX = XLSX;
for (const f of ['parse', 'state']) require(`../app/js/core/${f}.js`);
const TT = globalThis.TT;
const S = TT.store;

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? '✓' : '✗'} ${name}` + (ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
};

/* 예전 저장(학년 구분 없음) → 그 학년 칸으로 */
const old = TT.defaultState();
old.meta.grade = '2';
old.meta.examName = '기말고사';
mem.set('tt.project.v1', JSON.stringify(old));
S.load();
eq('예전 작업은 2학년 칸으로 옮김', [S.grade, S.state.meta.examName, mem.has('tt.project.v1'), mem.has('tt.project.v1.g2')], ['2', '기말고사', false, true]);

/* 학년 바꾸기: 새 학년은 비어 있고 학년이 들어감 */
S.switchGrade('1');
eq('1학년 칸: 새 작업', [S.grade, S.state.meta.grade, S.state.meta.examName], ['1', '1', '중간고사']);
S.switchGrade('2');
eq('2학년 칸으로 돌아오면 그대로', S.state.meta.examName, '기말고사');

/* 기초 정보 공통: 2학년에서 바꾸면 1학년(이미 있는 칸)·3학년(새 칸)에도 */
S.switchGrade('1');
S.update((s) => (s.schedule = { 'd1|p1': ['국어'], 'd4|p3': ['수학'] }));
S.switchGrade('2');
S.update((s) => {
  s.meta.year = '2027';
  s.meta.examName = '1학기 중간고사';
  s.days = [{ id: 'd1', date: '2027-04-27' }, { id: 'd2', date: '2027-04-28' }, { id: 'd3', date: '2027-04-29' }];
  s.periods.push({ id: 'p4', name: '4교시', time: '12:50~13:40' });
});
const g1 = S.peek('1');
eq('1학년에도 같은 학년도·고사명', [g1.meta.year, g1.meta.examName, g1.meta.grade], ['2027', '1학기 중간고사', '1']);
eq('1학년에도 같은 일자·교시', [g1.days.map((d) => d.date), g1.periods.map((p) => p.name)], [['2027-04-27', '2027-04-28', '2027-04-29'], ['1교시', '2교시', '3교시', '4교시']]);
eq('없어진 4일차 시간표는 지움', g1.schedule, { 'd1|p1': ['국어'] });
S.switchGrade('3');
eq('처음 여는 3학년도 공통 기초 정보로 시작', [S.state.meta.year, S.state.days.length, S.state.periods.length, S.state.meta.grade], ['2027', 3, 4, '3']);

/* 확정: 확정한 학년은 공통 기초 정보가 바뀌어도 그대로 */
S.switchGrade('1');
S.update((s) => (s.fixed = { at: new Date().toISOString(), sig: TT.fixSig(s) }));
S.switchGrade('2');
S.update((s) => (s.meta.examName = '바뀐 이름'));
eq('확정한 1학년은 그대로', S.peek('1').meta.examName, '1학기 중간고사');
eq('확정 안 한 3학년은 바뀜', S.peek('3').meta.examName, '바뀐 이름');
eq('확정 지문은 그대로면 같음', S.peek('1').fixed.sig, TT.fixSig(S.peek('1')));
const changed = S.peek('1');
changed.schedule['d2|p2'] = ['영어'];
eq('시간표가 바뀌면 지문이 달라짐', changed.fixed.sig === TT.fixSig(changed), false);

/* 확정한 학년에서 바꾼 것은 다른 학년으로 퍼지지 않음 */
S.switchGrade('1');
S.update((s) => (s.meta.examName = '확정 학년에서 바꿈'));
eq('확정한 학년의 변경은 퍼지지 않음', S.peek('3').meta.examName, '바뀐 이름');

/* 다른 학년 고치기 */
S.patchGrade('3', (s) => (s.fixed = { at: 'x', sig: 'y' }));
eq('다른 학년 확정', !!S.peek('3').fixed, true);

/* 프로젝트 열기: 학년은 지금 칸의 학년으로 */
S.switchGrade('2');
const other = TT.defaultState();
other.meta.grade = '9';
S.replace(other);
eq('replace는 지금 학년 유지', S.state.meta.grade, '2');

console.log(fails ? `\n실패 ${fails}개` : '\n모두 통과');
process.exit(fails ? 1 : 0);
