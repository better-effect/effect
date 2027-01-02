import { FLOWS, KINDS, workflowCheck, WORKFLOWS } from '@better-effect/tools-pick/workflows';
import type { Flow, WorkKind } from '@better-effect/tools-pick/workflows';
import type { ReactNode } from 'react';
import { matchesKind, pressureOf, priorityOf } from '../model/workflow.ts';
import type { Workspace, WorkRow } from '../model/workflow.ts';
import { Sequence } from './canvas.tsx';
import type { Point } from './canvas.tsx';
import { detailLevels, detailOf } from './detail.ts';
import { workflowHome, workflowTrail, processExplorer } from './explorer.tsx';
import { routeSteps, stepGuide } from './stages.tsx';
import {
  countText,
  FLOW_TEXT,
  flowName,
  href,
  itemCount,
  pathOf,
  ranked,
  readNote,
  stageName,
  workTable,
} from './workspace-parts.tsx';
import { ReferencePath } from './workspace-reference.tsx';
import { inspector, MORE, ruleList, ruleMeta } from './workspace-stage.tsx';

const INTAKE_TEXT =
  'Items without a stage label. New requests wait for triage. The picker checks history to recover interrupted work and can start an unblocked new hotfix in planning.';
const KIND_TEXT: Readonly<Record<WorkKind, string>> = Object.freeze({
  'Bug fixes':
    'Matches fix, bugfix or bug title prefixes and bug labels. The issue’s routing label determines the next step. Plan review decides whether a regression test is needed.',
  'Tech debt':
    'Matches explicit mentions of tech debt or technical debt in titles, labels or issue bodies. Deferred work is filed as a linked P2 issue without a stage. The sweep routes it into delivery.',
  Hotfixes:
    'Hotfixes outrank P0 and bypass work limits. Workers finish their current step first. A free worker checks for missing stages and can start planning a new unblocked hotfix. Open PRs can still go first.',
  Refactors:
    'Matches the refactor title prefix. Only work explicitly mentioning debt also appears under Tech debt.',
  Features: 'Matches the feat title prefix. The workflow and stage come from issue labels.',
  Tooling: 'Matches kind:tooling. The stage and review requirements depend on the issue’s route.',
});

