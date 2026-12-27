import { STAGES, allowedTarget, KINDS } from '@better-effect/tools-pick/workflows';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { rowRules, notWorkerRows } from '@better-effect/zf-process-rules';
import type { Events, RowRule } from '@better-effect/zf-process-rules';
import { Canvas } from './canvas.tsx';
import type { Point, Link } from './canvas.tsx';
import { list } from './ui.tsx';
import type { Flow } from '../model/workflow.ts';

const repairs: Readonly<Record<string, string>> = Object.freeze({
  'lint-gap-files': 'Add missing plan files',
  'plan-handoff-swap-repair': 'Restore plan handoff',
  'plan-verdict-swap-repair': 'Restore plan verdict',
  'red-handoff-swap-repair': 'Restore test handoff',
  'approval-swap-repair': 'Restore approval',
  'green-handoff-swap-repair': 'Restore code handoff',
  'code-changes-swap-repair': 'Restore change request',
});
const goals: Readonly<Record<string, string>> = Object.freeze({
  plan: 'Read the request, identify the files and describe how to prove the result. A reviewer needs enough detail to catch a bad plan before anyone writes code.',
  'plan-review':
    'Check the proposed change against the request. Decide whether a new test is needed and whether the problem has already been solved.',
  red: 'Create a test that exposes the problem or defines the missing behavior. The director runs it before the fix. A reviewer checks why it failed.',
  'red-review':
    'Check that the test fails for the right reason. Record the approved version so the developer cannot make the test easier just to pass it.',
  green:
    'Use the approved tests, propose the smallest change that satisfies the plan and read the director’s check results. If the test itself is wrong, ask for a separate review.',
  'code-review':
    'Check for conflicts first, then failed checks. While checks run, stay here. Once they finish, verify the latest code against the plan and the approved tests.',
  merge:
    'Compare the latest commit with the approved version. Check readiness again. The merge queue tests the change alongside other changes before it can land.',
  decide:
    'Each reviewer chooses an option. A second opinion helps catch mistakes before a person gives final approval.',
  approval:
    'Read the recommendation and decide whether to accept it. A rejection may require a new proposal.',
});
interface Role {
  readonly actor: string;
  readonly goal: string;
}
function roleOf(stage: string): Role | undefined {
  const goal = Object.hasOwn(goals, stage) ? goals[stage] : undefined;
  const actor = Object.hasOwn(STAGES, stage) ? STAGES[stage]?.actor : undefined;
  return goal === undefined || actor === undefined ? undefined : { actor, goal };
}
const labels: Readonly<Record<string, string>> = Object.freeze({
  plan: 'Planning',
  'plan-review': 'Plan review',
  red: 'Red · Write tests',
  'red-review': 'Test review',
  green: 'Green · Implementation',
  'code-review': 'Code review',
  merge: 'Merge',
  decide: 'Decide',
  approval: 'Human approval',
  same: 'Stay here',
  'closed-completed': 'Close as completed',
  'closed-not-planned': 'Close without implementation',
  'before-frozen-line': 'Resume the stage before the missing test reference',
  'earlier-review': 'Return to the earlier review named in the handoff',
});
const reasons: Readonly<Record<string, string>> = Object.freeze({
  'first-pick':
    'One AI has chosen an option. The issue stays here while a second AI from a different company makes its own choice. You don’t need to do anything yet.',
  'agreed-pick':
    'Both AIs chose the same option. If the choice can be undone later, they recommend it for approval. A person still has to say yes or no. If it cannot be undone, a person makes the choice directly.',
  'picks-differ':
    'The two AIs chose different options. The issue stays here until the owner picks one. If you own this decision, reply on the issue.',
  'plan-handoff':
    'The plan explains what will change and how to check it. Ask someone else to check the plan.',
  'plan-verify': 'The worker found evidence the change already exists. A reviewer must confirm it.',
  'plan-handoff-swap-repair':
    'The plan is ready but the label never moved. Restore the handoff without rewriting the plan.',
  'lint-gap-files':
    'A check found missing files in the plan. Add them and resume tests or implementation as appropriate.',
  'verify-confirm':
    'The reviewer confirms the existing behavior already meets the request. No new code is needed.',
  'plan-verdict-swap-repair':
    'Approval was recorded but the stage label did not change. Use the approved test requirements to resume.',
  'not-needed-approve': 'The reviewer agrees the change is no longer needed.',
  'plan-approve-no-red':
    'The plan is approved and existing tests are sufficient. Skip writing new tests.',
  'plan-approve': 'The plan is approved and needs a new test to prove the change works.',
  'plan-changes':
    'The plan misses a requirement. The planner addresses the findings before review can continue.',
  'red-handoff': 'The new test fails as expected. A reviewer checks the failure independently.',
  'red-handoff-swap-repair':
    'The test writer submitted the test but the stage did not move. Restore the review handoff.',
  'red-no-red-files-repair':
    'The approved plan requires no test changes. Correct the stage and start implementation.',
  'red-to-plan':
    'The request does not say enough to write the test. Ask the planner to fill the gap.',
  'dispute-accept': 'The test was wrong. The test writer repairs it and asks for a fresh review.',
  'dispute-reject': 'The test was correct. The developer needs to change the code instead.',
  'frozen-line-restore':
    'The pull request once again identifies the approved test version. Resume the interrupted step.',
  'tests-approve':
    'The reviewer approves the test. The developer can now work against that exact version.',
  'tests-changes':
    'The test fails for the wrong reason or misses a case. Ask the test writer to correct it.',
  'tests-carried': 'A repaired test needs an independent check before implementation can continue.',
  'green-handoff': 'The implementation is ready. A different worker checks the changes.',
  'green-dispute':
    'The developer believes an approved test is wrong. The test writer investigates.',
  'green-plan-gap': 'The plan misses part of the change. Ask the planner to update it.',
  'lint-plan-gap': 'An automated check says the plan must cover more files.',
  'approval-swap-repair':
    'Approval already exists. Restore the review stage so the worker can confirm it still applies.',
  'green-handoff-swap-repair':
    'The code was submitted but its stage did not change. Restore the handoff.',
  'code-conflict':
    'The branch clashes with the main code. The developer must combine the changes and rerun checks.',
  'code-failed-check':
    'An automatic check failed. The developer investigates, repairs the failure and submits the result again.',
  'code-approve':
    'The latest version passed review. The merge worker checks whether it can enter the queue.',
  'code-open-threads':
    'Review comments remain unresolved. The developer must respond before the change can move on.',
  'code-changes':
    'The reviewer found a problem. The developer fixes it and requests another review.',
  'code-changes-swap-repair':
    'The reviewer asked for changes but the stage did not change. Restore the return.',
  'merge-new-head':
    'Someone pushed new code after approval. The previous approval no longer covers this version.',
  'merge-not-ready': 'A requirement for merging is no longer met. The developer must fix it.',
  'merge-retry': 'The queue dropped the change for a retryable reason. Try joining again.',
  'merge-return':
    'A check failed, a conflict appeared or the queue rejected the change. Fix the cause before trying again.',
  'merge-queue':
    'GitHub accepted the change into the queue. Wait for the result. Joining the queue does not mean the code has merged.',
  'stop-frozen-line-missing':
    'The pull request no longer names the approved tests. Restore the reference before continuing.',
  'stop-frozen-commit-missing':
    'The approved test version cannot be found. Recheck the tests before trusting this fix.',
  'review-plan-gap': 'The reviewer found a missing requirement. The planner revises the plan.',
  'review-to-earlier-review':
    'The reviewer needs a previous decision checked again before this review can finish.',
  'review-dispute-question': 'The review is disputed. Wait for someone to answer the question.',
  'decision-amends-plan':
    'A decision changes the plan. Continue here if the current step is still valid, or send the revised plan for review.',
});
function destination(target: string, flow: Flow): ReactNode {
  const title = labels[target] ?? target;
  if (!roleOf(target)) return title;
  const fields = new URLSearchParams({ flow, node: target, detail: 'Advanced' });
  return <a href={`?${fields.toString()}#/workflows`}>{title}</a>;
}

