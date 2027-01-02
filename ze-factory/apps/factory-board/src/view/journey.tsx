import { Sequence } from './canvas.tsx';
import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import { notWorkerRows, rowRules } from '@better-effect/zf-process-rules';
import type { RowRule } from '@better-effect/zf-process-rules';

const steps = Object.freeze({
  created: Object.freeze([
    'Report the bug',
    'Reporter',
    'Someone opens a GitHub issue describing the problem. A regular check called a sweep looks for requests ready to plan. The picker can also start a new urgent fix.',
    '“I click Save, refresh the page and my changes are gone.”',
  ] as const),
  plan: Object.freeze([
    'Make a plan',
    'Planner',
    'A worker reads the issue, finds the affected code and explains how to prove the fix works.',
    'Check whether Save sends the new value and whether the page reads it back.',
  ] as const),
  'plan-review': Object.freeze([
    'Check the plan',
    'Plan reviewer',
    'A different worker checks that the plan solves the right problem and decides whether a new test is needed.',
    'A test must reload the page. Checking only that the button lights up would miss the bug.',
  ] as const),
  red: Object.freeze([
    'Show the bug',
    'Test writer',
    'A worker writes a test that fails on the broken version. The proposed changes go into a pull request (PR). The factory calls this step Red.',
    'The test saves a new name, reloads the page and finds the old name.',
  ] as const),
  'red-review': Object.freeze([
    'Check the test',
    'Test reviewer',
    'A reviewer checks that the test fails for the right reason. The approved version of the test is recorded so the fix can be checked against it.',
    'The reviewer checks that Save caused the failure and the test setup works.',
  ] as const),
  green: Object.freeze([
    'Fix the code',
    'Developer',
    'A different worker changes the code until the agreed test passes. The factory calls this step Green.',
    'Save now writes the new name. After a reload, the test finds it.',
  ] as const),
  'code-review': Object.freeze([
    'Review the fix',
    'Code reviewer',
    'Automatic checks run on the pull request. A reviewer reads the latest changes and checks whether they solve the problem without breaking anything else.',
    'The name now saves. The reviewer also checks what happens if the network fails.',
  ] as const),
  merge: Object.freeze([
    'Join the queue',
    'Merge worker & GitHub',
    'The worker checks the approved version and asks GitHub to merge it. Queued means it is still waiting. For a protected system change, a person handles the merge.',
    'GitHub checks that the Save fix still works alongside other recent changes.',
  ] as const),
  merged: Object.freeze([
    'Merged',
    'GitHub',
    'The change joins the main code. GitHub closes the linked issue when the pull request uses a closing reference.',
    'The fix is in the main branch. Users get it when that version is released.',
  ] as const),
});
type Step = keyof typeof steps;
function isStep(value: string | null | undefined): value is Step {
  return typeof value === 'string' && Object.hasOwn(steps, value);
}

