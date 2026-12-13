/* 앱 뼈대: 단계 사이드바, 상단 도구모음, 화면 다시 그리기
 * 각 단계 화면은 js/ui/stepN_*.js 에서 TT.registerStep({...}) 로 등록한다.
 */
(function (root) {
  const TT = (root.TT = root.TT || {});
  const { h } = TT;
  const steps = [];

  /** step: { n, title, desc, render(state, idx) → Node, status(state, idx) → {kind, text}, mode: 'grade'|'director' } */
  TT.registerStep = (step) => {
    steps.push({ mode: 'grade', ...step });
    steps.sort((a, b) => a.n - b.n);
  };

  /* 모드: 'grade' 학년 배치(학년 담당) | 'director' 감독 배치(평가 총괄) */
  TT.getMode = () => { try { return localStorage.getItem('tt.mode') || 'grade'; } catch (e) { return 'grade'; } };
  TT.setMode = (m) => { try { localStorage.setItem('tt.mode', m); } catch (e) { /* 저장 못 해도 이번 화면은 바뀜 */ } TT._mode = m; TT._keepScroll = false; render(); };
  const mode = () => TT._mode || TT.getMode();
  const modeSteps = () => steps.filter((st) => st.mode === mode());

  TT.go = (n) => (mode() === 'director' ? TT.dstore : TT.store).update((s) => (s.step = n));

  function modeSwitch() {
    return h('div.mode-switch',
      h('button' + (mode() === 'grade' ? '.on' : ''), { onclick: () => TT.setMode('grade'), title: '학년 담당: 시험실·자습실 배치' }, '학년 배치'),
      h('button' + (mode() === 'director' ? '.on' : ''), { onclick: () => TT.setMode('director'), title: '평가 총괄: 감독 배치' }, '감독 배치'));
  }

  /** 학년 배치: 학년마다 따로 저장되는 작업 칸 */
  function gradeSwitch() {
    return h('div.grade-switch', TT.GRADES.map((g) => {
      const st = TT.store.peek(g);
      return h('button' + (TT.store.grade === g ? '.on' : ''), {
        title: st?.data ? `${g}학년: ${st.data.fileName}` : `${g}학년: 아직 파일 없음`,
        onclick: () => { TT._keepScroll = false; TT.store.switchGrade(g); },
      }, `${g}학년`, st?.fixed ? h('span.gs-lock', { title: '1~6단계 확정' }, '🔒') : null, st?.data ? h('span.gs-dot') : null);
    }));
  }

  function sidebar(state, idx) {
    const director = mode() === 'director';
    return h('nav.sidebar',
      h('div.brand', h('div.logo', director ? '감' : '시'), h('div', h('strong', '시험 시간표'), h('small', director ? '감독 배치 · 평가 총괄' : '고사 시간표 · 고사실 배치'))),
      modeSwitch(),
      director ? null : gradeSwitch(),
      h('ol.steps', modeSteps().map((st) => {
        const status = st.status ? st.status(state, idx) : null;
        const locked = director ? false : st.n > 1 && !state.data;
        return h('li', {
          class: [state.step === st.n ? 'active' : '', locked ? 'locked' : ''].join(' '),
          onclick: () => !locked && TT.go(st.n),
        },
        h('span.num', st.n),
        h('span.label', st.title),
        !director && state.fixed && st.n <= 6 ? h('span.lock-mark', { title: '평가 총괄이 확정함' }, '🔒') : null,
        status ? h('span.dot.' + status.kind, { title: status.text }) : null);
      })),
      h('div.sidebar-foot',
        h('small', director ? `교사 ${state.teachers.length}명 · ${state.grades.map((g) => g.grade + '학년').join(', ') || '학년 배치 없음'}` : state.data ? `${state.data.fileName}` : '데이터 없음'),
        h('small', TT.store.savedAt ? `자동 저장됨 ${TT.store.savedAt.toLocaleTimeString('ko-KR')}` : '')));
  }

  function topbar(state) {
    const m = state.meta;
    const title = state.data
      ? `${m.year}학년도 ${m.semester}학기 ${m.grade}학년 ${m.examName}`
      : `${TT.store.grade}학년 — 나이스 학생편성현황 파일을 불러오세요`;
    const fileInput = h('input', {
      type: 'file', accept: '.json', style: { display: 'none' },
      onchange: async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const obj = JSON.parse(await f.text());
          if (obj.kind === 'director') throw new Error('감독 배치 프로젝트입니다. 왼쪽 위 [감독 배치]에서 여세요.');
          const fg = String(obj.meta?.grade || '');
          const moved = TT.GRADES.includes(fg) && fg !== TT.store.grade;
          const target = moved ? TT.store.peek(fg) : TT.store.state;
          if (target?.data && !confirm(`${moved ? fg : TT.store.grade}학년 작업을 이 파일(${f.name})로 바꿀까요?`)) return;
          if (moved) TT.store.switchGrade(fg);
          if (obj.fixed && (obj.step || 1) < 7) obj.step = 7;
          TT.store.replace(obj);
          TT.toast(`${TT.store.grade}학년 프로젝트를 불러왔습니다.` + (obj.fixed ? ' 1~6단계는 평가 총괄이 확정했습니다. 7단계부터 작업하세요.' : ''), 'ok');
        } catch (err) {
          TT.toast('프로젝트 파일을 읽을 수 없습니다: ' + err.message, 'err');
        }
      },
    });
    return h('header.topbar',
      h('div.title', title),
      h('div.actions',
        fileInput,
        h('button.btn.ghost', { onclick: () => fileInput.click(), title: '저장해 둔 .json 프로젝트 열기' }, '프로젝트 열기'),
        h('button.btn.ghost', {
          title: '현재 작업을 .json 파일로 저장 (다른 컴퓨터에서 이어서 작업)',
          onclick: () => {
            const name = `시험시간표_${m.year || ''}_${m.semester || ''}_${m.grade || ''}_${m.examName || ''}.json`.replace(/_+/g, '_');
            TT.download(name, new Blob([TT.store.toJSON()], { type: 'application/json' }));
          },
        }, '프로젝트 저장'),
        h('button.btn.ghost.danger', {
          onclick: () => { if (confirm(`${TT.store.grade}학년 작업 내용을 모두 지우고 새로 시작할까요? (다른 학년은 그대로입니다)`)) TT.store.reset(); },
        }, '새로 시작')));
  }

  /** 확정된 학년의 1~6단계: 보기만 (입력·버튼·끌어 놓기를 막음) */
  const LOCK_EVENTS = ['click', 'dblclick', 'change', 'input', 'keydown', 'dragstart', 'dragover', 'drop', 'paste'];
  function lockedView(state, content) {
    const f = state.fixed;
    const box = h('fieldset.lock-fs', { disabled: true }, content);
    for (const ev of LOCK_EVENTS) box.addEventListener(ev, (e) => { if (ev !== 'keydown' || !['Tab'].includes(e.key)) { e.stopPropagation(); if (ev !== 'click' || !e.target.closest('summary')) e.preventDefault(); } }, true);
    return h('div.stack',
      h('div.lock-banner',
        h('span.lock-icon', '🔒'),
        h('div', h('strong', '평가 총괄이 확정한 내용입니다'), h('small', ` (${new Date(f.at).toLocaleString('ko-KR')}) — 1~6단계는 보기만 할 수 있습니다. 학년 담당은 7단계 학생 배치부터 작업하세요.`)),
        h('span.btn-row',
          h('button.btn.primary', { onclick: () => TT.go(7) }, '7단계로'),
          h('button.btn.ghost', {
            onclick: () => confirm('잠금을 풀면 시험 날짜·시간표 등을 고칠 수 있지만, 다른 학년과 어긋날 수 있습니다.\n고친 내용은 꼭 평가 총괄에게 알려 주세요. 잠금을 풀까요?')
              && TT.store.update((st) => { st.fixed = null; st.unfixedAt = new Date().toISOString(); }),
          }, '잠금 풀기'))),
      box);
  }

  function render() {
    const director = mode() === 'director';
    const state = director ? TT.dstore.state : TT.store.state;
    const idx = director ? null : TT.index(state);
    if (!director && !state.data) state.step = 1;
    const list = modeSteps();
    const step = list.find((s) => s.n === state.step) || list[0];
    const app = document.getElementById('app');
    const scroll = document.querySelector('main.content')?.scrollTop || 0;
    const focusId = document.activeElement?.id;
    app.replaceChildren(
      sidebar(state, idx),
      h('div.main',
        director ? TT.directorTopbar(state) : topbar(state),
        h('main.content',
          h('div.page-head',
            h('div', h('div.eyebrow', `${step.n}단계`), h('h1', step.title), step.desc ? h('p.desc', step.desc) : null),
            h('div.page-nav',
              step.n > 1 ? h('button.btn.ghost', { onclick: () => TT.go(step.n - 1) }, '← 이전') : null,
              step.n < list.length && (director || state.data) ? h('button.btn.primary', { onclick: () => TT.go(step.n + 1) }, '다음 단계 →') : null)),
          !director && state.fixed && step.n <= 6 ? lockedView(state, step.render(state, idx)) : step.render(state, idx))));
    const main = document.querySelector('main.content');
    if (main && TT._keepScroll) main.scrollTop = scroll;
    TT._keepScroll = true;
    if (focusId) document.getElementById(focusId)?.focus();
  }

  TT.render = render;
  TT.start = () => {
    TT.store.load();
    TT.dstore.load();
    for (const st of [TT.store, TT.dstore]) {
      st.subscribe((s) => {
        if (TT._lastStep !== s.step) TT._keepScroll = false;
        TT._lastStep = s.step;
        render();
      });
    }
    TT._lastStep = (mode() === 'director' ? TT.dstore : TT.store).state.step;
    render();
  };
})(window);
