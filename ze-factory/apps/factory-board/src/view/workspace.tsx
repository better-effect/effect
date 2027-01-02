import { WORKFLOWS, workflowCheck, KINDS, FLOWS } from '@better-effect/tools-pick/workflows';
import { detailLevels, detailOf } from './detail.ts';
import { workflowHome, workflowTrail, processExplorer } from './explorer.tsx';
import { Sequence } from './canvas.tsx';
import { useState, type ReactNode } from 'react';
import { list } from './ui.tsx';
import { forks, routeSteps, stageGuide, stepGuide } from './stages.tsx';
import { REQUIRED_INPUTS } from '@better-effect/zf-process-rules';
import { pickerOptions } from './picker-flow.tsx';
import { forecast } from '../model/forecast.ts';
import type { ForecastRow } from '../model/forecast.ts';
import { link, table, sinceAt } from './ui.tsx';
import { journeyLink, issueLink, cardKey } from './runners.tsx';
import { levelBadge } from './diagnostics.tsx';
import { ruleTodo } from '../model/rules.ts';
import { matchesKind, pressureOf, priorityOf, workRows } from '../model/workflow.ts';
import type { WorkKind, Flow } from '@better-effect/tools-pick/workflows';
import type { Catalog, Workspace, WorkRow } from '../model/workflow.ts';
import type { FactoryBoardState } from '../model/types.ts';
import type { BoardView } from './route.ts';