const stepText: Readonly<Record<string, string>> = Object.freeze({
  'in-plan':
    'Read the request and its latest feedback. Write the plan, revise it or restore a handoff if the plan is already finished.',
  'in-plan-review':
    'Check whether the worker submitted a plan, verified an existing fix or already received a verdict.',
  'confirm-a-verification':
    'Repeat the check that showed the work was already done. If it holds up, close the issue. Otherwise return it for planning.',
  'write-the-plan-verdict':
    'Record the review result. Approval sends new tests to Red or sends the change straight to Green when existing tests are enough.',
  'in-plan-review-by-conclusion':
    'Check why the planner thinks a change is needed. A reviewer can agree to close an unnecessary request without a pull request.',
  'in-red':
    'Write a test that demonstrates the missing behavior. If the requirements are incomplete, ask for a revised plan before continuing.',
  'review-tests':
    'Check the evidence from the failing test. Approve the exact test version or send it back to the test writer with the problem.',
  'in-green':
    'Make the approved test pass. Recheck after fixing failures or resolving conflicts, then submit the change for review.',
  'in-code-review':
    'Read the latest code and automatic checks before giving a verdict. A check still running keeps the work in this stage.',
  'return-a-pr-with-a-conflict':
    'The branch cannot be combined with the main code. The developer must bring the branch up to date and run the checks again.',
  'return-a-pr-with-a-failed-check':
    'Find which automatic check failed and send the evidence to the developer. The change needs another check after the repair.',
  'approve-code':
    'Confirm the approval still matches the newest commit. Only that version can move to Merge.',
  'review-code':
    'Read the changes against the plan, look for regressions and explain each requested correction. Approve the result or send it back.',
  'in-merge':
    'Compare the proposed version to the approval before attempting to queue it. If already queued, wait for GitHub.',
  'withdraw-a-merge-after-a-new-commit':
    'A new commit arrived after approval. Withdraw the old version and ask for another code review.',
  'withdraw-a-merge-that-is-not-ready':
    'Something else stopped the approved version from merging. Record the cause and send it back for implementation.',
  'in-merge-after-an-ejection':
    'Look at why GitHub removed the change. Retry a temporary problem here or return a broken change to the developer.',
  'queue-a-merge':
    'Request a place in the merge queue. GitHub checks the change together with other updates before merging.',
  'pick-an-option':
    'Read the alternatives and record an independent choice. Agreement moves to approval. Disagreement needs a person.',
});
function textOfStep(step: string): string {
  const text = Object.hasOwn(stepText, step) ? stepText[step] : undefined;
  return (
    text ??
    'This step was reported by a running worker. Open its run for the recorded instructions and result.'
  );
}
export { routeSteps } from '@better-effect/zf-process-rules';
export function stepGuide(steps: readonly string[], advanced: boolean): ReactNode {
  if (steps.length === 0) return '';
  return (
    <details className="stage-details" open={advanced}>
      <summary>Steps in this stage · {String(steps.length)}</summary>
      <p>
        Each step applies to a different situation. The worker follows the first matching
        instruction.
      </p>
      <ol>
        {list(
          steps.map((step) => (
            <li>
              <strong>{step.replaceAll('-', ' ')}</strong>
              <p>{textOfStep(step)}</p>
              {advanced ? <code>{step}</code> : ''}
            </li>
          )),
        )}
      </ol>
    </details>
  );
}
function titleOfRule(key: string): string {
  return repairs[key] ?? branches[key] ?? key.replaceAll('-', ' ');
}
function markersOf(rule: RowRule): readonly string[] {
  return (rule.events.kind === 'none' ? rule.evidence : rule.events.markers) ?? [];
}
export function stageGuide(stage: string, flow: Flow, advanced = false): ReactNode {
  const role = roleOf(stage);
  if (!role) return '';
  const rules = rowRules().filter((r) => r.from.some((s) => s === stage));
  const rows = list(
    rules.map((r) => {
      const markers = markersOf(r);
      const proof = advanced ? (
        <small>
          {r.key}
          {markers.length > 0 ? ` · ${markers.join(', ')}` : ''}
        </small>
      ) : (
        ''
      );
      return (
        <div>
          <div>
            <strong>{titleOfRule(r.key)}</strong>
            <br />
            {reasons[r.key] ?? r.key}
            {proof}
          </div>
          <b>
            →{' '}
            {list(
              r.to.map((t): ReactNode => destination(t, flow)),
              ' or ',
            )}
          </b>
        </div>
      );
    }),
  );
  const waiting =
    stage === 'code-review' ? (
      <div>
        <div>Checks are still running. Wait for the result before reviewing the code.</div>
        <b>→ Stay in code review</b>
      </div>
    ) : (
      ''
    );
  const done =
    stage === 'merge' && notWorkerRows().includes('merge-done') ? (
      <div>
        <div>GitHub merges the approved change. A closing reference closes the linked issue.</div>
        <b>→ Merged</b>
      </div>
    ) : (
      ''
    );
  const manual =
    flow === 'System change' && stage === 'merge'
      ? ' A person handles the final merge for a system change.'
      : '';
  return (
    <div className="stage-guide">
      <p>
        <strong>{role.actor}</strong> · {role.goal}
        {manual}
      </p>
      {rows !== '' ? (
        <details data-lesson={`rules-${stage}`} open={advanced}>
          <summary>What moves this work forward or sends it back?</summary>
          <div className="rule-paths">
            {rows}
            {waiting}
            {done}
          </div>
        </details>
      ) : (
        ''
      )}
    </div>
  );
}

