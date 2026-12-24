/**
 * How the viewer looks: one stylesheet, in its shadow root, so your page's styles and its own never
 * meet. Light and dark by the reader's own setting.
 */
/** A page too narrow for the list and the visit side by side. */
export const NARROW = '(max-width: 760px)'

export const STYLE = `
:host { all: initial; display: block; height: 100%; min-height: 480px; color-scheme: light dark;
  --bg: #fff; --fg: #111; --muted: #6b7280; --line: #e5e7eb; --soft: #f5f5f4; --accent: #2563eb; --bad: #dc2626;
  font: 14px/1.4 system-ui, -apple-system, sans-serif; color: var(--fg); background: var(--bg); }
@media (prefers-color-scheme: dark) { :host { --bg: #0b0b0c; --fg: #f4f4f5; --muted: #a1a1aa; --line: #27272a; --soft: #18181b; --accent: #60a5fa; --bad: #f87171; } }
* { box-sizing: border-box; }
.app { display: grid; grid-template-columns: 300px 1fr; height: 100%; }
.app.solo { grid-template-columns: 1fr; grid-template-rows: 1fr; }
.app.solo .side { display: none; }
.live { display: none; padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); cursor: pointer; font-size: 12px; font-weight: 600; }
.live.on { display: inline-block; }
.live[aria-pressed=true] { color: var(--bad); border-color: var(--bad); }
.app[data-view] > .stage { display: none; }
@media ${NARROW} { .app { grid-template-columns: 1fr; grid-template-rows: 40% 60%; } .app[data-view] { grid-template-rows: auto minmax(0, 1fr); } .app[data-view] :is(.find, .list, .which) { display: none; } .tools select { max-width: 44%; } .choice button { padding: 4px 8px; } }
.side { display: flex; flex-direction: column; border-right: 1px solid var(--line); min-height: 0; }
.top { display: flex; gap: 8px; align-items: center; padding: 10px 12px; border-bottom: 1px solid var(--line); }
.top b { flex: 1; font-size: 15px; }
.top label { white-space: nowrap; }
.views { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px 12px 0; }
.views .small[aria-pressed=true] { background: var(--fg); border-color: var(--fg); color: var(--bg); }
.which { display: flex; gap: 8px; align-items: center; justify-content: space-between; margin: 8px 12px 0; padding: 6px 6px 6px 10px; border-radius: 6px; background: var(--soft); }
.which[hidden] { display: none; }
.which span { overflow-wrap: anywhere; font-weight: 600; }
.more { display: block; width: 100%; padding: 12px; border: 0; background: none; color: var(--accent); cursor: pointer; }
.more[aria-busy=true] { opacity: .5; cursor: progress; }
.list { position: relative; overflow: auto; flex: 1; }
.find { margin: 8px 12px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: var(--fg); font: inherit; }
.row[hidden] { display: none; }
button, select { font: inherit; color: inherit; }
.row { display: block; width: 100%; text-align: left; padding: 10px 12px; border: 0; border-bottom: 1px solid var(--line); background: none; cursor: pointer; }
.row:hover, .row[aria-current] { background: var(--soft); }
.row[aria-busy=true] { opacity: .5; cursor: progress; }
.row .when { font-weight: 600; }
.row .meta, .muted { color: var(--muted); font-size: 12px; }
.bad { color: var(--bad); font-size: 12px; font-weight: 600; }
.stage { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
.screen { flex: 1; position: relative; overflow: hidden; background: var(--soft); }
.screen > .fit { position: absolute; top: 0; left: 0; transform-origin: 0 0; }
.empty { position: absolute; inset: 0; display: grid; place-items: center; color: var(--muted); padding: 24px; text-align: center; }
.bar { display: flex; gap: 10px; align-items: center; padding: 8px 12px; border-top: 1px solid var(--line); }
.bar input[type=range] { flex: 1; accent-color: var(--accent); }
.track { position: relative; flex: 1; display: flex; align-items: center; }
.track input { width: 100%; }
.dot { position: absolute; top: -4px; width: 6px; height: 6px; border-radius: 3px; background: var(--muted); transform: translateX(-3px); pointer-events: none; }
.dot.problem { background: var(--bad); }
.play { width: 32px; height: 32px; border-radius: 16px; border: 1px solid var(--line); background: var(--bg); cursor: pointer; }
.time { font-variant-numeric: tabular-nums; color: var(--muted); font-size: 12px; min-width: 84px; }
.story { max-height: 30%; overflow: auto; border-top: 1px solid var(--line); }
.moment { display: flex; gap: 10px; width: 100%; text-align: left; padding: 6px 12px; border: 0; background: none; cursor: pointer; }
.moment:hover { background: var(--soft); }
.moment .at { color: var(--muted); font-variant-numeric: tabular-nums; min-width: 44px; }
.moment.problem .what { color: var(--bad); }
.heat { display: none; flex-direction: column; min-width: 0; min-height: 0; }
.app[data-view=heatmap] > .heat { display: flex; }
.tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.tools select { max-width: 220px; padding: 4px 6px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); font-size: 12px; }
.choice { display: flex; padding: 2px; border-radius: 8px; background: var(--soft); }
.choice button { padding: 4px 10px; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; font-size: 12px; white-space: nowrap; }
.choice button[aria-pressed=true] { background: var(--bg); color: var(--fg); font-weight: 600; }
.covers { font-variant-numeric: tabular-nums; }
.sheet { position: relative; flex: 1; min-height: 0; padding: 12px; background: var(--soft); }
.named { height: 26%; overflow: auto; border-top: 1px solid var(--line); }
.named .moment { cursor: default; }
.note { padding: 8px 12px; background: var(--bad); color: #fff; font-weight: 600; }
.small { padding: 4px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); cursor: pointer; font-size: 12px; }
`
