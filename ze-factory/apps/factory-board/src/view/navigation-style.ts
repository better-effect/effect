export const NAVIGATION_CSS = `#tabs .badge{margin-left:auto;font-size:12px;font-variant-numeric:tabular-nums;color:inherit}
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