const branches: Readonly<Record<string, string>> = Object.freeze({
  'not-needed-approve': 'Close unnecessary work',
  'red-no-red-files-repair': 'Restore test file list',
  'red-to-plan': 'Revise the test plan',
  'dispute-accept': 'Repair the test',
  'dispute-reject': 'Fix the implementation',
  'frozen-line-restore': 'Restore test reference',
  'tests-carried': 'Review repaired tests',
  'lint-plan-gap': 'Expand the plan',
  'stop-frozen-line-missing': 'Missing test reference',
  'stop-frozen-commit-missing': 'Missing test commit',
  'review-plan-gap': 'Update the requirements',
  'review-to-earlier-review': 'Repeat earlier review',
  'review-dispute-question': 'Ask about disputed review',
  'decision-amends-plan': 'Apply the decision',
  'code-conflict': 'Conflict → return the PR',
  'code-failed-check': 'Check failed → report the failure',
  'code-approve': 'Approved → verify the commit',
  'code-open-threads': 'Review → unresolved comments',
  'code-changes': 'Review → changes requested',
  'merge-new-head': 'New commit → withdraw',
  'merge-not-ready': 'No longer ready → withdraw',
  'merge-retry': 'Ejected → retry',
  'merge-return': 'Ejected → repair',
  'merge-queue': 'Ready → join queue',
  'first-pick': 'First vote',
  'agreed-pick': 'Votes agree',
  'picks-differ': 'Votes disagree',
  'plan-handoff': 'Submit plan',
  'plan-verify': 'Already done → verify',
  'plan-approve': 'Approve → tests needed',
  'plan-approve-no-red': 'Approve → tests covered',
  'plan-changes': 'Request a revision',
  'verify-confirm': 'Confirm existing fix',
  'red-handoff': 'Submit failing test',
  'tests-approve': 'Approve tests',
  'tests-changes': 'Request better tests',
  'green-handoff': 'Submit implementation',
  'green-dispute': 'Dispute a test',
  'green-plan-gap': 'Report missing scope',
});
export interface Transition {
  key: string;
  label: string;
  text: string;
  targets: readonly string[];
  proof: string;
}
export function transitionRows(stage: string, signal = ''): Transition[] {
  const choices = rowRules().filter((r) => r.from.some((s) => s === stage));
  const path = choices.map((r): Transition => ({
    key: r.key,
    label: titleOfRule(r.key),
    text: reasons[r.key] ?? r.key,
    targets: r.to,
    proof: markersOf(r).join(' · '),
  }));
  if (stage === 'code-review')
    path.splice(signal === 'running' ? 0 : 2, 0, {
      key: 'running',
      label: 'Checks running',
      text: 'Wait for the current checks to finish.',
      targets: ['Stay in code review'],
      proof: '',
    });
  if (stage === 'merge' && notWorkerRows().includes('merge-done'))
    path.unshift({
      key: 'queued',
      label: 'In the queue',
      text: 'GitHub tests the combined changes. If they pass, GitHub merges the approved version.',
      targets: ['Merged'],
      proof: '',
    });
  if (stage === 'approval')
    path.push({
      key: 'owner',
      label: 'Owner decides',
      text: 'Read the proposed choice and respond on the issue.',
      targets: ['Accept or reject'],
      proof: '',
    });
  return path;
}
interface Options {
  readonly kind: string;
  readonly detail: string;
}
export function stageTarget(
  target: string,
  flow: string,
  options?: Options,
): { title: string; href: string } {
  const fields = new URLSearchParams({ flow, node: target, detail: 'Advanced', ...options });
  return {
    title: labels[target] ?? target,
    href: roleOf(target) ? `?${fields.toString()}#/workflows` : '',
  };
}
type Counts = Readonly<Record<string, number>>;
interface BranchesProps {
  readonly role: Role;
  readonly stage: string;
  readonly flow: Flow;
  readonly signal: string;
  readonly step: string;
  readonly counts: Counts | undefined;
  readonly options: Options | undefined;
}
interface BranchView extends BranchesProps {
  readonly visible: readonly Transition[];
  readonly active: Transition | undefined;
}
const commonKeys: readonly string[] = Object.freeze([
  'plan-handoff',
  'plan-verify',
  'verify-confirm',
  'plan-approve',
  'plan-approve-no-red',
  'plan-changes',
  'red-handoff',
  'tests-approve',
  'tests-changes',
  'green-handoff',
  'green-dispute',
  'green-plan-gap',
  'code-approve',
  'code-changes',
  'code-failed-check',
  'code-conflict',
  'merge-queue',
  'merge-return',
  'merge-retry',
  'queued',
  'running',
]);
const FIRST_LIMIT = 4;

