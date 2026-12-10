/* 3단계: 반과 고사실 — 반·고사실을 자유롭게 추가/삭제/이름 변경 */
(function (root) {
  const TT = root.TT;
  const { h } = TT;
  const up = TT.store.update;

  function classSizes(idx) {
    const m = new Map();
    for (const s of idx.active) m.set(s.cls, (m.get(s.cls) || 0) + 1);
    return m;
  }

  async function importPlan(file) {
    try {
      if (/\.hwp$/i.test(file.name)) throw new Error('.hwp 파일은 바로 읽을 수 없습니다. 한글에서 [파일 → 다른 이름으로 저장 → 파일 형식: HWPX 문서]로 저장해서 올려 주세요.');
      const floors = TT.parseHwpx(new Uint8Array(await file.arrayBuffer()));
      up((s) => { s.floorPlan = { fileName: file.name, floors }; s.planLinks = {}; });
      const n = TT.planLinks(TT.store.state).size;
      TT.toast(`배치도 ${floors.length}개 층을 불러왔습니다. 고사실 ${n}개를 자동으로 찾았습니다.`, 'ok');
    } catch (e) {
      TT.toast(e.message, 'err');
    }
  }

  const openState = { links: null, preview: false };
  /** 교실 배치도(.hwpx) 불러오기 + 고사실 ↔ 배치도 칸 연결 */
  function planCard(state) {
    const input = h('input', { type: 'file', accept: '.hwpx,.hwp', style: { display: 'none' }, onchange: (e) => e.target.files[0] && importPlan(e.target.files[0]) });
    const plan = state.floorPlan;
    const zone = h('div.dropzone.slim', {
      onclick: () => input.click(),
      ondragover: (e) => { e.preventDefault(); zone.classList.add('over'); },
      ondragleave: () => zone.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); zone.classList.remove('over'); e.dataTransfer.files[0] && importPlan(e.dataTransfer.files[0]); },
    }, input, h('div.dz-icon', '⌂'),
    h('div', h('strong', plan ? '다른 배치도로 바꾸기' : '교실 배치도 한글 파일(.hwpx)을 끌어다 놓거나 클릭하세요'),
      h('p.muted', '층마다 표로 그린 배치도를 읽어 7단계에서 교시별 시험실·자습실을 배치도 위에 색으로 보여 줍니다. (.hwp는 한글에서 HWPX로 저장해서 올려 주세요)')));
    const headRow = h('div.card-head',
      h('div', h('h3', '교실 배치도 (선택)'),
        plan ? h('p.muted', `${plan.fileName} · ${plan.floors.map((f) => f.name).join(', ')}`) : null),
      plan ? h('button.btn.ghost', { onclick: () => confirm('불러온 배치도를 지울까요?') && up((s) => { s.floorPlan = null; s.planLinks = {}; }) }, '배치도 지우기') : null);
    if (!plan) return h('div.card', headRow, zone);

    const links = TT.planLinks(state);
    const cells = TT.planCells(state);
    const byFloor = new Map();
    cells.forEach((c) => { if (!byFloor.has(c.floor)) byFloor.set(c.floor, []); byFloor.get(c.floor).push(c); });
    const setLink = (roomId, v) => up((s) => {
      s.planLinks = { ...(s.planLinks || {}) };
      if (v) s.planLinks[roomId] = v; else delete s.planLinks[roomId];
    });
    const manual = state.planLinks || {};
    const missing = state.rooms.filter((r) => !links.has(r.id) && manual[r.id] !== '-');
    const rows = state.rooms.map((r) => {
      const l = links.get(r.id);
      const sel = manual[r.id] || '';
      return h('tr' + (!l && sel !== '-' ? '.row-warn' : ''),
        h('td', r.name), h('td.muted', TT.ROOM_TYPES[r.type]),
        h('td', h('select', { onchange: (e) => setLink(r.id, e.target.value) },
          h('option', { value: '', selected: !sel }, l && !l.manual ? `자동: ${l.floor.name} ${l.cell.text.replace(/\n/g, ' ')}` : '자동: 못 찾음'),
          h('option', { value: '-', selected: sel === '-' }, '배치도에 없음'),
          [...byFloor].map(([f, list]) => h('optgroup', { label: f },
            list.map((c) => h('option', { value: c.key, selected: sel === c.key }, `${f} ${c.text}`)))))),
        h('td', l ? (l.manual ? h('span.badge.warn', '직접 연결') : h('span.badge.ok', '자동 연결')) : sel === '-' ? h('span.muted', '표시 안 함') : h('span.badge.err', '연결 필요')));
    });
    const floors = TT.planFloors(state, links);
    const roomOf = new Map([...links].map(([id, l]) => [l.cell.key, state.rooms.find((r) => r.id === id)]));
    const map = TT.floorMap({
      floors,
      mark: (key) => {
        const r = roomOf.get(key);
        return r ? { cls: 'k-linked', name: r.name, lines: [TT.ROOM_TYPES[r.type]] } : null;
      },
    });
    return h('div.card', headRow, zone,
      h('div.summary-line',
        h('span', `고사실 ${state.rooms.length}개 중 ${links.size}개 연결`),
        missing.length ? TT.badge('warn', `연결 필요 ${missing.length}개`) : TT.badge('ok', '모두 연결됨')),
      h('p.muted', '고사실 이름과 배치도 칸의 글자가 같으면 자동으로 연결합니다 (예: 지성관 ↔ 지성관(강의실)). 못 찾은 방은 오른쪽에서 배치도 칸을 직접 고르세요.'),
      h('details.plan-links', { open: (openState.links ?? missing.length > 0) || null, ontoggle: (e) => (openState.links = e.target.open) },
        h('summary', '고사실별 배치도 위치'),
        h('table.tbl', h('thead', h('tr', h('th', '고사실'), h('th', '유형'), h('th', '배치도 칸'), h('th', ''))), h('tbody', rows))),
      h('details.plan-preview', { open: openState.preview || null, ontoggle: (e) => (openState.preview = e.target.open) },
        h('summary', '배치도 미리 보기 (연결된 방 표시)'),
        map));
  }

  function render(state, idx) {
    const classes = TT.classList(state);
    const sizes = classSizes(idx);
    const dataClasses = new Set(state.data.students.map((s) => s.cls));
    const totalCap = state.rooms.reduce((t, r) => t + (+r.cap || 0), 0);
    const n = idx.active.length;

    const classCard = h('div.card',
      h('div.card-head', h('h3', '반'),
        h('button.btn', {
          onclick: () => {
            const v = parseInt(prompt('추가할 반 번호를 입력하세요 (예: 14)'), 10);
            if (!v || classes.includes(v)) return;
            up((s) => s.extraClasses.push(v));
          },
        }, '+ 반 추가')),
      h('div.chips', classes.map((c) => h('span.chip' + (dataClasses.has(c) ? '' : '.extra'),
        `${c}반`, h('small', sizes.get(c) ? ` ${sizes.get(c)}명` : ' 0명'),
        dataClasses.has(c) ? null : h('button.chip-x', { title: '삭제', onclick: () => up((s) => (s.extraClasses = s.extraClasses.filter((x) => x !== c))) }, '×')))),
      h('p.muted', '데이터에 있는 반은 자동으로 표시됩니다. 추가한 반은 점선으로 표시됩니다.'));

    const clsOptions = (sel) => [h('option', { value: '' }, '— 없음 —'), ...classes.map((c) => h('option', { value: c, selected: +sel === c }, `${c}반`))];

    const roomRows = state.rooms.map((r, i) => {
      const size = r.cls ? sizes.get(+r.cls) || 0 : 0;
      const warn = r.cls && size > r.cap;
      return h('tr',
        h('td.muted', i + 1),
        h('td', h('input', { id: 'rn-' + r.id, value: r.name, onchange: (e) => up((s) => (s.rooms[i].name = e.target.value)), style: { width: '120px' } })),
        h('td', h('select', { onchange: (e) => up((s) => (s.rooms[i].type = e.target.value)) },
          Object.entries(TT.ROOM_TYPES).map(([k, v]) => h('option', { value: k, selected: r.type === k }, v)))),
        h('td', h('select', { onchange: (e) => up((s) => (s.rooms[i].cls = e.target.value ? +e.target.value : null)) }, clsOptions(r.cls))),
        h('td', h('input', { id: 'rc-' + r.id, type: 'number', min: 1, value: r.cap, onchange: (e) => up((s) => (s.rooms[i].cap = +e.target.value || 0)), style: { width: '70px' } })),
        h('td', r.cls ? h('span' + (warn ? '.text-warn' : '.muted'), `${size}명` + (warn ? ' (수용 초과)' : '')) : ''),
        h('td.center', r.type === 'convenience' ? h('span.muted', '-') : h('input', { type: 'checkbox', checked: TT.waitAllowed(r), title: '그 교시에 시험이 없는 학생의 자습실로 사용', onchange: (e) => up((s) => (s.rooms[i].wait = e.target.checked)) })),
        h('td', h('select', {
          onchange: (e) => up((s) => {
            const room = s.rooms[i];
            if (!e.target.value) { delete room.seatCols; delete room.seatRows; return; }
            const [c, rr] = e.target.value.split('x').map(Number);
            room.seatCols = c; room.seatRows = rr;
          }),
        },
        h('option', { value: '', selected: !r.seatCols }, `기본 (${state.seatCols || 5}×${state.seatRows || 7})`),
        [...TT.SEAT_PRESETS, ...(r.seatCols && !TT.SEAT_PRESETS.some(([c, rr]) => c === r.seatCols && rr === r.seatRows) ? [[r.seatCols, r.seatRows]] : [])]
          .map(([c, rr]) => h('option', { value: `${c}x${rr}`, selected: r.seatCols === c && r.seatRows === rr }, `${c}열 × ${rr}석`)))),
        h('td.row-actions',
          h('button.btn.icon-btn', { title: '위로', onclick: () => up((s) => i > 0 && s.rooms.splice(i - 1, 0, s.rooms.splice(i, 1)[0])) }, '↑'),
          h('button.btn.icon-btn', { title: '아래로', onclick: () => up((s) => i < s.rooms.length - 1 && s.rooms.splice(i + 1, 0, s.rooms.splice(i, 1)[0])) }, '↓'),
          h('button.btn.icon-btn.danger', { title: '삭제', onclick: () => up((s) => s.rooms.splice(i, 1)) }, '×')));
    });

    const missing = classes.filter((c) => !state.rooms.some((r) => +r.cls === c && r.type === 'class'));
    const roomCard = h('div.card',
      h('div.card-head', h('h3', `고사실 ${state.rooms.length}개`),
        h('div.btn-row',
          missing.length ? h('button.btn', {
            onclick: () => up((s) => missing.forEach((c) => s.rooms.push({ id: TT.uid('r'), name: s.meta.grade ? `${s.meta.grade}-${c}` : `${c}반`, type: 'class', cls: c, cap: 35 }))),
          }, `반 교실 ${missing.length}개 추가`) : null,
          h('button.btn', { onclick: () => up((s) => s.rooms.push({ id: TT.uid('r'), name: '특별실' + (s.rooms.filter((r) => r.type === 'special').length + 1), type: 'special', cls: null, cap: 40 })) }, '+ 특별실'),
          h('button.btn', { onclick: () => up((s) => s.rooms.push({ id: TT.uid('r'), name: '자습실' + (s.rooms.filter((r) => r.type === 'study').length + 1), type: 'study', cls: null, cap: 40 })) }, '+ 자습실'),
          h('button.btn', { onclick: () => up((s) => s.rooms.push({ id: TT.uid('r'), name: '편의반', type: 'convenience', cls: null, cap: 10 })) }, '+ 편의반'))),
      h('table.tbl',
        h('thead', h('tr', h('th', '#'), h('th', '고사실명'), h('th', '유형'), h('th', '연결 반'), h('th', '최대 수용'), h('th', '반 인원'), h('th.center', '자습 사용'), h('th', '좌석 모양'), h('th', ''))),
        h('tbody', roomRows)),
      h('div.summary-line',
        h('span', `총 수용 ${TT.fmt(totalCap)}석`),
        h('span', `응시 학생 ${TT.fmt(n)}명`),
        totalCap < n ? TT.badge('err', `${n - totalCap}석 부족`) : TT.badge('ok', `여유 ${totalCap - n}석`)),
      h('div.help',
        h('p', h('strong', '학급 교실'), ' — 연결된 반 학생들의 기본 자리(대기·자습)이자 고사실로 쓰입니다.'),
        h('p', h('strong', '특별실'), ' — 시험 보는 학생이 이동해서 응시하는 별도 교실(예: 열정관, 지성관).'),
        h('p', h('strong', '자습실'), ' — 그 교시에 시험이 없는 학생만 모이는 방(도서관·강당 등). 시험실로는 쓰지 않습니다.'),
        h('p', h('strong', '편의반'), ' — 1단계에서 편의반으로 지정한 학생들이 응시하는 고사실.'),
        h('p', h('strong', '자습 사용'), ' — 체크한 방은 시험이 없을 때 자습실로 씁니다. 특별실은 기본으로 꺼져 있습니다.')));

    return h('div.stack', classCard, roomCard, planCard(state));
  }

  TT.registerStep({
    n: 3,
    title: '반 · 고사실',
    desc: '반과 고사실을 필요한 만큼 추가하고, 고사실 이름과 최대 수용 인원을 정합니다.',
    render,
    status: (s, idx) => {
      if (!s.rooms.length) return { kind: 'warn', text: '고사실 없음' };
      const cap = s.rooms.reduce((t, r) => t + (+r.cap || 0), 0);
      return cap >= (idx?.active.length || 0) ? { kind: 'ok', text: '확인' } : { kind: 'warn', text: '수용 인원 부족' };
    },
  });
})(window);