interface GraphInput {
  readonly rows: readonly WorkRow[];
  readonly ws: Workspace;
  readonly now: number;
  readonly params: URLSearchParams;
  readonly flow: Flow;
  readonly detail: (typeof detailLevels)[number];
  readonly kind: string;
}
interface GraphView extends GraphInput {
  readonly selected: readonly WorkRow[];
  readonly variant: WorkKind | undefined;
  readonly policy: keyof typeof WORKFLOWS;
  readonly intake: boolean;
  readonly predefined: readonly string[];
  readonly keys: readonly string[];
  readonly stage: string;
  readonly current: readonly WorkRow[];
  readonly counts: Record<string, number>;
  readonly overview: boolean;
  readonly across: boolean;
  readonly staged: boolean;
  readonly outside: boolean;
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
function policyOf(flow: Flow, variant: WorkKind | undefined): keyof typeof WORKFLOWS {
  if (flow === 'Delivery' || flow === 'Unclassified') return variant ?? 'Delivery';
  return flow;
}
function hasIntake(flow: Flow, selected: readonly WorkRow[]): boolean {
  if (flow === 'Delivery' || flow === 'System change') return true;
  return flow === 'Decision' && selected.some((r) => r.stage === 'no stage');
}
function predefinedOf(
  flow: Flow,
  selected: readonly WorkRow[],
  intake: boolean,
): readonly string[] {
  const path = pathOf(flow);
  if (flow !== 'Process') return intake ? ['no stage', ...path] : path;
  return selected.some((r) => path.includes(r.stage)) ? ['no stage', ...path] : [];
}
function viewOf(input: GraphInput): GraphView {
  const { rows, params, flow, detail, kind } = input;
  const selected = rows.filter((r) => r.flow === flow);
  const variant = KINDS.find((k) => k === kind);
  const intake = hasIntake(flow, selected);
  const predefined = predefinedOf(flow, selected, intake);
  const keys = [...new Set([...predefined, ...selected.map((r) => r.stage)])];
  const stage = selectedStage(keys, selected, params);
  const processOnly = flow === 'Process' && predefined.length === 0;
  return {
    ...input,
    selected,
    variant,
    policy: policyOf(flow, variant),
    intake,
    predefined,
    keys,
    stage,
    current: selected.filter((r) => r.stage === stage),
    counts: Object.fromEntries(keys.map((s) => [s, selected.filter((r) => r.stage === s).length])),
    overview: detail === 'Overview',
    across: kind !== '' && !params.has('flow') && !params.has('node'),
    staged: pathOf(flow).includes(stage),
    outside: flow === 'Tracking' || flow === 'Unclassified' || processOnly,
  };
}
function nameOf({ flow, intake }: GraphView, key: string): string {
  if (key !== 'no stage') return stageName(key);
  if (intake) return 'Intake';
  if (flow === 'Tracking') return 'Tracking records';
  return flow === 'Process' ? 'Process requests' : 'Unclassified work';
}
function urlFor({ flow, detail, kind }: GraphView, node: string): string {
  return href('workflows', { flow, detail, node, kind });
}
function levelLinks({ flow, detail, stage, kind }: GraphView): ReactNode {
  return detailLevels.map((level) => (
    <a
      key={level}
      aria-current={detail === level ? 'page' : undefined}
      className={detail === level ? 'on' : ''}
      href={href('workflows', { flow, detail: level, node: stage, kind })}
    >
      {level}
    </a>
  ));
}
function headerOf(view: GraphView): ReactNode {
  const { kind, flow } = view;
  return (
    <div className="bar">
      <h2>{kind === '' ? `${flow} workflow` : `${kind} · ${flow}`}</h2>
      <nav aria-label="Workflow detail" className="choices">
        {levelLinks(view)}
      </nav>
    </div>
  );
}
function routeLinks({ rows, flow, detail, kind }: GraphView): ReactNode {
  const routes = FLOWS.filter((f) => rows.some((r) => r.flow === f));
  return (
    kind !== '' &&
    routes.length > 1 && (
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
    )
  );
}
function goalOf(variant: WorkKind | undefined): ReactNode {
  if (variant === undefined) return '';
  return (
    <p>
      <b>{WORKFLOWS[variant].goal}</b> · {WORKFLOWS[variant].proof}
    </p>
  );
}
function toneOf(selected: boolean, blocked: number): string {
  if (selected) return 'now';
  return blocked > 0 ? 'waiting' : '';
}
function titleOf(view: GraphView, key: string): string {
  if (view.flow === 'System change' && key === 'merge') return 'Human merge';
  return WORKFLOWS[view.policy].steps[key] ?? nameOf(view, key);
}
function stageItem(view: GraphView, key: string): Omit<Point, 'id'> {
  const blocked = view.selected.filter((r) => r.stage === key && r.reasons.length > 0).length;
  return {
    title: titleOf(view, key),
    shape: key === 'no stage' ? 'terminal' : 'stage',
    subtitle: `${countText(view.counts[key] ?? 0)} open · ${countText(blocked)} flagged`,
    hint:
      key === 'no stage' ? INTAKE_TEXT : workflowCheck(view.policy, key, view.kind === 'Hotfixes'),
    tone: toneOf(key === view.stage, blocked),
    href: urlFor(view, key),
  };
}
function referencePath({ flow, stage, kind, current, detail }: GraphView): ReactNode {
  return (
    <ReferencePath
      key={`${flow}${stage}${kind}`}
      flow={flow}
      stage={stage}
      kind={kind}
      count={current.length}
      advanced={detail === 'Advanced'}
    />
  );
}
function overviewBody(view: GraphView): ReactNode {
  const { flow, stage, keys, predefined, intake, counts, outside } = view;
  const others = keys.filter((k) => !predefined.includes(k));
  const path =
    predefined.length > 0 ? <Sequence items={predefined.map((k) => stageItem(view, k))} /> : null;
  return (
    <>
      <p>{stage === 'no stage' && intake ? INTAKE_TEXT : FLOW_TEXT[flow]}</p>
      {path ?? referencePath(view)}
      {others.length > 0 && (!outside || keys.length > 1) && (
        <nav className="stage-links" aria-label="Other routing labels">
          {others.map((k) => (
            <a key={k} href={urlFor(view, k)}>
              {nameOf(view, k)} · {counts[k]}
            </a>
          ))}
        </nav>
      )}
    </>
  );
}
function technicalReference({ ws, flow, stage, staged }: GraphView): ReactNode {
  return (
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
      {staged && stepGuide(routeSteps(stage), true)}
    </details>
  );
}
function advancedBody(view: GraphView): ReactNode {
  const { ws, flow, detail, kind, stage, keys, counts, policy, staged, outside } = view;
  return (
    <>
      <div className="stage-switch">
        <strong>{nameOf(view, stage)} · What happens next?</strong>
        {staged && (
          <a href={href('how-it-works/workflows', { flow, node: stage, kind })}>
            Stage instructions →
          </a>
        )}
      </div>
      {keys.length > 1 && (
        <nav className="stage-links" aria-label="Select stage">
          {keys.map((k) => (
            <a key={k} href={urlFor(view, k)} aria-current={k === stage ? 'step' : undefined}>
              {nameOf(view, k)} <small>{counts[k]}</small>
            </a>
          ))}
        </nav>
      )}
      {outside || !staged ? referencePath(view) : null}
      {staged && flow !== 'Decision' && <p>{workflowCheck(policy, stage, kind === 'Hotfixes')}</p>}
      {inspector(stage, flow, ws, counts, kind, detail)}
      {detail === 'Advanced' && technicalReference(view)}
    </>
  );
}
function priorityCounts(
  ws: Workspace,
  shown: readonly WorkRow[],
): readonly { readonly label: string; readonly count: number }[] {
  const labels = ws.catalog?.priorities ?? [];
  return labels
    .map((label) => ({
      label,
      count: shown.filter(
        (r) => r.issue !== undefined && `priority:${priorityOf(r.issue)}` === label,
      ).length,
    }))
    .filter((p) => p.count > 0);
}
function workHead(view: GraphView, shown: readonly WorkRow[]): ReactNode {
  const { ws, rows, flow, detail, kind, stage, across, overview } = view;
  const priorities = priorityCounts(ws, shown);
  return (
    <div className="bar work-list-title">
      <h3>
        {across ? `${kind} · All stages` : nameOf(view, stage)} · {itemCount(shown.length)}
      </h3>
      {priorities.length > 0 && (
        <span className="meta">
          {priorities.map((p) => `${p.label.slice(9)} · ${String(p.count)}`).join('  /  ')}
        </span>
      )}
      {overview && (
        <a href={href('workflows', { flow, detail: 'Advanced', node: stage, kind })}>
          Explore this stage →
        </a>
      )}
      {kind !== '' && !across && (
        <a href={href('workflows', { detail, kind })}>
          All {kind.toLowerCase()} · {rows.length}
        </a>
      )}
    </div>
  );
}
function workflowGraph(input: GraphInput): ReactNode {
  const view = viewOf(input);
  const { rows, ws, now, params } = view;
  const shown = view.across ? rows : view.current;
  return (
    <>
      <section className="box">
        {headerOf(view)}
        {routeLinks(view)}
        {goalOf(view.variant)}
        {view.overview ? overviewBody(view) : advancedBody(view)}
        {readNote(ws, now)}
      </section>
      {workHead(view, shown)}
      {workTable(ranked(shown, ws), Number(params.get('page')), 'workflows', params)}
    </>
  );
}
function documentOf(params: URLSearchParams): string | undefined {
  const file = params.get('process');
  if (file === null || file === '' || file.startsWith('team/')) return undefined;
  return file;
}
function flowOf(
  rows: readonly WorkRow[],
  kind: WorkKind | undefined,
  params: URLSearchParams,
): Flow {
  if (kind === undefined || params.has('flow')) return flowName(params);
  return FLOWS.find((f) => rows.some((r) => r.flow === f)) ?? 'Delivery';
}
function kindInfo(kind: WorkKind | undefined): ReactNode {
  if (kind === undefined) return '';
  return (
    <details className="kind-info">
      <summary>About {kind.toLowerCase()}</summary>
      {KIND_TEXT[kind]}
    </details>
  );
}
export function workflows(
  all: readonly WorkRow[],
  ws: Workspace,
  now: number,
  params: URLSearchParams,
): ReactNode {
  const file = documentOf(params);
  if (file !== undefined) return processExplorer(file, params);
  if (['kind', 'node', 'flow'].every((key) => !params.has(key)))
    return (
      <>
        {readNote(ws, now)}
        {workflowHome(all, ws.catalog !== undefined)}
      </>
    );
  const kind = KINDS.find((k) => k === params.get('kind'));
  const rows = kind === undefined ? all : all.filter((r) => matchesKind(r, kind));
  return (
    <>
      <div className="bar">
        {workflowTrail()}
        {kindInfo(kind)}
      </div>
      {workflowGraph({
        rows,
        ws,
        now,
        params,
        flow: flowOf(rows, kind, params),
        detail: detailOf(params) ?? 'Overview',
        kind: kind ?? '',
      })}
    </>
  );
}