function outcomesOf({ stage, flow, signal, options }: BranchesProps): readonly Transition[] {
  const variant = flow === 'Delivery' ? KINDS.find((k) => k === options?.kind) : undefined;
  const rows = transitionRows(stage, signal);
  if (variant === undefined) return rows;
  return rows.flatMap((row) => {
    if (row.targets.length === 0) return [row];
    const targets = row.targets.filter((target) => allowedTarget(variant, stage, row.key, target));
    return targets.length > 0 ? [{ ...row, targets }] : [];
  });
}
function firstOutcomes(rows: readonly Transition[], signal: string): readonly Transition[] {
  const observed = rows.filter((row) => row.key === signal);
  const common = rows.filter((row) => commonKeys.includes(row.key));
  return [...new Set([...observed, ...common, ...rows])].slice(0, FIRST_LIMIT);
}
function countText(counts: Counts | undefined, stage: string): string {
  return counts ? `${String(counts[stage] ?? 0)} open` : '';
}
function namesKeys({ stage, options }: BranchesProps): boolean {
  return options?.detail === 'Advanced' && stage !== 'decide';
}
function toneOfOutcome(row: Transition, { signal, active }: BranchView): string {
  if (row.key === signal) return 'observed';
  if (row === active) return 'now';
  return Object.hasOwn(repairs, row.key) ? 'recovery' : '';
}
function subtitleOfOutcome(row: Transition, view: BranchView): string {
  if (namesKeys(view)) return row.key;
  if (row.key === view.signal) return 'Observed on this item';
  return row === view.active ? 'Selected outcome' : '';
}
function targetPoint(target: string, row: Transition, view: BranchView): Point {
  const { title, href } = stageTarget(target, view.flow, view.options);
  if (view.stage === 'decide' && target === 'same')
    return {
      id: `to-${row.key}`,
      title: row.key === 'first-pick' ? 'Wait for a second vote' : 'Ask the owner to choose',
      href,
      shape: 'stage',
      subtitle: 'Still in Decide',
    };
  const label = namesKeys(view) ? `stage:${target} · ` : '';
  return {
    id: `to-${target}`,
    title,
    href,
    shape: target.startsWith('closed-') || target === 'Merged' ? 'terminal' : 'stage',
    subtitle: href === '' ? '' : `${label}${countText(view.counts, target)}`,
  };
}
function currentPoint({ role, stage, flow, step, counts, options }: BranchesProps): Point {
  const worker = step === '' ? role.actor : step.replaceAll('-', ' ');
  return {
    id: 'current',
    title: stageTarget(stage, flow).title,
    subtitle: [worker, countText(counts, stage)].filter(Boolean).join(' · '),
    hint: role.goal,
    tone: options ? 'now' : 'current',
  };
}
function diagramOf(view: BranchView): { points: Point[]; links: Link[] } {
  const points = [currentPoint(view)];
  const links: Link[] = [];
  for (const row of view.visible) {
    const tone = toneOfOutcome(row, view);
    points.push({
      id: row.key,
      title: row.label,
      shape: 'outcome',
      subtitle: subtitleOfOutcome(row, view),
      hint: row.text,
      tone,
    });
    links.push({ from: 'current', to: row.key, tone });
    for (const target of row.targets) {
      const point = targetPoint(target, row, view);
      if (!points.some((p) => p.id === point.id)) points.push(point);
      links.push({ from: row.key, to: point.id, tone });
    }
  }
  return { points, links };
}
interface ToolbarProps {
  readonly actor: string;
  readonly shown: number;
  readonly total: number;
  readonly expanded: boolean;
  readonly toggle: () => void;
}
const Toolbar = ({ actor, shown, total, expanded, toggle }: ToolbarProps): React.JSX.Element => (
  <div className="branch-toolbar">
    <span>
      {actor} · {shown} of {total} outcomes
    </span>
    {total > FIRST_LIMIT && (
      <button type="button" aria-expanded={expanded} onClick={toggle}>
        {expanded ? 'Show common outcomes' : `Show all ${String(total)} outcomes`}
      </button>
    )}
  </div>
);
function voteText(key: string): string {
  if (key === 'first-pick')
    return 'The AI leaves its vote in a GitHub comment. A label records which company it came from so a second vote from that company cannot count.';
  if (key === 'agreed-pick')
    return 'The second AI records its vote and the agreement in GitHub comments. The issue moves from stage:decide to stage:approval.';
  return 'The disagreement is recorded in a comment. The wait:owner label tells workers to leave the choice to the owner.';
}
const markerTexts: Readonly<Record<Exclude<Events['kind'], 'none'>, string>> = Object.freeze({
  optional: 'Optional comment markers',
  'one-of': 'Required comment markers (any one)',
  all: 'Required comment markers',
});
function codeLine(title: string, names: readonly string[]): ReactNode {
  return (
    <div>
      {title} ·{' '}
      {names.map((name) => (
        <code key={name}>{name}</code>
      ))}
    </div>
  );
}
interface RuleEvidenceProps {
  readonly rule: RowRule;
  readonly stage: string;
}
const RuleEvidence = ({ rule, stage }: RuleEvidenceProps): React.JSX.Element => {
  const { key, events, evidence = [], labels: required } = rule;
  return (
    <details className="rule-evidence">
      <summary>How the factory recognizes this outcome</summary>
      {stage === 'decide' && <p>{voteText(key)}</p>}
      {events.kind !== 'none' && codeLine(markerTexts[events.kind], events.markers)}
      {evidence.length > 0 && codeLine('Supporting evidence', evidence)}
      {required.length > 0 && codeLine('Required labels', required)}
      <div>
        Internal name for this outcome · <code>{key}</code>
      </div>
    </details>
  );
};
interface CaptionProps {
  readonly active: Transition;
  readonly stage: string;
  readonly options: Options | undefined;
}
const Caption = ({ active, stage, options }: CaptionProps): React.JSX.Element => {
  const technical = options?.detail === 'Advanced';
  const rule = technical ? rowRules().find((r) => r.key === active.key) : undefined;
  return (
    <div className="branch-caption" aria-live="polite">
      <div>
        <b>{active.label}</b>
        {' · '}
        {active.text}
      </div>
      {rule && <RuleEvidence key={rule.key} rule={rule} stage={stage} />}
      {!options && active.proof !== '' && (
        <details>
          <summary>Evidence for this outcome</summary>
          <code>{active.proof}</code>
        </details>
      )}
    </div>
  );
};
const Branches = (props: BranchesProps): React.JSX.Element => {
  const { role, stage, signal, options } = props;
  const [expanded, toggle] = useState(false);
  const [selection, select] = useState('');
  const steps = outcomesOf(props);
  const first = firstOutcomes(steps, signal);
  const visible = expanded ? [...first, ...steps.filter((row) => !first.includes(row))] : first;
  const active =
    visible.find((s) => s.key === selection) ?? visible.find((s) => s.key === signal) ?? visible[0];
  return (
    <>
      <Toolbar
        actor={role.actor}
        shown={visible.length}
        total={steps.length}
        expanded={expanded}
        toggle={() => {
          toggle(!expanded);
        }}
      />
      <Canvas
        data={diagramOf({ ...props, visible, active })}
        choose={select}
        height={expanded ? 570 : Math.min(420, steps.length * 100 + 80)}
      />
      {active && <Caption active={active} stage={stage} options={options} />}
    </>
  );
};
export function forks(
  stage: string,
  flow: Flow,
  signal = '',
  step = '',
  counts?: Counts,
  options?: Options,
): ReactNode {
  const role = roleOf(stage);
  if (!role) return '';
  return (
    <Branches
      key={`${flow}${stage}${signal}`}
      role={role}
      stage={stage}
      flow={flow}
      signal={signal}
      step={step}
      counts={counts}
      options={options}
    />
  );
}
