import { Sequence } from './canvas.tsx';
import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import { notWorkerRows, rowRules } from '@better-effect/zf-process-rules';
import type { RowRule } from '@better-effect/zf-process-rules';

const steps = {
  created: [
    'Report the bug',
    'Reporter',
    'Someone opens a GitHub issue describing the problem. A regular check called a sweep looks for requests ready to plan. The picker can also start a new urgent fix.',
    '“I click Save, refresh the page and my changes are gone.”',
  ],
  plan: [
    'Make a plan',
    'Planner',
    'A worker reads the issue, finds the affected code and explains how to prove the fix works.',
    'Check whether Save sends the new value and whether the page reads it back.',
  ],
  'plan-review': [
    'Check the plan',
    'Plan reviewer',
    'A different worker checks that the plan solves the right problem and decides whether a new test is needed.',
    'A test must reload the page. Checking only that the button lights up would miss the bug.',
  ],
  red: [
    'Show the bug',
    'Test writer',
    'A worker writes a test that fails on the broken version. The proposed changes go into a pull request (PR). The factory calls this step Red.',
    'The test saves a new name, reloads the page and finds the old name.',
  ],
  'red-review': [
    'Check the test',
    'Test reviewer',
    'A reviewer checks that the test fails for the right reason. The approved version of the test is recorded so the fix can be checked against it.',
    'The reviewer checks that Save caused the failure and the test setup works.',
  ],
  green: [
    'Fix the code',
    'Developer',
    'A different worker changes the code until the agreed test passes. The factory calls this step Green.',
    'Save now writes the new name. After a reload, the test finds it.',
  ],
  'code-review': [
    'Review the fix',
    'Code reviewer',
    'Automatic checks run on the pull request. A reviewer reads the latest changes and checks whether they solve the problem without breaking anything else.',
    'The name now saves. The reviewer also checks what happens if the network fails.',
  ],
  merge: [
    'Join the queue',
    'Merge worker & GitHub',
    'The worker checks the approved version and asks GitHub to merge it. Queued means it is still waiting. For a protected system change, a person handles the merge.',
    'GitHub checks that the Save fix still works alongside other recent changes.',
  ],
  merged: [
    'Merged',
    'GitHub',
    'The change joins the main code. GitHub closes the linked issue when the pull request uses a closing reference.',
    'The fix is in the main branch. Users get it when that version is released.',
  ],
} as const;
type Step = keyof typeof steps;
const path = Object.keys(steps) as Step[];
const isStep = (value: string | null | undefined): value is Step =>
  !!value && Object.hasOwn(steps, value);
const rules = rowRules();
const external = notWorkerRows();

// Captions describe a teaching example. The process table supplies the edges.
const main = [
  'plan-handoff',
  'plan-approve',
  'red-handoff',
  'tests-approve',
  'green-handoff',
  'code-approve',
];
const captions: Readonly<Record<string, string>> = {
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
};
function url(step: Step, via = ''): string {
  const query = new URLSearchParams({ journey: step });
  if (via) query.set('via', via);
  return '?' + query.toString() + '#/how-it-works/journey';
}
function outcome(rule: RowRule, step: Step): ReactNode {
  const target = rule.to[0];
  const next = target === 'same' ? step : target;
  const caption = captions[rule.key];
  if (!caption) return '';
  if (next === 'closed-completed' || next === 'closed-not-planned')
    return <span>{caption} → Close the issue without a merge</span>;
  if (!isStep(next)) return '';
  return (
    <a href={url(next, rule.key)}>
      {caption} <b>→ {steps[next][0]}</b>
    </a>
  );
}
function branches(step: Step): ReactNode {
  if (step === 'created')
    return external.includes('take-into-plan') ? (
      <>
        <a href={url('plan')}>
          The intake check passes <b>→ Make a plan</b>
        </a>
        <span>
          Missing information? The issue waits for an answer. An unfinished dependency can also
          delay intake.
        </span>
      </>
    ) : (
      ''
    );
  if (step === 'merged')
    return (
      <a href={url('created')}>
        Follow another issue <b>↺ Start again</b>
      </a>
    );
  const available = rules.filter((r) => r.from.some((s) => s === step));
  const forward = list(available.filter((r) => main.includes(r.key)).map((r) => outcome(r, step)));
  const other = list(available.filter((r) => !main.includes(r.key)).map((r) => outcome(r, step)));
  const merged =
    step === 'merge' && external.includes('merge-done') ? (
      <a href={url('merged')}>
        GitHub merges the change <b>→ Merged</b>
      </a>
    ) : (
      ''
    );
  return (
    <>
      {forward}
      {merged}
      {other}
    </>
  );
}
function stageDetails(step: Step, via: string | null): ReactNode {
  const [name, owner, what, example] = steps[step];
  const cause = rules.find(
    (r) =>
      r.key === via &&
      (r.to.some((t) => t === step) || (r.to.includes('same') && r.from.some((s) => s === step))),
  );
  const why = cause && captions[cause.key];
  const relevant = rules.filter((r) => r.from.some((s) => s === step));
  const evidence = list(
    relevant.map((r) => (
      <li>
        <code>{r.key}</code> → {r.to.join(' / ')}
        {r.events.kind === 'none' ? '' : ' · ' + r.events.markers.join(', ')}
      </li>
    )),
  );
  const live =
    step === 'created'
      ? '#/issues'
      : step === 'merged'
        ? '#/events'
        : '?flow=Delivery&node=' + step + '#/workflows';
  return (
    <>
      <div className="journey-info">
        <div>
          {why ? <small>What happened · {why}</small> : ''}
          <h3>
            {name} · {owner}
          </h3>
          <p>{what}</p>
          <p className="example">{example}</p>
          <a href={live}>
            {step === 'merged'
              ? 'Open recent activity'
              : step === 'created'
                ? 'Open issues'
                : 'See work at this stage'}{' '}
            →
          </a>
        </div>
        <div>
          <h3>What happens next?</h3>
          <div className="outcomes">{branches(step)}</div>
        </div>
      </div>
      {evidence ? (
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
  const nodes = path.map((id, i) => ({
    title: String(i + 1) + ' · ' + steps[id][0],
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
