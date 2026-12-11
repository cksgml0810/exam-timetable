/* 교실 배치도 그리기 (3단계 연결 확인, 7단계 교시별 색칠) */
(function (root) {
  const TT = root.TT;
  const { h } = TT;

  /**
   * 배치도 층들을 표 모양 그대로 그린다.
   * opts.floors: 그릴 층 목록, opts.mark(cellKey) → { cls, title, lines[] } | null (고사실로 연결된 칸)
   */
  TT.floorMap = function (opts) {
    return h('div.fmap-wrap', opts.floors.map((f) => {
      const total = f.colW.reduce((a, b) => a + b, 0);
      const grid = h('div.fmap', {
        style: {
          gridTemplateColumns: f.colW.map((w) => `minmax(0, ${((100 * w) / total).toFixed(2)}fr)`).join(' '),
          gridTemplateRows: f.rowH.map((hh) => `minmax(${Math.round(Math.min(40, Math.max(14, hh / 90)))}px, auto)`).join(' '),
        },
      },
      f.cells.filter((c) => c.text && !(c.label && c.text.replace(/\s+/g, '') === f.name)).map((c) => {
        const pos = { gridRow: `${c.r + 1} / span ${c.rs}`, gridColumn: `${c.c + 1} / span ${c.cs}` };
        if (c.label) return h('div.fm-label', { style: pos }, c.text.replace(/\n/g, ''));
        const m = opts.mark(c.key);
        if (!m) return h('div.fm-cell', { style: pos, title: c.text.replace(/\n/g, ' ') }, c.text.replace(/\n/g, ' '));
        return h('div.fm-cell.fm-room', { ...(m.attrs || {}), class: m.cls + (m.attrs?.draggable ? ' fm-drag' : ''), style: pos, title: m.title || '', onclick: m.onclick },
          h('div.fm-name', m.name),
          (m.lines || []).map((l) => h('div.fm-line', l)));
      }));
      return h('div.fmap-floor', h('div.fmap-title', f.name), h('div.fmap-scroll', grid));
    }));
  };

  const KIND = { exam: ['시험', 'k-exam'], wait: ['자습', 'k-wait'], conv: ['편의반', 'k-conv'], empty: ['비어 있음', 'k-empty'] };
  TT.slotMapLegend = () => h('div.fm-legend', Object.values(KIND).map(([t, c]) => h('span.fm-key.' + c, t)), h('span.fm-key.fm-other', '다른 교실'));

  /** 한 교시의 배치를 배치도 위에 색칠 (opts.selected: 강조할 방id, opts.onPick(roomId): 방을 누르면) */
  TT.slotFloorMap = function (state, sl, opts = {}) {
    const links = TT.planLinks(state);
    const byCell = new Map();
    for (const x of sl.rooms) { const l = links.get(x.room.id); if (l) byCell.set(l.cell.key, x); }
    const mark = (key) => {
      const x = byCell.get(key);
      if (!x) return null;
      const n = x.students.length;
      let lines;
      if (x.kind === 'exam') {
        const bySubj = new Map();
        x.sections.forEach((q) => bySubj.set(TT.shortName(q.subject), (bySubj.get(TT.shortName(q.subject)) || 0) + q.count));
        lines = [...bySubj].map(([k, v]) => (bySubj.size > 1 ? `${k} ${v}` : k));
        lines.push(`${n}명`);
      } else if (x.kind === 'wait') lines = ['자습', `${n}명`];
      else if (x.kind === 'conv') lines = ['편의반', `${n}명`];
      else lines = ['비어 있음'];
      return {
        cls: KIND[x.kind][1] + (n > x.room.cap ? ' fm-over' : '') + (opts.selected === x.room.id ? ' fm-sel' : '') + (opts.onPick && n ? ' fm-pick' : ''),
        name: x.room.name,
        lines,
        title: `${x.room.name} · ${KIND[x.kind][0]} ${n}명 / 최대 ${x.room.cap}명` + (x.kind === 'exam' ? '\n' + x.sections.map((q) => `${TT.shortName(q.subject)} ${q.label} ${q.count}명`).join('\n') : ''),
        onclick: opts.onPick && n ? () => opts.onPick(x.room.id) : null,
        attrs: opts.drag ? opts.drag(x) : null,
      };
    };
    return TT.floorMap({ floors: TT.planFloors(state, links), mark });
  };

  /** 연결된 고사실이 있는 층만 (없으면 전체) */
  TT.planFloors = function (state, links) {
    const floors = state.floorPlan?.floors || [];
    const used = new Set([...links.values()].map((x) => x.floor.id));
    const out = floors.filter((f) => used.has(f.id));
    return out.length ? out : floors;
  };
})(window);