const LABELS: Readonly<Record<string, string>> = Object.freeze({
  plan: 'Plan',
  'plan-review': 'Plan review',
  red: 'Red · Write tests',
  'red-review': 'Review tests',
  green: 'Green · Fix code',
  'code-review': 'Code review',
  merge: 'Merge',
  decide: 'Decide',
  approval: 'Human approval',
  'no stage': 'No stage',
});
const WHY: Readonly<Record<string, string>> = Object.freeze({
  plan: 'Write the plan and define what will prove the change.',
  'plan-review': 'Check the plan and whether new failing tests are necessary.',
  red: 'Write tests that fail before the change.',
  'red-review': 'Verify the failure and freeze the approved test baseline.',
  green: 'Implement the change against the approved tests.',
  'code-review': 'Review the implementation, current head and checks.',
  merge: 'Check the approved head and queue an eligible change.',
  decide: 'Two AI reviewers vote independently.',
  approval: 'A person accepts or rejects an agreed decision.',
});
function inputEvidence(stage: string): string {
  const inputs = REQUIRED_INPUTS.filter((input) => input.states.some((s) => s === stage)).map(
    (input) => input.what,
  );
  return inputs.length
    ? 'Required inputs · ' + inputs.join(' · ')
    : 'Check the latest issue history and route below.';
}
function name(s: string): string {
  return LABELS[s] ?? s;
}
function href(tab: string, fields: Record<string, string> = {}): string {
  return `?${new URLSearchParams(fields).toString()}#/${tab}`;
}
function jump(
  tab: string,
  title: ReactNode,
  fields: Record<string, string> = {},
  cls = '',
): ReactNode {
  return (
    <a className={cls} href={href(tab, fields)}>
      {title}
    </a>
  );
}
function flowName(params: URLSearchParams): Flow {
  return FLOWS.find((f) => f === params.get('flow')) ?? 'Delivery';
}
function number(n: number): string {
  return String(n);
}
function stamp(at: number, now: number): ReactNode {
  return <>{sinceAt(at, now)} ago</>;
}
function message(ws: Workspace, now: number): ReactNode {
  if (ws.catalog && !ws.catalogError) return null;
  const note = ws.catalogError === true ? 'Issue refresh failed. ' : '';
  const pending =
    ws.catalogError === true
      ? 'Showing linked PRs only.'
      : 'Reading open issues… Showing linked PRs only.';
  return (
    <p className="meta">
      {note}
      {ws.catalog ? <>Showing previous data from {stamp(ws.catalog.at, now)}</> : pending}
    </p>
  );
}
function reasons(r: WorkRow): ReactNode {
  return r.reasons.length > 0 ? <span className="danger">{r.reasons.join(' · ')}</span> : '—';
}
function tickets(
  rows: readonly WorkRow[],
  page: number,
  tab: string,
  params: URLSearchParams,
): ReactNode {
  if (rows.length === 0) return <p className="empty">No work matches these filters.</p>;
  const size = 40,
    end = Math.ceil(rows.length / size);
  const index = Math.max(1, Math.min(end, Number.isSafeInteger(page) ? page : 1));
  const move = (i: number, label: string): ReactNode =>
    jump(tab, label, { ...Object.fromEntries(params), page: String(i) });
  const pager =
    end > 1 ? (
      <div className="pager">
        {index > 1 ? move(index - 1, '← Previous') : ''} {number(index)} / {number(end)}{' '}
        {index < end ? move(index + 1, 'Next →') : ''}
      </div>
    ) : (
      ''
    );
  return (
    <>
      {table(
        ['Issue / PR', 'Stage', 'Priority', 'Needs attention', 'PRs', 'Dependencies', 'Blocks'],
        rows.slice((index - 1) * size, index * size).map((r) => {
          const issue = r.issue,
            pr = r.pulls[0];
          const fallback = pr ? (
            <>
              {link(pr.url, `#${number(pr.number)}`)}
              {journeyLink(pr.number)} {pr.title}
            </>
          ) : (
            '—'
          );
          const title = issue ? (
            <>
              {issueLink(issue.number)} {issue.title}
            </>
          ) : (
            fallback
          );
          return [
            <span className="subject">{title}</span>,
            name(r.stage),
            issue ? priorityOf(issue) : '—',
            reasons(r),
            r.pulls.length === 0
              ? '—'
              : list(
                  r.pulls.map((p) => (
                    <>
                      {link(p.url, `#${number(p.number)}`)}
                      {journeyLink(p.number)}
                    </>
                  )),
                  ' ',
                ),
            issue ? number(issue.blockedBy) : '—',
            issue ? number(issue.blocking) : '—',
          ];
        }),
      )}
      {pager}
    </>
  );
}
function ranked(rows: readonly WorkRow[], ws: Workspace): WorkRow[] {
  const order = ws.catalog?.priorities ?? [];
  const rank = (r: WorkRow): number => {
    const i = r.issue ? order.indexOf(`priority:${priorityOf(r.issue)}`) : -1;
    return i < 0 ? order.length : i;
  };
  return rows.toSorted((a, b) => {
    const delta = Number(b.reasons.length > 0) - Number(a.reasons.length > 0);
    if (delta !== 0) return delta;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return (b.issue?.blocking ?? 0) - (a.issue?.blocking ?? 0);
  });
}
export function pulse(
  state: FactoryBoardState,
  ws: Workspace,
  loaded: boolean,
  stale: boolean,
): ReactNode {
  const rows = workRows(state, ws.catalog);
  const peak = pressureOf(rows);
  const high = state.findings.filter((f) => f.level === 'HIGH').length;
  const flag = stale || ws.catalogError === true ? 'Stale · ' : '';
  const people =
    state.head.questionsWaiting === undefined ? '?' : number(state.head.questionsWaiting);
  const waiting = ws.catalog ? number(rows.filter(needsPerson).length) : people;
  const alert = loaded ? `${number(high)} high · ${waiting} waiting` : 'Reading…';
  const worker = loaded
    ? `${number(state.head.slotsWork)} working · ${number(state.head.slotsIdle)} idle`
    : 'Reading…';
  return (
    <div className="signals">
      {jump(
        'attention',
        <>
          <small>{flag}Needs attention</small>
          <b>{alert}</b>
        </>,
        {},
        high > 0 ? 'alert' : '',
      )}
      {pressureLink(peak, loaded, ws.catalog === undefined)}
      {jump(
        'contributors',
        <>
          <small>Workers · {loaded ? number(state.contributors.length) : '…'} contributors</small>
          <b>{worker}</b>
        </>,
      )}
    </div>
  );
}
function pressureLink(
  peak: ReturnType<typeof pressureOf>,
  loaded: boolean,
  partial: boolean,
): ReactNode {
  if (!peak)
    return (
      <span>
        <small>Workflow</small>
        <b>{loaded ? 'No staged work' : 'Reading stages…'}</b>
      </span>
    );
  const label = peak.blocked > 0 ? 'Bottleneck' : 'Largest queue';
  const text =
    peak.blocked > 0
      ? `${number(peak.blocked)} of ${number(peak.open)} flagged`
      : `${number(peak.open)} open`;
  return jump(
    'workflows',
    <>
      <small>
        {label} · {peak.flow}
        {partial ? ' · PRs only' : ''}
      </small>
      <b>
        {name(peak.stage)} · {text}
      </b>
    </>,
    { flow: peak.flow, node: peak.stage, detail: 'Advanced' },
    'pressure',
  );
}
export function contributors(state: FactoryBoardState): ReactNode {
  const list = state.contributors.map((login) => {
    const cards = state.runners.filter((c) => c.login === login);
    const count = (s: string): string =>
      number(cards.flatMap((c) => c.rows).filter((r) => r.status === s).length);
    return [
      jump('runners', `@${login}`, { contributor: login }),
      count('WORKS'),
      count('IDLE'),
      count('EXPIRED'),
      number(cards.filter((c) => c.status === 'RUNS').length),
      jump('prs', number(state.pulls.filter((p) => p.author === login).length), { author: login }),
      jump('runs', number(state.runs.filter((r) => r.login === login).length), {
        contributor: login,
      }),
    ];
  });
  const workers = state.runners.flatMap((c) =>
    c.rows
      .filter((r) => r.status === 'WORKS')
      .map((r) => [
        <a href={`#/runners/${cardKey(c)}`}>
          {c.login} / {c.machine ?? 'unknown'}
        </a>,
        r.slot,
        r.issue !== undefined ? issueLink(r.issue) : '—',
        r.stage ?? '—',
        r.step ?? '—',
        r.model,
      ]),
  );
  return (
    <>
      <p className="meta">
        Select your name to see why each worker is busy, idle or stopped. The worker list below
        shows active reservations.
      </p>
      {table(['Contributor', 'Working', 'Idle', 'Expired', 'Live runners', 'PRs', 'Runs'], list)}
      <h2>Workers reporting work</h2>
      {workers.length > 0 ? (
        table(['Contributor / machine', 'Slot', 'Issue', 'Stage', 'Step', 'Model'], workers)
      ) : (
        <p>No working slots reported.</p>
      )}
    </>
  );
}
export function needsPerson(r: WorkRow): boolean {
  return (
    r.reasons.includes('Needs answer') ||
    r.stage === 'approval' ||
    (r.flow === 'System change' && r.stage === 'merge')
  );
}
function attention(
  state: FactoryBoardState,
  rows: readonly WorkRow[],
  ws: Workspace,
  now: number,
  params: URLSearchParams,
): ReactNode {
  const waits = rows.filter(needsPerson);
  const findings = state.findings.filter((f) => f.level === 'HIGH');
  const errors = rows.filter((r) => r.reasons.length > 0 && !waits.includes(r));
  const cards = list(
    findings.map((f) => (
      <div className="action">
        {levelBadge(f.level)}
        <div>
          <b>{f.text}</b>
          <p>{ruleTodo(f.rule)}</p>
        </div>
        {link(f.url, 'Evidence ↗')}
      </div>
    )),
  );
  const group = params.get('focus') === 'checks' ? 'checks' : 'human';
  return (
    <>
      <h2>Urgent warnings · {number(findings.length)}</h2>
      {cards !== '' ? cards : <p>No urgent warnings right now.</p>}
      {jump('diagnostics', 'All diagnostics →')}
      <div className="choices">
        {jump(
          'attention',
          `Waiting for people · ${number(waits.length)}`,
          {},
          group === 'human' ? 'on' : '',
        )}
        {jump(
          'attention',
          `Other blockers · ${number(errors.length)}`,
          { focus: 'checks' },
          group === 'checks' ? 'on' : '',
        )}
      </div>
      {message(ws, now)}
      {tickets(
        ranked(group === 'checks' ? errors : waits, ws),
        Number(params.get('page')),
        'attention',
        params,
      )}
    </>
  );
}
function ruleList(ws: Workspace, key: string): ReactNode {
  const lines = ws.catalog?.routes[key];
  if (!Array.isArray(lines) || lines.length === 0) return '';
  return (
    <details>
      <summary>
        {key.replaceAll('-', ' ')} · {number(lines.length)} conditions in order
      </summary>
      <ol>{list(lines.map((l: string) => <li>{l}</li>))}</ol>
    </details>
  );
}
function itemCount(count: number): string {
  return count === 1 ? '1 item' : `${number(count)} items`;
}
export function workflowReference(
  state: FactoryBoardState,
  ws: Workspace,
  params: URLSearchParams,
): ReactNode {
  const flow = flowName(params);
  const available = pathOf(flow);
  const stage = available.find((s) => s === params.get('node')) ?? available[0];
  if (!stage) return <p>{FLOW_TEXT[flow]}</p>;
  const rows = workRows(state, ws.catalog).filter((r) => r.stage === stage && r.flow === flow);
  const steps = [
    ...new Set([
      ...routeSteps(stage),
      ...state.runners.flatMap((c) =>
        c.rows.flatMap((s) =>
          s.stage === stage &&
          s.step !== undefined &&
          s.status === 'WORKS' &&
          rows.some((r) => r.issue?.number === s.issue)
            ? [s.step]
            : [],
        ),
      ),
    ]),
  ];
  return (
    <section className="box">
      <h3>
        {flow} · {name(stage)}
      </h3>
      <nav className="stage-links" aria-label="Stage instructions">
        {available.map((s) => (
          <a
            key={s}
            aria-current={s === stage ? 'step' : undefined}
            href={href('how-it-works/workflows', { flow, node: s })}
          >
            {name(s)}
          </a>
        ))}
      </nav>
      {stageGuide(stage, flow)}
      {stepGuide(steps, false)}
      <a
        href={href('workflows', {
          flow,
          detail: 'Advanced',
          node: stage,
          kind: params.get('kind') ?? '',
        })}
      >
        View {name(stage)} outcomes →
      </a>
    </section>
  );
}
function inspector(
  stage: string,
  flow: Flow,
  ws: Workspace,
  counts: Record<string, number>,
  kind: string,
  detail: string,
): ReactNode {
  const advanced = detail === 'Advanced';
  const staged = pathOf(flow).includes(stage);
  return (
    <section className="stage-inspector">
      {advanced && advancedFacts(stage, ws, flow)}
      {staged && forks(stage, flow, '', '', counts, { kind, detail })}
    </section>
  );
}
const MORE: Readonly<Record<string, string>> = Object.freeze({
  plan: 'in-plan-by-kind-of-issue',
  'plan-review': 'in-plan-review-by-conclusion',
  green: 'in-green-by-kind-of-plan',
  red: 'in-red-by-kind-of-plan',
  merge: 'in-merge-after-an-ejection',
});
function advancedFacts(stage: string, ws: Workspace, flow: Flow): ReactNode {
  if (stage === 'conflicting stages')
    return (
      <p>
        Multiple stage labels are present. Check the latest marker before correcting the routing
        label.
      </p>
    );
  if (flow === 'Process' && stage === 'no stage')
    return (
      <p>
        <code>process</code> or <code>kind:process-polish</code> identifies the work. The route
        below describes actions, with no stage label for individual steps.
      </p>
    );
  if (flow === 'Tracking' || flow === 'Unclassified')
    return (
      <p>
        {FLOW_TEXT[flow]}{' '}
        {stage === 'no stage' ? 'No stage label is present.' : 'Reported stage · ' + stage}
      </p>
    );
  if (flow === 'Decision')
    return (
      <p>
        {stage === 'decide'
          ? 'Two AI reviewers each choose an option without seeing the other’s vote. They must come from different companies. Neither can come from the company behind the AI that asked the question.'
          : stage === 'approval'
            ? 'The reviewers have made a recommendation. A person must accept or reject it before the issue can close.'
            : 'This decision has no stage yet. Check its history to see whether voting has started.'}
      </p>
    );

  return (
    <>
      <div className="note">
        {stage === 'no stage' ? (
          'No routing label. Marker history is required before calling this backlog.'
        ) : (
          <>
            Routing label <code>stage:{stage}</code> ·{' '}
            {ruleMeta(ws, stage, ws.catalog?.order.indexOf(stage) ?? -1)}
            <br />
            {inputEvidence(stage)}
          </>
        )}
      </div>
    </>
  );
}
const FLOW_TEXT: Record<Flow, string> = Object.freeze({
  Delivery:
    'Intake includes new requests and work missing its stage label. Select any stage to see its items.',
  Process:
    'These tasks improve how the factory works. The diagram shows the usual checks. GitHub does not track each one separately.',
  Decision:
    'Two AI reviewers vote separately. If they agree, a person checks their choice. If they disagree, the owner decides.',
  'System change':
    'These changes affect the checks that protect the factory. A person must merge the approved change.',
  Tracking: 'Epics, tracking pages and shared logs are outside the worker queue.',
  Unclassified:
    'The labels do not tell us which path this work follows. Check the latest comments for progress.',
});
function pathOf(flow: Flow): readonly string[] {
  return flow === 'Unclassified' ? [] : WORKFLOWS[flow].stages;
}
function selectedStage(
  keys: readonly string[],
  selected: readonly WorkRow[],
  params: URLSearchParams,
): string {
  return (
    keys.find((k) => k === params.get('node')) ??
    pressureOf(selected)?.stage ??
    (selected.some((r) => r.stage === 'no stage')
      ? 'no stage'
      : keys.find((k) => k !== 'no stage')) ??
    'no stage'
  );
}
function ruleMeta(ws: Workspace, s: string, rank: number): ReactNode {
  if (!ws.catalog) return <small>Rank unavailable</small>;
  const count = ws.catalog.routes[s]?.length;
  const label = rank < 0 ? 'Outside pick order' : `Stage priority ${number(rank + 1)}`;
  return (
    <small>
      {label}
      {count === undefined ? '' : ` · ${number(count)} rules`}
    </small>
  );
}
const KIND_TEXT: Record<WorkKind, string> = Object.freeze({
  'Bug fixes':
    'Matches fix, bugfix or bug title prefixes and bug labels. The issue’s routing label determines the next step. Plan review decides whether a regression test is needed.',
  'Tech debt':
    'Matches explicit mentions of tech debt or technical debt in titles, labels or issue bodies. Deferred work is filed as a linked P2 issue without a stage. The triage job routes it into delivery.',
  Hotfixes:
    'Hotfixes outrank P0 and bypass work limits. Workers finish their current step first. A free worker checks for missing stages and can start planning a new unblocked hotfix. Open PRs can still go first.',
  Refactors:
    'Matches the refactor title prefix. Only work explicitly mentioning debt also appears under Tech debt.',
  Features: 'Matches the feat title prefix. The workflow and stage come from issue labels.',
  Tooling: 'Matches kind:tooling. The stage and review requirements depend on the issue’s route.',
});
function workflows(
  all: readonly WorkRow[],
  ws: Workspace,
  now: number,
  params: URLSearchParams,
): ReactNode {
  const process = params.get('process');
  if (process && !process.startsWith('team/')) return processExplorer(process, params);
  if (!params.has('kind') && !params.has('node') && !params.has('flow'))
    return (
      <>
        {message(ws, now)}
        {workflowHome(all, !!ws.catalog)}
      </>
    );
  const kind = KINDS.find((k) => k === params.get('kind'));
  const rows = kind !== undefined ? all.filter((r) => matchesKind(r, kind)) : all;
  const detail = detailOf(params) ?? 'Overview';
  const routes = FLOWS.filter((f) => rows.some((r) => r.flow === f));
  const flow = kind && !params.has('flow') ? (routes[0] ?? 'Delivery') : flowName(params);
  return (
    <>
      <div className="bar">
        {workflowTrail()}
        {kind && (
          <details className="kind-info">
            <summary>About {kind.toLowerCase()}</summary>
            {KIND_TEXT[kind]}
          </details>
        )}
      </div>
      {workflowGraph(rows, ws, now, params, flow, detail, kind ?? '')}
    </>
  );
}
function ReferencePath({
  flow,
  stage,
  kind,
  count,
  advanced,
}: {
  flow: Flow;
  stage: string;
  kind: string;
  count: number;
  advanced: boolean;
}) {
  const [index, select] = useState(0);
  const steps: readonly (readonly [string, string])[] =
    flow === 'Process'
      ? [
          ['Route request', 'Identify which workflow or instruction the request changes.'],
          ['Check schema', 'Check that the updated process has all required fields.'],
          ['Check links', 'Check that references point to existing instructions and steps.'],
          ['Run agent evals', 'Exercise the updated instructions with representative tasks.'],
          ['Report gaps', 'Record anything the checks missed or could not verify.'],
        ]
      : flow === 'Tracking'
        ? [
            [
              'Tracking issue',
              'This record groups work. The picker considers individual tasks separately.',
            ],
            [
              'Inspect linked issues',
              'Open the journey for the parent and follow the child issue links.',
            ],
            [
              'Check child progress',
              'Look at completed children and outstanding blockers on the parent.',
            ],
          ]
        : stage === 'conflicting stages'
          ? [
              ['Multiple labels', 'More than one stage label is present.'],
              [
                'Inspect the last handoff',
                'Check the latest workflow event on the issue and its linked PR.',
              ],
              ['Resolve the conflict', 'Confirm the correct stage before changing any labels.'],
            ]
          : stage === 'no stage' && (kind === 'Hotfixes' || pathOf(flow).length)
            ? [
                [
                  kind === 'Hotfixes' ? 'Unstaged hotfix' : 'Intake',
                  'The issue has no stage label. It may be new or have previous work.',
                ],
                [
                  'Check workflow history',
                  'The picker looks for previous handoffs and reviews. A claim or a hold can prevent repair.',
                ],
                [
                  'Restore or triage',
                  'A clear history can restore the stage. A new unblocked hotfix without a PR can enter planning. Other new requests wait for triage.',
                ],
              ]
            : [
                ['Check issue labels', 'The current labels do not establish a workflow.'],
                [
                  'Read workflow history',
                  'Open a journey to check for earlier handoffs, reviews and linked work.',
                ],
                ['Confirm the route', 'Determine the correct workflow before assigning a stage.'],
              ];
  return (
    <>
      <Sequence
        choose={(id) => select(Number(id))}
        items={steps.map(([title, hint], i) => ({
          title,
          hint,
          shape: i === 1 ? 'outcome' : 'action',
          subtitle:
            i === 0
              ? itemCount(count)
              : advanced && flow === 'Process'
                ? 'process-docs-by-request'
                : '',
          tone: i === index ? 'now' : '',
        }))}
      />
      <p aria-live="polite">
        <b>{steps[index]?.[0]}</b> · {steps[index]?.[1]}
      </p>
    </>
  );
}
function workflowGraph(
  rows: readonly WorkRow[],
  ws: Workspace,
  now: number,
  params: URLSearchParams,
  flow: Flow,
  detail: string,
  kind: string,
): ReactNode {
  const selected = rows.filter((r) => r.flow === flow);
  const variant = KINDS.find((k) => k === kind);
  const policy = flow === 'Delivery' || flow === 'Unclassified' ? (variant ?? 'Delivery') : flow;
  const hasIntake =
    flow === 'Delivery' ||
    flow === 'System change' ||
    (flow === 'Decision' && selected.some((r) => r.stage === 'no stage'));
  const processOnly = flow === 'Process' && !selected.some((r) => pathOf(flow).includes(r.stage));
  const predefined = processOnly
    ? []
    : hasIntake || flow === 'Process'
      ? ['no stage', ...pathOf(flow)]
      : pathOf(flow);
  const displayName = (key: string) =>
    key !== 'no stage'
      ? name(key)
      : hasIntake
        ? 'Intake'
        : flow === 'Tracking'
          ? 'Tracking records'
          : flow === 'Process'
            ? 'Process requests'
            : 'Unclassified work';
  const intakeText =
    'Items without a stage label. New requests wait for triage. The picker checks history to recover interrupted work and can start an unblocked new hotfix in planning.';

  const keys = [...new Set([...predefined, ...selected.map((r) => r.stage)])];
  const stage = selectedStage(keys, selected, params);
  const current = selected.filter((r) => r.stage === stage);
  const levels = detailLevels.map((level) => (
    <a
      key={level}
      aria-current={detail === level ? 'page' : undefined}
      className={detail === level ? 'on' : ''}
      href={href('workflows', { flow, detail: level, node: stage, kind })}
    >
      {level}
    </a>
  ));
  const urlFor = (node: string) => href('workflows', { flow, detail, node, kind });
  const overview = detail === 'Overview';
  const routes = FLOWS.filter((f) => rows.some((r) => r.flow === f));
  const across = kind !== '' && !params.has('flow') && !params.has('node');
  const route = (
    <ReferencePath
      key={flow + stage + kind}
      flow={flow}
      stage={stage}
      kind={kind}
      count={current.length}
      advanced={detail === 'Advanced'}
    />
  );
  const outside = flow === 'Tracking' || processOnly || flow === 'Unclassified';
  const counts = Object.fromEntries(
    keys.map((s) => [s, selected.filter((r) => r.stage === s).length]),
  );
  const items = predefined.map((s) => {
    const blocked = selected.filter((r) => r.stage === s && r.reasons.length).length;
    return {
      title:
        flow === 'System change' && s === 'merge'
          ? 'Human merge'
          : (WORKFLOWS[policy].steps[s] ?? displayName(s)),
      shape: s === 'no stage' ? ('terminal' as const) : ('stage' as const),
      subtitle: number(counts[s] ?? 0) + ' open · ' + number(blocked) + ' flagged',
      hint: s === 'no stage' ? intakeText : workflowCheck(policy, s, kind === 'Hotfixes'),
      tone: s === stage ? 'now' : blocked ? 'waiting' : '',
      href: href('workflows', { flow, detail, node: s, kind }),
    };
  });
  const shown = across ? rows : current;
  const priorities =
    ws.catalog?.priorities
      .map((label) => ({
        label,
        count: shown.filter((r) => r.issue && 'priority:' + priorityOf(r.issue) === label).length,
      }))
      .filter((p) => p.count) ?? [];
  const path = items.length ? <Sequence items={items} /> : null;
  const others = keys.filter((k) => !predefined.includes(k));
  return (
    <>
      <section className="box">
        <div className="bar">
          <h2>{kind ? kind + ' · ' + flow : flow + ' workflow'}</h2>
          <nav aria-label="Workflow detail" className="choices">
            {levels}
          </nav>
        </div>
        {kind && routes.length > 1 && (
          <nav aria-label="Routes for this work type" className="route-links">
            Also in {kind.toLowerCase()}
            {routes
              .filter((f) => f !== flow)
              .map((f) => (
                <a key={f} href={href('workflows', { detail, flow: f, kind })}>
                  {f} · {rows.filter((r) => r.flow === f).length}
                </a>
              ))}
          </nav>
        )}
        {variant && (
          <p>
            <b>{WORKFLOWS[variant].goal}</b> · {WORKFLOWS[variant].proof}
          </p>
        )}
        {overview ? (
          <>
            <p>{stage === 'no stage' && hasIntake ? intakeText : FLOW_TEXT[flow]}</p>
            {path ?? route}
            {others.length > 0 && (!outside || keys.length > 1) && (
              <nav className="stage-links" aria-label="Other routing labels">
                {others.map((k) => (
                  <a key={k} href={urlFor(k)}>
                    {displayName(k)} · {counts[k]}
                  </a>
                ))}
              </nav>
            )}
          </>
        ) : (
          <>
            <div className="stage-switch">
              <strong>{displayName(stage)} · What happens next?</strong>
              {pathOf(flow).includes(stage) && (
                <a href={href('how-it-works/workflows', { flow, node: stage, kind })}>
                  Stage instructions →
                </a>
              )}
            </div>
            {keys.length > 1 && (
              <nav className="stage-links" aria-label="Select stage">
                {keys.map((k) => (
                  <a key={k} href={urlFor(k)} aria-current={k === stage ? 'step' : undefined}>
                    {displayName(k)} <small>{counts[k]}</small>
                  </a>
                ))}
              </nav>
            )}
            {outside || !pathOf(flow).includes(stage) ? route : null}
            {pathOf(flow).includes(stage) && flow !== 'Decision' && (
              <p>{workflowCheck(policy, stage, kind === 'Hotfixes')}</p>
            )}
            {inspector(stage, flow, ws, counts, kind, detail)}
            {detail === 'Advanced' && (
              <details className="technical-reference">
                <summary>How the factory tracks this stage</summary>
                {flow === 'Decision' && (
                  <p>
                    GitHub labels · <code>kind:decision</code>{' '}
                    {stage === 'no stage' ? 'No stage label' : <code>stage:{stage}</code>} ·{' '}
                    {ruleMeta(ws, stage, ws.catalog?.order.indexOf(stage) ?? -1)}
                  </p>
                )}
                {ruleList(ws, stage)}
                {ruleList(ws, MORE[stage] ?? '')}
                {flow === 'Process' && ruleList(ws, 'process-docs-by-request')}
                {pathOf(flow).includes(stage) && stepGuide(routeSteps(stage), true)}
              </details>
            )}
          </>
        )}
        {message(ws, now)}
      </section>
      <div className="bar work-list-title">
        <h3>
          {across ? kind + ' · All stages' : displayName(stage)} · {itemCount(shown.length)}
        </h3>
        {priorities.length > 0 && (
          <span className="meta">
            {priorities.map((p) => p.label.slice(9) + ' · ' + String(p.count)).join('  /  ')}
          </span>
        )}
        {overview && (
          <a href={href('workflows', { flow, detail: 'Advanced', node: stage, kind })}>
            Explore this stage →
          </a>
        )}
        {kind && !across && (
          <a href={href('workflows', { detail, kind })}>
            All {kind.toLowerCase()} · {rows.length}
          </a>
        )}
      </div>
      {tickets(ranked(shown, ws), Number(params.get('page')), 'workflows', params)}
    </>
  );
}
function pickLinks(row: ForecastRow): ReactNode {
  const prs = list(
    row.pulls.map((p) => {
      const failed = p.failedChecks ?? 0;
      const checks = failed > 0 ? <small> · {number(failed)} failed</small> : '';
      return (
        <span>
          {link(p.url, `PR #${number(p.number)}`)}
          {journeyLink(p.number)}
          {checks}
        </span>
      );
    }),
    ' ',
  );
  const issue = row.issue ? issueLink(row.issue.number) : '';
  const title = row.issue?.title ?? row.pulls[0]?.title ?? '';
  return (
    <div className="pick-links">
      {prs}
      {issue}
      <b>{title}</b>
    </div>
  );
}
function skippedRow(row: ForecastRow): ReactNode {
  const guidance =
    row.skip === 'No stage label'
      ? row.priority === 'hotfix'
        ? ' · A free runner checks history first. A new unblocked hotfix without a PR enters planning after verification.'
        : ' · A free runner checks history for a recoverable stage. Ordinary backlog waits for intake.'
      : '';
  return (
    <li className="skipped">
      <span>Skip</span>
      <div>
        {pickLinks(row)}
        <small>
          {name(row.stage)} · {row.skip ?? ''}
          {guidance}
        </small>
      </div>
      <code>{row.priority}</code>
    </li>
  );
}
function skippedList(rows: readonly ForecastRow[], catalog: Catalog): ReactNode {
  if (rows.length === 0) return '';
  const priority = (r: ForecastRow): number => {
    const index = catalog.priorities.indexOf(`priority:${r.priority}`);
    return index < 0 ? catalog.priorities.length : index;
  };
  const sorted = rows.toSorted((a, b) =>
    priority(a) !== priority(b) ? priority(a) - priority(b) : b.pulls.length - a.pulls.length,
  );
  const groups = new Map<string, ForecastRow[]>();
  for (const row of sorted) {
    const label = row.priority;
    const group = groups.get(label) ?? [];
    group.push(row);
    groups.set(label, group);
  }
  return (
    <section className="bypass">
      <strong>Skipped · {number(rows.length)}</strong>
      <p className="meta">
        Already in progress or missing a requirement. Expand a priority for the reason on each item.
      </p>
      <div>{list([...groups].map(([label, items]) => skipGroup(label, items)))}</div>
    </section>
  );
}
function skipGroup(label: string, items: readonly ForecastRow[]): ReactNode {
  const missing = items.filter((i) => i.stage === 'no stage').length;
  const summary = missing === 0 ? '' : ` · ${number(missing)} without a stage`;
  return (
    <details>
      <summary>
        {label} · {number(items.length)}
        {summary}
      </summary>
      <ol className="picks">{list(items.map(skippedRow))}</ol>
    </details>
  );
}
function verifiedLabel(catalog: Catalog): string {
  if (catalog.verified !== true) return 'First estimate · Checking who is busy and what is blocked';
  if ((catalog.poolSize ?? 0) === 0) return 'Estimate only · No free workers reported';
  return `Checked for ${number(catalog.poolSize ?? 0)} idle ${catalog.poolSize === 1 ? 'worker' : 'workers'}`;
}
function rankFacts(row: ForecastRow): string {
  const issue = row.issue;
  if (!issue) return '';
  const facts = [row.pulls.length > 0 ? 'Open PR' : 'No PR', `Blocks ${number(issue.blocking)}`];
  if (issue.held === true) facts.push('Waiting for room in the next stage');
  if (issue.checked !== true && issue.blockedBy > 0) facts.push('Dependency check required');
  if (issue.checked !== true && issue.claimRef === true) facts.push('Claim needs verification');
  if (issue.createdAt !== undefined) facts.push(`Opened ${issue.createdAt.slice(0, 10)}`);
  if (issue.eligible !== undefined) facts.push(`Can take this · ${issue.eligible.join(', ')}`);
  return facts.join(' · ');
}
function pickItem(row: ForecastRow, rank: number, confirmed: boolean): ReactNode {
  const action = row.repair < 2 ? 'Fix failing CI' : (WHY[row.stage] ?? 'Inspect issue history');
  const badge = confirmed && rank === 1 ? <b className="good">Next</b> : '';
  return (
    <li className={confirmed && rank === 1 ? 'first-pick' : ''}>
      <div className="rank">
        {number(rank)}
        {badge}
      </div>
      <div>
        {pickLinks(row)}
        <div className="pick-action">
          <strong>{name(row.stage)}</strong> · {action}
        </div>
        <div className="why-pick">
          {row.issue?.explanation ?? 'Picker order'} · {rankFacts(row)}
        </div>
      </div>
      <code>{row.priority}</code>
    </li>
  );
}
function sharedOrder(
  state: FactoryBoardState,
  ws: Workspace,
  now: number,
  params: URLSearchParams,
): ReactNode {
  if (!ws.catalog)
    return ws.catalogError === true ? (
      <p className="cause">Issue list unavailable. Retrying shortly.</p>
    ) : (
      <p role="status">Reading open issues and PRs…</p>
    );
  const rows = forecast(state, ws.catalog);
  const confirmed = ws.catalog.verified === true;
  const ready = rows.filter((r) => r.skip === undefined && r.issue?.checked === true);
  const pending = rows.filter(
    (r) => r.issue !== undefined && r.skip === undefined && r.issue.checked !== true,
  );
  const skipped = rows.filter((r) => r.issue !== undefined && r.skip !== undefined);
  const unmatched = rows.filter((r) => !r.issue);
  const unlinked = unmatched.length ? (
    <details>
      <summary>PRs outside the picker report · {number(unmatched.length)}</summary>
      <ol className="picks">{list(unmatched.map((r) => <li>{pickLinks(r)}</li>))}</ol>
    </details>
  ) : (
    ''
  );
  const show = params.get('skipped') !== 'hide';
  const toggle = jump('picker', show ? 'Hide skipped' : 'Show skipped', {
    ...pickerOptions(params),
    skipped: show ? 'hide' : 'show',
  });
  const visible = ready.slice(0, 10).map((row, i) => pickItem(row, i + 1, confirmed));
  const gray = skipped.filter((row) => row.priority === 'hotfix' || row.repair < 2).slice(0, 3);
  if (show) visible.splice(1, 0, ...gray.map(skippedRow));
  const rest = list(ready.slice(10).map((r, i) => pickItem(r, i + 11, confirmed)));
  const more =
    rest === '' ? (
      ''
    ) : (
      <details>
        <summary>Remaining candidates · {number(ready.length - 10)}</summary>
        <ol className="picks">{rest}</ol>
      </details>
    );
  const unchecked = list(pending.map((r, i) => pickItem(r, i + 1, false)));
  const pendingList = unchecked ? (
    <details open={!confirmed}>
      <summary>Not checked yet · {number(pending.length)}</summary>
      <p>
        These tasks have a place in the initial sort. The picker has not confirmed that a worker can
        take them.
      </p>
      <ol className="picks">{unchecked}</ol>
    </details>
  ) : (
    ''
  );
  return (
    <>
      <div className="bar">
        <h2>Expected order · {confirmed ? number(ready.length) : 'checking…'}</h2>
        {toggle}
      </div>
      <p className="meta">
        {verifiedLabel(ws.catalog)} · {number(skipped.length)} skipped · Issues read{' '}
        {stamp(ws.catalog.at, now)}
      </p>
      {ready.length === 0 ? (
        confirmed ? (
          <p>No tasks passed the picker checks.</p>
        ) : (
          <p>Waiting for the picker to check the list.</p>
        )
      ) : (
        ''
      )}
      <ol className="picks">{list(visible)}</ol>
      {more}
      {pendingList}
      {show ? (
        <>
          {skippedList(skipped, ws.catalog)}
          {unlinked}
        </>
      ) : (
        ''
      )}
    </>
  );
}
function picker(state: FactoryBoardState, ws: Workspace, view: BoardView, now: number): ReactNode {
  const params = new URLSearchParams(view.search);
  return sharedOrder(state, ws, now, params);
}
export function workspacePage(
  state: FactoryBoardState,
  view: BoardView,
  ws: Workspace,
  now: number,
): ReactNode {
  const tab = view.route.tab,
    params = new URLSearchParams(view.search);
  if (tab === 'picker') return picker(state, ws, view, now);
  if (tab === 'contributors') return contributors(state);
  const rows = workRows(state, ws.catalog);
  if (tab === 'attention') return attention(state, rows, ws, now, params);
  if (tab === 'workflows') return workflows(rows, ws, now, params);
  if (!ws.catalog) return message(ws, now);
  const issues = rows.filter(
    (r) =>
      r.issue !== undefined &&
      (tab === 'issues' ||
        (tab === 'questions' ? r.issue.labels.includes('wait:owner') : r.flow === 'Decision')),
  );
  const flow = params.get('type') ?? '';
  const filtered = issues.filter((r) => flow === '' || r.flow === flow);
  return (
    <>
      {message(ws, now)}
      <div className="choices">
        {list(
          ['', ...FLOWS].map((f) =>
            jump(tab, f === '' ? 'All' : f, { type: f }, f === flow ? 'on' : ''),
          ),
        )}
      </div>
      <h2>{number(filtered.length)} open issues</h2>
      {tickets(ranked(filtered, ws), Number(params.get('page')), tab, params)}
    </>
  );
}