const main: readonly string[] = Object.freeze([
  'plan-handoff',
  'plan-approve',
  'red-handoff',
  'tests-approve',
  'green-handoff',
  'code-approve',
]);
const captions: Readonly<Record<string, string>> = Object.freeze({
  'plan-handoff': 'The plan is ready',
  'plan-approve': 'A test is needed',
  'red-handoff': 'The test shows the bug',
  'tests-approve': 'The test is right',
  'green-handoff': 'The fix is ready',
  'code-approve': 'The reviewer approves',
  'plan-approve-no-red': 'No new test needed',
  'plan-changes': 'The plan misses something',
  'red-to-plan': 'The plan is incomplete',
  'tests-changes': 'The test proves the wrong thing',
  'green-dispute': 'The developer questions the test',
  'green-plan-gap': 'The fix needs a different plan',
  'code-changes': 'The reviewer requests changes',
  'code-failed-check': 'An automatic check fails',
  'code-conflict': 'The fix clashes with other changes',
  'code-open-threads': 'Review comments are unresolved',
  'merge-new-head': 'Someone adds a new commit',
  'merge-return': 'A check fails in the queue',
  'merge-not-ready': 'The fix is no longer ready',
  'merge-retry': 'GitHub needs another try',
  'review-plan-gap': 'The reviewer finds a gap in the plan',
  'verify-confirm': 'The work was already done',
  'not-needed-approve': 'The change is unnecessary',
  'plan-verify': 'The worker finds an existing fix',
  'stop-frozen-line-missing': 'The approved test version is missing',
});
function url(step: Step, via = ''): string {
  const query = new URLSearchParams({ journey: step });
  if (via !== '') query.set('via', via);
  return `?${query.toString()}#/how-it-works/journey`;
}
function startsAt(rule: RowRule, step: Step): boolean {
  return rule.from.some((stage) => stage === step);
}
function outcome(rule: RowRule, step: Step): ReactNode {
  const target = rule.to[0];
  const next = target === 'same' ? step : target;
  const caption = captions[rule.key];
  if (caption === undefined) return '';
  if (next === 'closed-completed' || next === 'closed-not-planned')
    return <span>{caption} → Close the issue without a merge</span>;
  if (!isStep(next)) return '';
  return (
    <a href={url(next, rule.key)}>
      {caption} <b>→ {steps[next][0]}</b>
    </a>
  );
}
function intakeBranches(): ReactNode {
  if (!notWorkerRows().includes('take-into-plan')) return '';
  return (
    <>
      <a href={url('plan')}>
        The intake check passes <b>→ Make a plan</b>
      </a>
      <span>
        Missing information? The issue waits for an answer. An unfinished dependency can also delay
        intake.
      </span>
    </>
  );
}
function branches(step: Step): ReactNode {
  if (step === 'created') return intakeBranches();
  if (step === 'merged')
    return (
      <a href={url('created')}>
        Follow another issue <b>↺ Start again</b>
      </a>
    );
  const available = rowRules().filter((r) => startsAt(r, step));
  const forward = available.filter((r) => main.includes(r.key));
  const other = available.filter((r) => !main.includes(r.key));
  const merged =
    step === 'merge' && notWorkerRows().includes('merge-done') ? (
      <a href={url('merged')}>
        GitHub merges the change <b>→ Merged</b>
      </a>
    ) : (
      ''
    );
  return (
    <>
      {list(forward.map((r): ReactNode => outcome(r, step)))}
      {merged}
      {list(other.map((r): ReactNode => outcome(r, step)))}
    </>
  );
}
function causeOf(step: Step, via: string | null): string {
  const cause = rowRules().find(
    (r) =>
      r.key === via &&
      (r.to.some((t) => t === step) || (r.to.includes('same') && startsAt(r, step))),
  );
  return cause ? (captions[cause.key] ?? '') : '';
}
function liveLink(step: Step): ReactNode {
  if (step === 'created') return <a href="#/issues">Open issues →</a>;
  if (step === 'merged') return <a href="#/events">Open recent activity →</a>;
  return <a href={`?flow=Delivery&node=${step}#/workflows`}>See work at this stage →</a>;
}
function stageDetails(step: Step, via: string | null): ReactNode {
  const [name, owner, what, example] = steps[step];
  const why = causeOf(step, via);
  const relevant = rowRules().filter((r) => startsAt(r, step));
  const evidence = list(
    relevant.map((r) => (
      <li>
        <code>{r.key}</code> → {r.to.join(' / ')}
        {r.events.kind === 'none' ? '' : ` · ${r.events.markers.join(', ')}`}
      </li>
    )),
  );
  return (
    <>
      <div className="journey-info">
        <div>
          {why !== '' ? <small>What happened · {why}</small> : ''}
          <h3>
            {name} · {owner}
          </h3>
          <p>{what}</p>
          <p className="example">{example}</p>
          {liveLink(step)}
        </div>
        <div>
          <h3>What happens next?</h3>
          <div className="outcomes">{branches(step)}</div>
        </div>
      </div>
      {relevant.length > 0 ? (
        <details className="stage-help">
          <summary>All worker rules for this step · {String(relevant.length)}</summary>
          <ul>{evidence}</ul>
        </details>
      ) : (
        ''
      )}
    </>
  );
}
export function journey(params: URLSearchParams): ReactNode {
  const requested = params.get('journey');
  const step = isStep(requested) ? requested : 'created';
  const path = Object.keys(steps).filter(isStep);
  const nodes = path.map((id, i) => ({
    title: `${String(i + 1)} · ${steps[id][0]}`,
    subtitle: steps[id][1],
    hint: steps[id][2],
    href: url(id),
    tone: id === step ? 'now' : '',
    shape: id === 'created' || id === 'merged' ? ('terminal' as const) : ('stage' as const),
  }));
  return (
    <section className="journey box">
      <div className="bar">
        <h2>From issue to merge</h2>
        <a href={url('created')}>Restart example ↺</a>
      </div>
      <p>
        This example follows a broken Save button through delivery. A feature can follow the same
        steps. Choose an outcome to see who takes over.
      </p>
      <details>
        <summary>What if my issue follows a different route?</summary>
        <p>
          An epic tracks its child issues. Each child can have its own pull request. A decision
          needs reviewers and a person to confirm the choice. A process request checks the workflow
          itself. A system change requires a person to merge it.
        </p>
        <a href="?#/workflows">Compare live workflows →</a>
      </details>
      <Sequence items={nodes} />
      {stageDetails(step, params.get('via'))}
      <details className="stage-help">
        <summary>What if nobody can continue?</summary>
        <p>
          A worker can ask a person for help. Look in <a href="#/questions">Questions</a> for the
          request. If another task must finish first, check <a href="#/issues">Issues</a> for what
          is blocking it.
        </p>
        <p>
          If a worker disappears, its reservation expires. The next worker checks ownership before
          taking over. If a stage label is missing, the picker checks the issue and review history
          before restoring it.{' '}
          <a href="?help=how-it-works&amp;detail=Advanced&amp;phase=4#/how-it-works/picker">
            See how the picker recovers work ↓
          </a>
        </p>
      </details>
    </section>
  );
}
