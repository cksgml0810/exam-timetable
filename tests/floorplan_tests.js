/* 교실 배치도(.hwpx) 읽기·고사실 연결 검증:  node tests/floorplan_tests.js
 * 실제 배치도로도 확인: FLOORPLAN=경로/배치도.hwpx node tests/floorplan_tests.js */
const fs = require('fs');
const XLSX = require('../app/vendor/xlsx.full.min.js');
global.XLSX = XLSX;
require('../app/js/core/state.js');
require('../app/js/core/floorplan.js');
const TT = globalThis.TT;

let fails = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) fails++;
  console.log(`${ok ? '✓' : '✗'} ${name}` + (ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
};

/* 작은 .hwpx 만들기: 2×3 표 (층 이름 칸 + 교실 칸들, 한 칸은 두 줄) */
const tc = (r, c, texts, cs = 1, w = 1000) => `<hp:tc borderFillIDRef="3"><hp:subList>${texts.map((t) => `<hp:p id="0"><hp:run charPrIDRef="0"><hp:t>${t}</hp:t></hp:run></hp:p>`).join('')}</hp:subList>` +
  `<hp:cellAddr colAddr="${c}" rowAddr="${r}"/><hp:cellSpan colSpan="${cs}" rowSpan="1"/><hp:cellSz width="${w}" height="1800"/></hp:tc>`;
const xml = `<?xml version="1.0" encoding="UTF-8"?><hs:sec><hp:p><hp:run><hp:tbl id="1" rowCnt="2" colCnt="3"><hp:sz width="3000"/>` +
  `<hp:tr>${tc(0, 0, ['2층'])}${tc(0, 1, ['지성관', '(강의실)'], 2, 2000)}</hp:tr>` +
  `<hp:tr>${tc(1, 0, ['2-1'])}${tc(1, 1, ['2-2'])}${tc(1, 2, ['진로&amp;활동실'], 1, 3000)}</hp:tr>` +
  `</hp:tbl></hp:run></hp:p></hs:sec>`;
const z = XLSX.CFB.utils.cfb_new();
XLSX.CFB.utils.cfb_add(z, 'mimetype', Buffer.from('application/hwp+zip'));
XLSX.CFB.utils.cfb_add(z, 'Contents/section0.xml', Buffer.from(xml, 'utf8'));
const zip = XLSX.CFB.write(z, { fileType: 'zip', type: 'buffer' });

const floors = TT.parseHwpx(new Uint8Array(zip), XLSX);
eq('층 1개', floors.length, 1);
eq('층 이름', floors[0].name, '2층');
eq('표 크기', [floors[0].rows, floors[0].cols], [2, 3]);
eq('칸 글자 (여러 줄, &amp;)', floors[0].cells.map((c) => c.text), ['2층', '지성관\n(강의실)', '2-1', '2-2', '진로&활동실']);
eq('병합 칸', floors[0].cells[1].cs, 2);
eq('열 너비', floors[0].colW, [1000, 1000, 3000]);

const st = TT.defaultState();
st.meta.grade = '2';
st.rooms = [
  { id: 'a', name: '2-1', type: 'class', cls: 1, cap: 30 },
  { id: 'b', name: '2반', type: 'class', cls: 2, cap: 30 },
  { id: 'c', name: '지성관', type: 'special', cls: null, cap: 40 },
  { id: 'd', name: '진로 & 활동실', type: 'convenience', cls: null, cap: 10 },
  { id: 'e', name: '도서관', type: 'study', cls: null, cap: 60 },
];
st.floorPlan = { fileName: 't.hwpx', floors };
let links = TT.planLinks(st);
const at = (id) => links.get(id)?.cell.text;
eq('같은 이름 자동 연결 (2-1)', at('a'), '2-1');
eq('반 번호로 자동 연결 (2반 → 2-2)', at('b'), '2-2');
eq('괄호 앞 이름으로 자동 연결 (지성관)', at('c'), '지성관\n(강의실)');
eq('띄어쓰기 무시 (진로 & 활동실)', at('d'), '진로&활동실');
eq('못 찾은 방', links.has('e'), false);
eq('층 이름 칸은 연결 후보 아님', TT.planCells(st).some((c) => c.text === '2층'), false);
st.planLinks = { e: links.get('a').cell.key };
links = TT.planLinks(st);
eq('직접 연결', [at('e'), links.get('e').manual], ['2-1', true]);
eq('직접 연결한 칸은 자동 연결에서 빠짐', links.has('a'), false);
st.planLinks = { a: '-' };
links = TT.planLinks(st);
eq('배치도에 없음으로 지정', links.has('a'), false);
eq('migrate: 예전 저장본에 배치도 항목 채움', (() => { const s = TT.migrate({ rooms: [] }); return [s.floorPlan, s.planLinks]; })(), [null, {}]);

const bad = XLSX.CFB.utils.cfb_new();
XLSX.CFB.utils.cfb_add(bad, 'a.txt', Buffer.from('x'));
let msg = '';
try { TT.parseHwpx(new Uint8Array(XLSX.CFB.write(bad, { fileType: 'zip', type: 'buffer' })), XLSX); } catch (e) { msg = e.message; }
eq('한글 파일이 아니면 안내', /HWPX/.test(msg), true);

if (process.env.FLOORPLAN) {
  const real = TT.parseHwpx(new Uint8Array(fs.readFileSync(process.env.FLOORPLAN)), XLSX);
  console.log('  ' + real.map((f) => `${f.name}(${f.rows}×${f.cols}, 칸 ${f.cells.filter((c) => c.text).length})`).join(', '));
  eq('실제 배치도: 층 이름을 모두 찾음', real.every((f) => /층$/.test(f.name)), true);
}

console.log(fails ? `\n실패 ${fails}건` : '\n모두 통과');
process.exit(fails ? 1 : 0);
