import type { Flow } from '@better-effect/tools-pick/workflows';
import { REQUIRED_INPUTS } from '@better-effect/zf-process-rules';
import type { ReactNode } from 'react';
import type { Workspace } from '../model/workflow.ts';
import { forks } from './stages.tsx';
import { list } from './ui.tsx';
import { countText, FLOW_TEXT, pathOf } from './workspace-parts.tsx';

export const MORE: Readonly<Record<string, string>> = Object.freeze({
  plan: 'in-plan-by-kind-of-issue',
  'plan-review': 'in-plan-review-by-conclusion',
  green: 'in-green-by-kind-of-plan',
  red: 'in-red-by-kind-of-plan',
  merge: 'in-merge-after-an-ejection',
});
export function ruleMeta(ws: Workspace, stage: string, rank: number): ReactNode {
  if (ws.catalog === undefined) return <small>Rank unavailable</small>;
  const count = ws.catalog.routes[stage]?.length;
  const label = rank < 0 ? 'Outside pick order' : `Stage priority ${countText(rank + 1)}`;
  return (
    <small>
      {label}
      {count === undefined ? '' : ` · ${countText(count)} rules`}
    </small>
  );
}
export function ruleList(ws: Workspace, key: string): ReactNode {
  const lines = ws.catalog?.routes[key];
  if (!Array.isArray(lines) || lines.length === 0) return '';
  return (
    <details>
      <summary>
        {key.replaceAll('-', ' ')} · {countText(lines.length)} conditions in order
      </summary>
      <ol>{list(lines.map((l: string) => <li>{l}</li>))}</ol>
    </details>
  );
}
function inputEvidence(stage: string): string {
  const inputs = REQUIRED_INPUTS.filter((input) => input.states.some((s) => s === stage)).map(
    (input) => input.what,
  );
  return inputs.length > 0
    ? `Required inputs · ${inputs.join(' · ')}`
    : 'Check the latest issue history and route below.';
}
function decisionText(stage: string): string {
  if (stage === 'decide')
    return 'Two AI reviewers each choose an option without seeing the other’s vote. They must come from different companies. Neither can come from the company behind the AI that asked the question.';
  if (stage === 'approval')
    return 'The reviewers have made a recommendation. A person must accept or reject it before the issue can close.';
  return 'This decision has no stage yet. Check its history to see whether voting has started.';
}
function unroutedFacts(stage: string, flow: Flow): React.JSX.Element | undefined {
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
        {stage === 'no stage' ? 'No stage label is present.' : `Reported stage · ${stage}`}
      </p>
    );
  if (flow === 'Decision') return <p>{decisionText(stage)}</p>;
  return undefined;
}
function routedNote(stage: string, ws: Workspace): React.JSX.Element {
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
function advancedFacts(stage: string, ws: Workspace, flow: Flow): React.JSX.Element {
  return unroutedFacts(stage, flow) ?? routedNote(stage, ws);
}
export function inspector(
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
