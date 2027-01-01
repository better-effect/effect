export const BOARD_CSS = `:root{color-scheme:dark;--bg:light-dark(#f7f8fc,#101218);--surface:light-dark(white,#191d27);--raised:light-dark(#f2f4fa,#222735);--line:light-dark(#e0e3ed,#303646);--fg:light-dark(#212337,#edf0f9);--mute:light-dark(#636b80,#acb5c9);--info:light-dark(#6541cc,#bca9ff);--tint:light-dark(#eeeaff,#322950);--bad:light-dark(#b82745,#ff8da2);--ok:light-dark(#087253,#5adbb1);--warn:light-dark(#905200,#fac571);--blue:light-dark(#2866c8,#81b3ff);--repair:light-dark(#087686,#57d8f6);--side:214px;--pad:clamp(16px,3vw,46px)}
:root[data-theme=light]{color-scheme:light}
@media (prefers-color-scheme: dark) { :root:not([data-theme=light]){scrollbar-color:#434b62 #171a24} }
*{box-sizing:border-box}
[hidden]{display:none!important}
.node:is(:hover,:focus-visible){z-index:3}
.node:is(:hover,:focus-visible) b:after{content:attr(data-help);position:absolute;padding:10px 12px;bottom:calc(100% + 6px);left:-6px;right:-6px;background:var(--raised);border:1px solid var(--line);border-radius:8px;box-shadow:0 6px 24px #0004;color:var(--fg);font-size:12px;font-weight:450;line-height:1.45;pointer-events:none}

body{background:var(--bg);color:var(--fg);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:0}
a{color:var(--info);text-decoration:none}
a:hover{text-decoration:underline}
button,select{background:var(--surface);font:inherit;color:inherit;padding:6px 10px;border:1px solid var(--line);border-radius:8px;cursor:pointer}
button:hover,select:hover{background:var(--raised)}
:focus-visible{outline:2px solid var(--info);outline-offset:2px}
aside{position:fixed;inset:0 auto 0 0;background:var(--surface);width:var(--side);border-right:1px solid var(--line);padding:0 12px 20px;overflow:auto;scrollbar-width:thin;z-index:6}
.brand,header,#tabs a,.bar,.action,.tags,.choices,.pager{display:flex;align-items:center;gap:10px}
.brand{font-size:20px;letter-spacing:-.7px;font-weight:690;padding:18px 9px}
#tabs a{min-height:34px;padding:6px 10px;border-radius:8px;color:var(--mute);font-weight:520;border:1px solid transparent;white-space:nowrap;margin:1px 0}
#tabs a:hover,.choices a:hover{background:var(--raised);text-decoration:none}
#tabs a.level-high { border-color: var(--bad); color: var(--bad); }
#tabs a[aria-current="page"],.choices a.on{background:var(--tint);color:var(--info);font-weight:630;border-color:transparent}
.group,.signals small{display:block;letter-spacing:1.1px;font-size:10px;text-transform:uppercase;font-weight:650;color:var(--mute)}
.group{margin:18px 10px 5px}
#tabs a:before,#theme:before,.node b:before{content:'';display:inline-block;width:17px;height:17px;background:currentColor;mask:var(--icon) center / contain no-repeat;flex:none}
.surface{margin-left:var(--side)}
header{height:60px;background:var(--surface);border-bottom:1px solid var(--line);padding-inline:var(--pad)}
h1{font-size:14px;letter-spacing:-.2px;font-weight:550;margin:0}
#theme{margin-left:auto;display:flex;padding:8px}
#menu{font-size:16px;line-height:20px}
#pulse{position:sticky;top:0;z-index:4;padding:12px var(--pad);background:var(--bg);box-shadow:0 1px var(--line)}
.signals{display:grid;grid-template-columns:1fr 1.4fr 1fr;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--surface);max-width:1550px;margin:auto}
.signals>*{padding:10px 17px;color:var(--fg);border-left:1px solid var(--line);min-width:0}
.signals>:first-child{border:0}
.signals a:hover{background:var(--raised);text-decoration:none}
.signals b{display:block;margin-top:3px;font-size:14px;font-weight:600;overflow-wrap:anywhere}
.signals .alert b,.danger,.cause,.level-high{color:var(--bad)}
.signals .pressure b,.level-medium{color:var(--warn)}
.signals a:last-child b,.good{color:var(--ok)}
article{max-width:calc(1550px + 2 * var(--pad));margin:auto;padding:16px var(--pad) 80px}
h2,h3{letter-spacing:-.025em;font-weight:630;line-height:1.35;margin:24px 0 12px;font-size:17px}
h2 a{font-size:13px;font-weight:500;float:right;letter-spacing:normal}
.review-flow{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.review-flow>div{border:1px solid currentColor;border-radius:8px;padding:14px;display:grid;gap:6px;align-content:start}
.review-flow strong{font-size:30px;font-variant-numeric:tabular-nums}
.review-flow small,.review-flow span{font-size:13px;opacity:.8}
.review-chart{margin:18px 0}
.review-chart>div{display:flex;gap:4px;height:110px;margin-top:12px;border-bottom:1px solid var(--line);background:repeating-linear-gradient(0deg,var(--line),transparent 1px,transparent 25%)}
.review-chart>div>div{display:flex;flex-direction:column;justify-content:end;flex:1}
.review-chart b{color:var(--ok)}
.review-chart em{color:var(--warn);font-style:normal}
.review-chart div :is(b,em){background:currentColor}
.review-analytics h2{margin-top:24px}
.review-analytics td{white-space:normal;overflow-wrap:anywhere}
#title h2{margin:0 0 10px;font-size:27px}
h3{margin:5px 0 10px;font-size:16px}
article>p{margin:5px 0 12px;color:var(--mute);font-size:13px}
article label{margin-right:12px;display:inline-block;margin-bottom:4px}
select{max-width:180px;color:var(--fg);margin-left:4px}
p{margin:6px 0;overflow-wrap:anywhere}
.meta,.level-low,.draft,small,.head{color:var(--mute);font-size:12px}
.head{display:flex;gap:4px 16px;flex-wrap:wrap;justify-content:space-between;margin-bottom:16px}
.head p{margin:0;white-space:nowrap}
.head{position:fixed;bottom:0;left:var(--side);right:0;z-index:5;flex-wrap:nowrap;background:var(--surface);border-top:1px solid var(--line);margin:0;padding:7px var(--pad);overflow:auto;align-items:center;font-size:11px;scrollbar-width:thin}
.toggle .head{left:0}
@media(max-width:860px){.head{left:0}}

.trail{display:flex;flex-wrap:wrap;gap:20px;margin-block:12px}
.trail>*{display:grid;align-content:center;flex:1 1 124px;padding:10px 12px;border:1px solid var(--ok);background:color-mix(in srgb,var(--ok) 6%,var(--surface));border-radius:10px;position:relative;color:var(--fg);font-size:13px;overflow-wrap:anywhere}
.trail>a:after{content:'→';position:absolute;right:-18px;color:var(--ok);font-size:17px}
.trail>strong,.trail>a[aria-current],.trail>a:hover{background:var(--tint);border-color:var(--info);color:var(--info);text-decoration:none}
.trail>strong{font-size:16px;border:2px solid;background:var(--tint)}
.trail>strong small,.fork-from small{color:var(--info);font-weight:650;text-transform:uppercase;letter-spacing:1px}
.fork-map{display:grid;grid-template-columns:minmax(150px,24%) 1fr;align-items:start;gap:28px;font-size:13px;margin:12px 0 20px;overflow-wrap:anywhere}
.fork-from{display:grid;background:var(--tint);border:1px solid var(--info);padding:14px;gap:6px;border-radius:10px;position:relative}
.step-tree{border-top:1px solid var(--info);padding-top:6px;display:grid;gap:4px;font-size:12px}
.step-tree span{cursor:help}
.fork-from b{font-size:17px}
.fork-from:after{content:'';position:absolute;right:-15px;top:24px;width:14px;border-top:1px solid var(--info)}
.fork-to{display:grid;gap:8px;position:relative;min-width:0}
.fork-to:before{content:'';position:absolute;inset:24px auto 16px -14px;border-left:1px solid var(--info)}
.fork{display:grid;grid-template-columns:minmax(0,1fr) 16px 27%;align-items:center;gap:8px;position:relative;background:var(--raised);border:1px solid var(--line);border-radius:9px;padding:9px 13px}
.fork:before{content:'';position:absolute;left:-15px;width:14px;top:23px;border-top:1px solid var(--info)}
.fork span,.fork code{display:block;color:var(--mute);font-size:12px}
.fork code{font-size:11px;margin-top:3px}
.fork b,.fork>div:last-child{color:var(--info);font-weight:600}
.fork.observed{border-color:var(--warn)}
.observed strong{color:var(--warn)}
.fork-to details{padding:5px 0;margin:0;border:0;background:none}
.fork-to .fork{margin-top:7px}
@media(max-width:740px){.fork-map{grid-template-columns:1fr;gap:8px}.fork-from:after{display:none}.fork-to{margin-left:15px}.fork-to:before{top:-8px}.trail{display:grid;gap:19px}.trail>a:after{content:'↓';bottom:-22px;right:50%}}
.box,.inspect,.card,.finding,.action,.runner,.line,.scroll,details{border:1px solid var(--line);background:var(--surface);border-radius:12px;padding:16px 18px;margin:10px 0}
.box>p,.inspect>p,.action p{color:var(--mute);font-size:13px}
.box h2{margin:0}
.runner,.line,.finding{padding:12px 16px}
.runner a,.line .label{display:inline-block;font-weight:620;min-width:120px}
.runner .status,.finding .level,.line a{margin-right:8px}
.action>div{flex:1;min-width:0;overflow-wrap:anywhere}
.action>a{white-space:nowrap}
.action{align-items:flex-start}
.action p{margin-bottom:0}
.action,.finding:has(.level-high){border-left:3px solid var(--bad)}
.scroll{padding:0}
.scroll { overflow-x: auto; }
table{width:100%;border-collapse:collapse;font-size:13px;text-align:left;white-space:nowrap;font-variant-numeric:tabular-nums}
td,th{padding:11px 14px;border-bottom:1px solid var(--line)}
th{background:var(--raised);font-size:12px;color:var(--mute);font-weight:600}
tbody tr:last-child>td{border-bottom:0}
tbody tr:hover>td{background:var(--raised)}
td:first-child,th:first-child{position:sticky;left:0;background:var(--surface)}
th:first-child{background:var(--raised)}
td:has(.subject),.markers td,.finding td{position:static;white-space:normal}
.subject{min-width:180px;display:inline-block;max-width:570px;overflow-wrap:anywhere}
.clip { display:inline-block; max-width:32ch; overflow: hidden; text-overflow: ellipsis; vertical-align: middle; }
td .clip{min-width:215px;max-width:420px;white-space:normal;overflow-wrap:anywhere}
.sort { background: none; border: 0; padding: 0; color: inherit; cursor: pointer; font: inherit; }
.sort:hover{color:var(--info)}
tr[data-run]{cursor:pointer}
.markers td{padding-left:22px}
.status,.level,.draft,.tags span,code{display:inline-flex;font-size:12px;line-height:1.5;border-radius:6px;padding:2px 7px;background:var(--raised);font-weight:560}
.level,.status{background:color-mix(in srgb,currentColor 11%,var(--surface));white-space:nowrap}
.status.live,.status.runs,.status.works{color:var(--ok)}
.status.stale,.status.no-stop-line,.status.expired{color:var(--warn)}
.status.error{color:var(--bad)}
.status.job,code{color:var(--info)}
.status.stopped,.status.no-start-line,.status.idle,.status.not-started{color:var(--mute)}
code{white-space:normal;overflow-wrap:anywhere}
.choices,.tags,.bar,.pager{flex-wrap:wrap;gap:6px}
.choices,.tags{margin:10px 0}
.choices a,.pager a{border:1px solid var(--line);border-radius:8px;padding:7px 11px;font-size:13px;color:var(--mute);background:var(--surface);overflow-wrap:anywhere}
.bar,.pager{justify-content:space-between}

details.lesson{padding:0;overflow-wrap:anywhere;border-radius:10px;margin:12px 0}
.lesson>summary{display:flex;align-items:center;gap:12px;list-style:none;padding:12px 16px;font-size:14px;line-height:1.5;border-radius:9px}
.lesson>summary::-webkit-details-marker{display:none}
.lesson>summary span,.chapter h3 span{color:var(--info);font-size:12px;font-weight:650;background:var(--tint);padding:3px 9px;border-radius:6px;min-width:max-content}
.lesson>summary:after{content:'';margin-left:auto;flex:none;width:7px;height:7px;border:solid var(--mute);border-width:0 1.6px 1.6px 0;transform:rotate(45deg) translate(-2px,-2px)}
.lesson[open]>summary:after{transform:rotate(225deg)}
.lesson[open]{border-color:var(--info)}
.lesson>summary:hover,.lesson[open]>summary{background:var(--raised)}
.explanation{padding:12px 16px 16px}
.explanation>p{max-width:76ch;line-height:1.65}
.explanation>p+p{color:var(--mute)}
.explanation>a{display:inline-block;font-size:13px;font-weight:600;margin:6px 0 0}
.journey{margin:12px 0 30px}
.journey-map{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:26px 34px;margin:18px -18px;padding:22px 18px;background:radial-gradient(var(--line) 1px,transparent 1px) 0 0/15px 15px,var(--bg);border-block:1px solid var(--line)}
.journey-map a{position:relative;display:flex;align-items:center;gap:12px;background:var(--surface);border:1px solid var(--line);border-radius:11px;padding:12px;color:var(--fg);font-size:14px}
.journey-map a:hover,.journey-map [aria-current]{background:var(--tint);border-color:var(--info);text-decoration:none}
.journey-map a>span{display:grid;place-items:center;flex:none;width:27px;height:27px;border-radius:50%;font-weight:650;font-size:12px;background:var(--raised);color:var(--mute)}
.journey-map a[aria-current]>span{background:var(--info);color:var(--surface)}
.journey-map small{display:block}
.journey-map a:nth-child(4){grid-area:2/3}
.journey-map a:nth-child(5){grid-area:2/2}
.journey-map a:nth-child(6){grid-area:2/1}
.journey-map a:not(:last-child):after{content:'→';position:absolute;right:-27px;font-size:20px;color:var(--mute)}
.journey-map a:is(:nth-child(4),:nth-child(5)):after{content:'←';left:-27px;right:auto}
.journey-map a:is(:nth-child(3),:nth-child(6)):after{content:'↓';top:100%;right:50%}
.journey-info{display:grid;grid-template-columns:1fr 1fr;gap:26px;font-size:14px;line-height:1.55}
.journey-info h3{margin:2px 0 8px}
.journey-info .example{margin:12px 0;padding:8px 12px;border-left:3px solid var(--info);background:var(--raised);border-radius:0 6px 6px 0}
.outcomes{display:grid;gap:6px}
.outcomes>*{padding:9px 11px;background:var(--raised);color:var(--fg);border:1px solid transparent;border-radius:8px;font-size:13px}
.outcomes b{display:block;color:var(--info);font-weight:560}
.outcomes a:first-child b{color:var(--ok)}
.outcomes a:hover{border-color:var(--info);text-decoration:none}
.journey .stage-help{margin-bottom:0;overflow-wrap:anywhere}
@media(max-width:740px){
.journey-map{display:flex;gap:14px;overflow-x:auto;padding-block:12px;scroll-snap-type:x proximity}
.journey-map a{min-width:150px;padding:8px;gap:6px;scroll-snap-align:center}
.journey .journey-map a:nth-child(n):after{display:none}
.journey-info{grid-template-columns:1fr;gap:16px}
}
.chapter h3{display:flex;align-items:center;gap:9px;margin:24px 0 12px}
.chapter .lesson{margin:7px 0}
.chapter .lesson>summary span{background:none;color:var(--info);min-width:120px;padding:0}
.workflow-trail,.directory-search,.directory-filter,.work-types{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.workflow-trail{margin:0 0 12px;color:var(--mute)}
.kind-info{border:0;padding:4px 0;margin:0 0 10px;max-width:60%;font-size:13px}
.directory-search input{flex:1;background:var(--surface);color:var(--fg);border:1px solid var(--line);border-radius:10px;padding:11px 15px;font:inherit;min-width:150px}
.directory-filter{margin:10px 0 20px;gap:6px}
.directory-filter button,.work-types a,.process-step button{font-size:13px;padding:6px 10px;color:var(--mute)}
.directory-filter small,.work-types b{margin-left:4px;color:var(--fg);font-variant-numeric:tabular-nums}
.directory-filter button[aria-pressed=true],.process-step button[aria-pressed=true]{color:var(--info);background:var(--tint)}
.live-routes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(224px,100%),1fr));gap:10px;margin-bottom:12px}
.live-routes a{display:grid;grid-template-columns:1fr auto;align-items:center;gap:3px 8px;padding:13px 15px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--fg)}
.live-routes a:hover,.work-types a:hover{border-color:var(--info);text-decoration:none}
.live-routes strong{color:var(--info);font-size:18px}
.live-routes span{grid-column:1/-1;color:var(--mute);font-size:13px}
.work-types a{display:inline-block;background:var(--surface);border:1px solid var(--line);border-radius:9px}
.phases{background:var(--surface);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.phases section{padding:18px;display:grid;grid-template-columns:1fr 1.15fr;gap:18px}
.phases section+section,.process-result,.process-step{border-top:1px solid var(--line)}
.phases section>div:first-child{display:flex;gap:12px}
.phases small{color:var(--info);background:var(--tint);padding:4px 7px;border-radius:7px;align-self:start;font-weight:650}
.phases h3{margin:0;font-size:15px}
.phases p,.process-result small,.process-step p{color:var(--mute);font-size:13px;margin:6px 0 0}
.phases a{display:block;padding:3px 0}
.process-result{display:flex;justify-content:space-between;align-items:baseline;gap:10px;padding:11px 0}
.process-diagram p,.process-diagram code,.process-result{white-space:pre-line;overflow-wrap:anywhere}
.process-step{padding:12px 0}
.process-diagram button:disabled{opacity:.45;cursor:default}
.process-diagram .branch-caption{padding:12px;background:var(--raised);border-radius:10px}
@media(max-width:680px){.phases section{grid-template-columns:1fr;gap:6px}.live-routes{grid-template-columns:repeat(2,minmax(0,1fr))}.live-routes a{padding:10px}.live-routes strong{font-size:14px}}
.stage-switch{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:12px 0;border-top:1px solid var(--line);margin-top:12px}
.stage-switch>b{color:var(--mute);font-size:13px;font-weight:500}
.branch-toolbar,.work-list-title{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.branch-toolbar,.branch-caption,.stage-switch a,.technical-reference{font-size:13px;color:var(--mute)}
.stage-switch a,.branch-toolbar button,.technical-reference summary{color:var(--info)}
.branch-toolbar button{border:0;background:transparent;padding:4px 0}
.branch-caption{line-height:1.55;padding:2px 0 0}
.branch-caption b{color:var(--fg)}
.branch-caption .rule-evidence{margin-top:10px}.rule-evidence>div{margin-top:6px}.rule-evidence code+code{margin-left:5px}
.work-list-title{margin:18px 0 10px}
.work-list-title h3{margin:0}
.work-list-title .meta{flex:1}
.technical-reference{margin:12px 0 0;padding:10px 12px}
.stage-links,.route-links{display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap;font-size:13px;margin:0 0 14px;color:var(--mute)}
.stage-links a{color:var(--mute);padding:4px 0;border-bottom:2px solid transparent}
.stage-links [aria-current]{color:var(--info);border-color:currentColor;font-weight:650}
.stage-links small{font-size:12px;font-variant-numeric:tabular-nums}



.stage-inspector>p{margin:4px 0 12px;color:var(--mute)}
.stage-inspector .note{overflow-wrap:anywhere}
.stage-inspector .note p{margin:6px 0 0}
.rule-evidence code{overflow-wrap:anywhere;color:var(--info)}
.stage-help,.stage-inspector details,.inspect details{font-size:13px;color:var(--mute)}
.stage-help summary,.inspect summary{color:var(--info)}
.explanation .picker-map{margin-top:16px;margin-bottom:0}
@media(max-width:740px){
 .lesson>summary{display:grid;grid-template-columns:1fr auto;justify-items:start;gap:6px;padding:12px}
 .lesson>summary span{grid-column:1}
 .lesson>summary:after{grid-column:2;grid-row:1}
 .lesson>summary:has(span){grid-template-rows:auto auto}
 .lesson>summary span{grid-column:1/-1}
 .lesson>summary:has(span):after{grid-row:2}

 .explanation{padding:10px}
 .explanation .picker-map{padding:10px;border:0}
 .explanation .road{margin-inline:-10px}
}
.item-link{display:inline-block;margin:2px 6px;padding:2px 7px;font-size:12px;border-radius:6px;white-space:nowrap;background:var(--tint);color:var(--info)}




.record-grid,.record-status{display:grid;grid-template-columns:minmax(210px,1fr) minmax(0,2fr);gap:24px;margin:20px 0;overflow-wrap:anywhere}
.record-status{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;font-size:13px;margin:14px 0 8px}
.record-status>div{background:var(--raised);border-radius:9px;padding:14px}
.record-status small,.record-status b,.record-path small{display:block;margin-bottom:5px}
.record-status small{font-weight:600}
.record-status b{font-size:16px}
.record h2,.record a,.relations{overflow-wrap:anywhere}
.record progress{accent-color:var(--ok);width:100%}
.relations{padding:10px 0}
.relations>div{margin:6px 0}
.stage-details ol{padding-left:22px}
.stage-details li{padding:9px 5px;color:var(--fg);border-bottom:1px solid var(--line)}
.stage-details li strong{display:block}
.stage-details li strong:first-letter{text-transform:uppercase}
.stage-details code{color:var(--mute)}
.stage-guide>p{max-width:84ch;line-height:1.6;margin-block:10px}
.stage-guide summary{color:var(--info)}
.rule-paths>div{display:grid;grid-template-columns:2fr 1fr;padding:12px 0;gap:14px;border-top:1px solid var(--line);font-size:13px;color:var(--fg)}
.rule-paths small{display:block;margin-top:4px;overflow-wrap:anywhere}
.rule-paths{margin-top:12px}
@media(max-width:740px){.rule-paths>div{grid-template-columns:1fr;gap:4px}}
.record-path{display:grid;gap:22px;padding:8px 8px 10px 0;max-height:70vh;overflow:auto}
.record-path a{border:1px solid var(--line);border-radius:10px;padding:10px 14px;background:var(--surface);position:relative;font-size:13px}
.record-path a:not(:last-child):after{content:'↓';position:absolute;bottom:-22px;left:22px;color:var(--mute)}
.record-path a[aria-current],.record-path a:hover{background:var(--tint);border-color:var(--info);text-decoration:none}
.record-path b{color:var(--fg)}
.record-events{padding:0 10px 0 0;margin:0;max-height:70vh;overflow:auto}
.record-events li{list-style:none;padding:11px 14px;margin:0 0 7px;background:var(--surface);border:1px solid var(--line);border-radius:10px}
.record-events p{font-size:13px;color:var(--mute);white-space:pre-wrap}
.record-events b{color:var(--info)}
@media(max-width:740px){.record-grid,.record-status{grid-template-columns:1fr}.record-path{max-height:270px}.record-events{max-height:none}.record-grid>section{min-width:0}}
details{padding:12px 16px}
summary{cursor:pointer;font-weight:580}
li{padding-block:7px;overflow-wrap:anywhere}
.note{background:var(--tint);color:var(--info);padding:12px;border-radius:9px}
.note p{color:var(--fg)}
.graph,.road{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:36px;margin:16px -18px 10px;padding:24px 18px;background:radial-gradient(var(--line) 1px,transparent 1px) 0 0/16px 16px,var(--bg);border-block:1px solid var(--line)}
.node,.road>*{display:grid;position:relative;align-content:center;gap:8px;background:var(--surface);border:1px solid var(--line);border-radius:11px;padding:14px;color:var(--fg);box-shadow:0 3px 9px #080b120d;min-width:0;margin:0;overflow-wrap:anywhere}
.node span,.node small{font-size:12px;color:var(--mute)}
.node.stuck span{color:var(--warn)}
.node b{display:flex;align-items:center;gap:8px}
.node b:before{background:var(--tone,var(--info));--icon:var(--glyph)}
.node.chosen,.node:hover,.road details:hover{border-color:var(--info);text-decoration:none;box-shadow:0 0 0 2px var(--tint)}
.graph .node:not(:last-child):after,.road>:not(:last-child):after{position:absolute;content:'→';font-size:22px;right:-30px;top:calc(50% - 17px);color:var(--mute)}
.graph .node:nth-child(4):not(:last-child):after{content:'↓';top:100%;right:50%}
.graph .node:nth-child(5){grid-area:2/4}
.graph .node:nth-child(6){grid-area:2/3}
.graph .node:nth-child(7){grid-area:2/2}
.graph .node:nth-child(8){grid-area:2/1}
.graph .node:nth-child(n+5):not(:last-child):after{content:'←';left:-30px;right:auto}
.extras{display:flex;gap:12px;flex-wrap:wrap}
.road{grid-template-columns:repeat(5,minmax(0,1fr))}
.road>*{font-size:13px;padding:12px}
.workflow-filters,.bypass>div{display:flex;align-items:center;gap:8px 18px;flex-wrap:wrap}
.workflow-filters label{margin:0;color:var(--mute);font-size:13px}
.workflow-filters select{color:var(--fg);margin-left:4px}
.workflow-filters details,.bypass details{margin:0;padding:0;border:0;background:none;font-size:13px}
.workflow-filters summary,.bypass summary{color:var(--info)}
.workflow-filters details[open],.bypass details[open]{flex-basis:100%}
.why-pick{margin-top:5px;font-size:12px;color:var(--info)}
.bypass{margin-top:10px;padding:12px 16px;border:1px solid var(--line);border-radius:10px;background:var(--surface)}
.bypass p{margin:3px 0 8px}
.bypass section,.bypass details details{padding:9px 0 4px 12px}
.bypass ul{margin:5px 0;padding-left:16px;max-height:300px;overflow:auto;overflow-wrap:anywhere}
.bypass li{padding:4px 0}
.bypass small{color:var(--mute)}
.picker-map .road{margin-block:4px 0;padding-block:12px}
.picker-map .road .node b:before{display:none}
.picker-map .road .node{align-content:start}
.picker-map .road .node span{color:var(--info)}
.pick-rules{border-top:1px solid var(--line);padding:10px 0}
.pick-rules h3{margin:4px 0 8px;color:var(--info);font-size:14px}
.pick-rules>div{display:grid;grid-template-columns:minmax(145px,22%) 1fr;gap:12px;padding:7px 0;font-size:13px}
.pick-rules small{display:block;color:var(--mute);font:12px/1.6 ui-monospace,monospace;margin-top:5px;overflow-wrap:anywhere}
@media(max-width:740px){.pick-rules>div{grid-template-columns:1fr;gap:3px}}
.health>div:not(.bar){display:grid;align-items:center;grid-template-columns: minmax(140px,25%) 105px 1fr;gap:12px;padding:10px 0;border-top:1px solid var(--line);font-size:13px;overflow-wrap:anywhere}
.map-frame{position:relative;min-width:0;width:100%;margin:12px 0;background:var(--bg);border:1px solid var(--line);border-radius:14px;overflow:hidden}
.map-frame .react-flow{--xy-controls-button-background-color:var(--surface);--xy-controls-button-color:var(--fg);--xy-controls-button-background-color-hover:var(--raised);--xy-controls-button-border-color:var(--line);--xy-attribution-background-color:var(--surface)}
.map-frame .map-card{display:grid;align-content:center;border-radius:12px;width:204px;height:76px;color:var(--fg);background:var(--surface);border:1.5px solid var(--line);font-size:14px;box-shadow:0 3px 6px #0001}
.map-card>a,.map-card>span{display:grid;padding:9px 12px;color:inherit;line-height:1.3;gap:4px}
.map-card b,.map-card small{display:-webkit-box;overflow:hidden;-webkit-box-orient:vertical;-webkit-line-clamp:2}
.map-card small{-webkit-line-clamp:1}
.map-frame .map-card.now,.map-frame .map-card:hover{background:var(--tint);border-color:var(--info)}
.map-frame .map-card.past{border-color:var(--ok)}
.map-frame .map-card.observed{border-color:var(--ok)}
.map-frame .map-card.current{border-color:var(--blue)}
.map-frame .map-card.waiting{border-color:var(--warn)}
.map-frame .map-card.failed{border-color:var(--bad)}
.map-frame .map-card.recovery{border-color:var(--repair);border-style:dashed}
.map-frame .map-card.action{border-radius:3px}
.map-frame .map-card.decision{border-radius:12px;border-width:2px}
.map-legend{display:flex;flex-wrap:wrap;gap:14px;font-size:12px;font-weight:600;margin:0 0 12px}.map-legend:empty{display:none}
.map-card .react-flow__handle{opacity:0;pointer-events:none}.director-explorer .map-card{cursor:pointer}
.director-explorer .choices button[aria-pressed=true]{background:var(--tint);color:var(--info)}
.explain-step{margin:12px 0;padding:16px;border:1px solid var(--line);background:var(--raised);border-radius:10px}
.explain-step button{margin:6px 6px 0 0}
.map-frame .react-flow__attribution a{color:var(--mute)}
.map-frame .react-flow__controls button svg{fill:currentColor}
.restart{background:var(--raised);border-left:3px solid var(--warn);padding:10px 18px;margin:12px 0;border-radius:8px}
.restart h3,.restart strong{margin:0;color:var(--warn)}
.restart code{color:var(--fg)}
.health .status{justify-self:start}
.health p{color:var(--mute);font-size:13px}
.picker-evidence li{margin-block:6px}
@media(max-width:740px){.health>div:not(.bar){grid-template-columns:1fr auto}.health>div>span:last-child{grid-column:span 2}}
.picker-map h3{margin:8px 0;font-size:14px}
.picker-map .director-loop .node span{color:var(--mute)}
.picker-map .director-loop .chosen{background:var(--tint)}
.picker-map .director-loop .node b:after{display:none}
.picker-map h2{margin-block:0}
.picks .skipped,.picks .skipped a,.picks .skipped code{color:var(--mute)}
.picks .skipped{background:var(--bg);font-size:13px}
.picks .skipped>span{font-size:12px;text-align:center}
.picks .skipped small{display:block;color:var(--mute)}
.bypass .picks{max-height:420px;overflow:auto}
.bypass .picks li{padding:10px}
.picks{padding:0;list-style:none;border:1px solid var(--line);border-radius:12px;background:var(--surface);overflow:hidden}
.picks li{display:grid;grid-template-columns:46px minmax(0,1fr) auto;gap:12px;align-items:start;padding:15px 14px;overflow-wrap:anywhere}
.picks li+li{border-top:1px solid var(--line)}
.picks .first-pick{background:var(--tint);box-shadow:inset 3px 0 var(--ok)}
.rank{font-size:16px;text-align:center;color:var(--mute);font-variant-numeric:tabular-nums}
.rank b{display:block;font-size:12px}
.pick-links{display:flex;gap:4px 10px;flex-wrap:wrap}
.pick-links b{font-weight:550;flex:1 1 270px}
.pick-action,.picks small{color:var(--mute);font-size:13px;margin-top:4px}
.pick-action strong{color:var(--fg)}
@media(max-width:740px){.picks li{grid-template-columns:32px minmax(0,1fr) auto;gap:6px;padding:12px 7px}.picker-map .road{gap:18px}.picker-map .road details{padding:5px 10px}}
.road summary{color:var(--info)}
.road p{color:var(--mute)}
section[id]{scroll-margin-top:135px}

#tabs .badge{margin-left:auto;font-size:12px;font-variant-numeric:tabular-nums;color:inherit}
#tabs a{min-height:30px;padding:4px 8px;gap:8px;font-size:13px}
#tabs .group{margin:12px 8px 3px}
#tab-director{--icon:var(--director-icon,linear-gradient(black,black))}
#tab-director:before{clip-path:polygon(0 10%,100% 10%,100% 76%,57% 76%,57% 84%,75% 84%,75% 95%,25% 95%,25% 84%,43% 84%,43% 76%,0 76%,0 10%,10% 21%,10% 65%,90% 65%,90% 21%,10% 21%)}
.guide-pagination{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-top:24px;padding:18px 0;border-top:1px solid var(--line)}
.guide-pagination a:last-child{margin-left:auto;font-weight:600}
.guide-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(345px,100%),1fr));gap:16px}
.guide-grid .box{margin:0}.guide-grid a,.terms div{display:grid;gap:2px;border-top:1px solid var(--line);padding:10px 0}
.guide-grid a span,.terms dd{color:var(--mute);margin:0}.terms dt{font-weight:600}
#title a{font-size:13px}
.map-frame{overflow-anchor:none}.director-explorer .explain-step{min-height:202px}.map-frame .map-card{scroll-margin:120px 0 24px}

#data:is([data-page=runs],[data-page=jobs])>h2:first-child,#data[data-page=runners]>h2,#data[data-page=director] details>h2,#data[data-page=claims]>h2:nth-child(2){display:none}
#data[data-page=overview]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}
#data[data-page=overview]>*{grid-column:1/-1}
#data[data-page=overview] .line{padding:14px;border:1px solid var(--line);border-radius:10px;background:var(--surface);margin:5px 0}
#data[data-page=overview] .line .label{display:block;color:var(--mute);font-size:11px;margin-bottom:6px}
#data[data-page=overview] .runner{margin:4px 0}
#data[data-page=overview] .finding{margin:3px 0}
#data[data-page=overview] h2{font-size:15px}
#title h2{margin-block:4px 10px}
#title{margin-bottom:8px}
@media(min-width:861px) and (max-height:820px){
.brand{padding-block:11px}
#tabs a{min-height:26px;padding-block:2px;margin:0}
#tabs .group{margin:7px 8px 2px}
}
.map-frame .map-card>a,.map-frame .map-card>button{pointer-events:auto;cursor:pointer;height:74px;width:100%;align-content:center}
.map-frame .map-card>button[aria-pressed=true]:focus-visible{outline:2px solid var(--info)}
.map-card button small{color:inherit}

#tabs>div{flex:none}
#tabs>div:last-child{z-index:2}

#tabs{display:flex;flex-direction:column;min-height:0;overflow:auto;scrollbar-width:thin}
#tabs>div:last-child{background:var(--surface);border-top:1px solid var(--line);margin-top:8px;padding-bottom:5px}
aside{display:flex;flex-direction:column;padding-bottom:0}
.map-card>button{width:100%;text-align:left;border:0;background:transparent;display:grid;padding:9px 12px;color:inherit;line-height:1.3;gap:4px}
.map-card>button:hover{background:transparent}
.map-frame .map-card.terminal{border-radius:40px;text-align:center;padding-inline:6px}
.map-frame .map-card.outcome{--cut:polygon(0 50%,18px 0,calc(100% - 18px) 0,100% 50%,calc(100% - 18px) 100%,18px 100%);border:none;background:transparent;box-shadow:none}
.map-frame .map-card.outcome:before,.map-frame .map-card.outcome:after{content:'';position:absolute;inset:0;clip-path:var(--cut);pointer-events:none;background:var(--mute)}
.map-frame .map-card.outcome:after{inset:1.5px;background:var(--surface)}
.map-frame .map-card.outcome:is(.now,:hover,:focus-within):before{background:var(--info)}
.map-frame .map-card.outcome:is(.now,:hover,:focus-within):after{background:var(--tint)}
.map-frame .map-card.outcome.observed:before{background:var(--ok)}.map-frame .map-card.outcome.recovery:before{background:var(--repair)}
.map-frame .map-card.outcome:focus-within:after{inset:3px}
.map-frame .map-card.outcome>:is(button,a,span){position:relative;z-index:1;text-align:center;justify-items:center;clip-path:var(--cut);padding:4px 19px;font-size:13px;border-radius:0}
.map-frame .map-card.outcome small{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block;font-size:11px}
.map-frame .map-card a:focus-visible,.map-frame .map-card button:focus-visible{outline-offset:0}
@media(min-width:861px){.toggle aside{display:none}.toggle .surface{margin:0}}
@media(max-width:1120px){:root{--side:184px;--pad:16px}aside{padding-inline:7px}.signals>*{padding:10px}.signals b{font-size:13px}.node,.road>*{padding:10px}.node b{font-size:13px}.node b:before{display:none}.graph,.road{gap:28px}.graph .node:not(:last-child):after,.road>:not(:last-child):after{right:-25px}.graph .node:nth-child(n+5):not(:last-child):after{left:-25px}.graph .node:nth-child(4):not(:last-child):after{right:50%}}
@media(max-width:860px){.surface{margin:0}aside{display:none}.toggle aside{display:flex;width:218px;box-shadow:0 0 0 100vw #06081199}.signals small{letter-spacing:.5px}.signals b{font-size:12px}}
@media(max-width:740px){
:root{--pad:12px}
header{height:52px}h1{font-size:12px}
#pulse{padding-block:6px}.signals{grid-template-columns:1fr 1.35fr}.signals>a:last-child{grid-column:span 2;display:flex;gap:8px;align-items:center;border-top:1px solid var(--line);padding-block:4px}.signals>*{padding:7px}.signals b{font-size:12px;line-height:1.3}.signals small{font-size:9px}
#title h2{font-size:23px}
.graph,.road{grid-template-columns:1fr;gap:24px;padding:14px 18px}
.graph .node:nth-child(n){grid-area:auto}.graph .node:nth-child(n):not(:last-child):after,.road>:not(:last-child):after{content:'↓';top:calc(100% - 5px);right:50%;left:auto}
.node b:before{display:inline-block}
.node{gap:4px}
.action{flex-wrap:wrap}.action>div{min-width:70%}
.action>a{margin-left:auto}
td,th{padding:9px 10px}
td .clip{min-width:165px}
.choices a{padding:6px 8px}
#data .scroll:has(#sort-title) table,#data .scroll:has(#sort-title) tbody{display:block}
#data .scroll:has(#sort-title) thead{display:block;overflow:auto}
#data .scroll:has(#sort-title) tbody tr{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:12px;border-top:1px solid var(--line);white-space:normal}
#data .scroll:has(#sort-title) td{border:none;position:static;padding:0;overflow-wrap:anywhere;color:var(--mute)}
#data .scroll:has(#sort-title) td:nth-child(2){width:100%;color:var(--fg);font-weight:600}
#data .scroll:has(#sort-title) td:nth-child(5){color:var(--info)}
#data .scroll:has(#sort-title) td:nth-child(6):before{content:'Label '}
#data .scroll:has(#sort-title) td:nth-child(9):before{content:'Held by '}
}
#tab-overview{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'/%3E%3C/svg%3E")}
#tab-attention{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M12 3L2 21h20z M12 9v5m0 3v.2'/%3E%3C/svg%3E")}
#tab-workflows{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M3 3h7v7H3z M14 14h7v7h-7z M6.5 10v5q0 3 3 3H14 M14 6h6m-3-3 3 3-3 3'/%3E%3C/svg%3E")}
#tab-picker{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M3 3l7 18 2-8 8-3z M14 13l6 7 M16 2v3m6 3h-3'/%3E%3C/svg%3E")}
#tab-contributors{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M14 21v-2a6 6 0 0 0-12 0v2 M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0 M16 4a4 4 0 0 1 0 7 M17 14q5 1 5 7'/%3E%3C/svg%3E")}
#tab-runners{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M3 4h18v13H3z M12 17v4m-5 0h10 M7 8l3 2-3 2m6 0h3'/%3E%3C/svg%3E")}
#tab-jobs{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M3 7h18v13H3z M9 7V4h6v3 M3 12h18 M12 11v3'/%3E%3C/svg%3E")}
#tab-issues{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M13 12a1 1 0 1 1-2 0 1 1 0 1 1 2 0'/%3E%3C/svg%3E")}
#tab-prs{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M8 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M20 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M6 7v10 M18 17V8q0-3-3-3h-3m3-3-3 3 3 3'/%3E%3C/svg%3E")}
#tab-questions{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M4 3h16q1 0 1 2v11q0 2-2 2H9l-6 4V5q0-2 1-2 M9 8a3 3 0 1 1 4 3l-1 1m0 2v.1'/%3E%3C/svg%3E")}
#tab-decisions{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M12 2l10 10-10 10L2 12z M8 12l3 3 5-6'/%3E%3C/svg%3E")}
#tab-runs{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M10 8l6 4-6 4z'/%3E%3C/svg%3E")}
#tab-events{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M2 12h5l3-9 4 18 3-9h5'/%3E%3C/svg%3E")}
#tab-claims{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M5 10h14v11H5z M8 10V7a4 4 0 1 1 8 0v3M12 14v3'/%3E%3C/svg%3E")}
#tab-analytics{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M4 20V9m8 11V3m8 17v-6'/%3E%3C/svg%3E")}
#tab-diagnostics{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M12 3L2 21h20z M12 9v5m0 3v.2'/%3E%3C/svg%3E")}
#tab-how-it-works,#tab-concepts{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M12 6Q8 3 2 4v15q6-1 10 2 4-3 10-2V4q-6-1-10 2v15'/%3E%3C/svg%3E")}
#theme{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0 M12 1v2m0 18v2M1 12h2m18 0h2M4.2 4.2l1.5 1.5m12.6 12.6 1.5 1.5M4.2 19.8l1.5-1.5M18.3 5.7l1.5-1.5'/%3E%3C/svg%3E")}
:root[data-theme=light] #theme{--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z'/%3E%3C/svg%3E")}
.node{--glyph:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5'/%3E%3C/svg%3E")}
.graph .node:nth-child(1){--glyph:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6m-6 4h4'/%3E%3C/svg%3E");--tone:var(--blue)}
.graph .node:nth-child(2){--glyph:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M20 11a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M17 17l5 5 M7 11l3 3 5-6'/%3E%3C/svg%3E");--tone:var(--blue)}
.graph .node:nth-child(3){--glyph:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M8 3h8 M10 3v7L4 20q0 1 2 1h12q2 0 2-1l-6-10V3 M8 14h8'/%3E%3C/svg%3E");--tone:var(--bad)}
.graph .node:nth-child(4){--glyph:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M20 11a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M17 17l5 5 M7 11l3 3 5-6'/%3E%3C/svg%3E");--tone:var(--bad)}
.graph .node:nth-child(5){--glyph:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M7 6l-6 6 6 6m10-12 6 6-6 6M14 3l-4 18'/%3E%3C/svg%3E");--tone:var(--ok)}
.graph .node:nth-child(6){--glyph:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M20 11a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M17 17l5 5 M7 11l3 3 5-6'/%3E%3C/svg%3E");--tone:var(--warn)}
.graph .node:nth-child(7){--glyph:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='1.8' stroke-linejoin='round' stroke-linecap='round'%3E%3Cpath d='M8 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M8 19a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M20 15a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M6 7v10 M6 7q2 8 10 8'/%3E%3C/svg%3E");--tone:var(--info)}

.startup{max-width:1080px;overflow-wrap:anywhere;container-type:inline-size}
.startup-tree{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:32px 42px;align-items:start;margin:8px 0 30px}
.startup-tree section{--accent:var(--info);position:relative;grid-column:1;padding:13px 16px;border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:10px;background:var(--surface)}
.startup-tree .origin{background:var(--tint);border-color:var(--info)}
.startup-tree .parent{--accent:var(--blue)}
.startup-tree .child{--accent:var(--ok)}
.startup-tree .startup-branch{grid-column:2}
.startup-tree :where(section:not(.origin)):before{content:"";position:absolute;bottom:100%;height:32px;left:30px;border-left:2px solid var(--accent)}
.startup-tree :where(section:not(.origin)):after{content:"";position:absolute;bottom:100%;left:25px;border:6px solid transparent;border-top:8px solid var(--accent);border-bottom:0}
.startup-tree .startup-branch:before{left:calc(-100% - 15px);width:calc(100% + 44px);height:16px;border:solid var(--accent);border-width:2px 2px 0 0;border-radius:0 10px 0 0}
.startup-tree .parent:not(.startup-branch):not(.launch){align-self:stretch}
.startup small{color:var(--accent);font-weight:700;letter-spacing:.03em}
.startup strong{display:block;font-size:17px;margin:2px 0}
.startup .exits{display:grid;gap:5px;margin:14px 0;font-size:13px}
.startup .exits button{display:grid;grid-template-columns:1fr 1.2fr 1.25fr;align-items:center;text-align:left;gap:6px}
.startup .exits b:last-child{color:var(--info)}
.startup button[aria-pressed=true]{background:var(--tint);border-color:var(--info)}
.startup .work-branches{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;padding-top:22px;position:relative}
.startup .work-branches:before{content:"";position:absolute;left:25%;right:25%;top:10px;height:12px;border:solid var(--ok);border-width:2px 2px 0}
.startup .work-branches:after{content:"";position:absolute;left:50%;height:10px;border-left:2px solid var(--ok)}
.startup .work-branches div{padding:10px;background:var(--raised);border-radius:8px}
.startup .work-branches b{display:block;color:var(--ok)}
.startup summary{cursor:pointer;margin-top:12px}
.startup .exits button{white-space:normal;height:auto}
@container(max-width:650px){
.startup-tree{grid-template-columns:1fr;margin-left:16px;gap:22px}
.startup-tree .startup-branch{grid-column:1;margin-left:22px}
.startup-tree :where(section:not(.origin)):before{height:22px}
.startup-tree .direct{grid-row:3}
.startup-tree .direct,.startup-tree .child{margin-left:24px}
.startup-tree .startup-branch.parent{margin-left:0}
.startup-tree :is(.direct,.child):before{left:-43px;top:-12px;bottom:-13px;height:auto;width:48px;border:solid var(--blue);border-width:2px 0 0 2px;border-radius:10px 0 0 0}
.startup-tree :is(.direct,.child):after{top:18px;left:-12px;bottom:auto;transform:rotate(-90deg)}

.startup-tree :is(.direct,.child) small:before{content:"";position:absolute;top:21px;left:-42px;width:33px;border-top:2px solid var(--accent)}
.startup-tree :is(.role,.launch):before{height:22px}.startup-tree :is(.role,.launch) strong:after{content:"";position:absolute;top:100%;left:30px;height:13px;border-left:2px solid var(--blue)}
.startup-tree .parent:not(.launch):before{left:-18px;width:48px;height:9px;border:solid var(--blue);border-width:2px 2px 0 0;bottom:100%;border-radius:0 6px 0 0}
.startup-tree .parent:not(.launch):after{bottom:100%}
}
`;
