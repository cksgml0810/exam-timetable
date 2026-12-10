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
        return h('div.fm-cell.fm-room', { class: m.cls, style: pos, title: m.title || '' },
          h('div.fm-name', m.name),
          (m.lines || []).map((l) => h('div.fm-line', l)));
      }));
      return h('div.fmap-floor', h('div.fmap-title', f.name), h('div.fmap-scroll', grid));
    }));
  };

  /** 연결된 고사실이 있는 층만 (없으면 전체) */
  TT.planFloors = function (state, links) {
    const floors = state.floorPlan?.floors || [];
    const used = new Set([...links.values()].map((x) => x.floor.id));
    const out = floors.filter((f) => used.has(f.id));
    return out.length ? out : floors;
  };
})(window);
