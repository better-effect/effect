export const BOARD_CSS = `:root { color-scheme: light dark; --bg: #fff; --fg: #1f2328; --line: #d0d7de; --ok: #1a7f37; --warn: #9a6700; --bad: #cf222e; --info: #0969da; --mute: #656d76; }
@media (prefers-color-scheme: dark) { :root { --bg: #0d1117; --fg: #e6edf3; --line: #30363d; --ok: #3fb950; --warn: #d29922; --bad: #f85149; --info: #58a6ff; --mute: #8d96a0; } }
body { margin: 0; background: var(--bg); color: var(--fg); font: 14px/1.4 system-ui, sans-serif; }
main { padding: 16px 24px; }
a { color: var(--info); }
h1 { font-size: 20px; margin: 0 0 8px; }
h2 { font-size: 15px; margin: 24px 0 8px; border-bottom: 1px solid var(--line); }
h3 { font-size: 14px; margin: 12px 0 4px; }
p { margin: 4px 0; }
.meta, .cause { color: var(--mute); }
.cause { color: var(--bad); }
.scroll { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; }
th, td { border-bottom: 1px solid var(--line); padding: 2px 8px; text-align: left; white-space: nowrap; }
.status { border: 1px solid currentColor; border-radius: 4px; padding: 0 6px; font-weight: 600; font-size: 12px; }
.status.live, .status.runs, .status.works { color: var(--ok); }
.status.stale, .status.no-stop-line, .status.expired { color: var(--warn); }
.status.error { color: var(--bad); }
.status.job { color: var(--info); }
.status.stopped, .status.no-start-line, .status.idle, .status.not-started { color: var(--mute); }
.clip { display: inline-block; max-width: 32ch; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; }
.draft { color: var(--mute); }
.sort { background: none; border: 0; padding: 0; color: inherit; cursor: pointer; font: inherit; }
#tabs { display: flex; flex-wrap: wrap; gap: 4px; margin: 8px 0; }
#tabs a { padding: 4px 12px; border: 1px solid var(--line); border-radius: 6px; color: inherit; text-decoration: none; }
#tabs a[aria-current="page"] { border-color: var(--info); color: var(--info); font-weight: 600; }
#tabs a.level-high { border-color: var(--bad); color: var(--bad); }
.level { border: 1px solid currentColor; border-radius: 4px; padding: 0 6px; font-weight: 600; font-size: 12px; }
.level-high { color: var(--bad); }
.level-medium { color: var(--warn); }
.level-low { color: var(--mute); }
.markers td { padding-left: 24px; }
tr[data-run] { cursor: pointer; }
.finding, .runner, .line { margin: 6px 0; }
.line .label { display: inline-block; min-width: 10ch; font-weight: 600; }
`;
