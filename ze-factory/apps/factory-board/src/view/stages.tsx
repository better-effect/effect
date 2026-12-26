import { STAGES, allowedTarget, KINDS } from '@better-effect/tools-pick/workflows';
import { useState } from 'react';
import { Canvas, type Point, type Link } from './canvas.tsx';
const repairs: Readonly<Record<string, string>> = {
  'lint-gap-files': 'Add missing plan files',
  'plan-handoff-swap-repair': 'Restore plan handoff',
  'plan-verdict-swap-repair': 'Restore plan verdict',
  'red-handoff-swap-repair': 'Restore test handoff',
  'approval-swap-repair': 'Restore approval',
  'green-handoff-swap-repair': 'Restore code handoff',
  'code-changes-swap-repair': 'Restore change request',
};
import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import { rowRules, notWorkerRows } from '@better-effect/zf-process-rules';
import type { Flow } from '../model/workflow.ts';

const roles: Readonly<Record<string, readonly [string, string]>> = {
  plan: [
    STAGES['plan']!.actor,
    'Read the request, identify the files and describe how to prove the result. A reviewer needs enough detail to catch a bad plan before anyone writes code.',
  ],
  'plan-review': [
    STAGES['plan-review']!.actor,
    'Check the proposed change against the request. Decide whether a new test is needed and whether the problem has already been solved.',
  ],
  red: [
    STAGES['red']!.actor,
    'Create a test that exposes the problem or defines the missing behavior. The director runs it before the fix. A reviewer checks why it failed.',
  ],
  'red-review': [
    STAGES['red-review']!.actor,
    'Check that the test fails for the right reason. Record the approved version so the developer cannot make the test easier just to pass it.',
  ],
  green: [
    STAGES['green']!.actor,
    'Use the approved tests, propose the smallest change that satisfies the plan and read the director’s check results. If the test itself is wrong, ask for a separate review.',
  ],
  'code-review': [
    STAGES['code-review']!.actor,
    'Check for conflicts first, then failed checks. While checks run, stay here. Once they finish, verify the latest code against the plan and the approved tests.',
  ],
  merge: [
    STAGES['merge']!.actor,
    'Compare the latest commit with the approved version. Check readiness again. The merge queue tests the change alongside other changes before it can land.',
  ],
  decide: [
    STAGES['decide']!.actor,
    'Each reviewer chooses an option. A second opinion helps catch mistakes before a person gives final approval.',
  ],
  approval: [
    STAGES['approval']!.actor,
    'Read the recommendation and decide whether to accept it. A rejection may require a new proposal.',
  ],
};
const labels: Readonly<Record<string, string>> = {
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
};
const reasons: Readonly<Record<string, string>> = {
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
};
function destination(target: string, flow: Flow): ReactNode {
  const title = labels[target] ?? target;
  if (!Object.hasOwn(roles, target)) return title;
  const fields = new URLSearchParams({ flow, node: target, detail: 'Advanced' });
  return <a href={`?${fields.toString()}#/workflows`}>{title}</a>;
}

const stepText: Readonly<Record<string, string>> = {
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
};
export { routeSteps } from '@better-effect/zf-process-rules';
export function stepGuide(steps: readonly string[], advanced: boolean): ReactNode {
  if (!steps.length) return '';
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
              <p>
                {Object.hasOwn(stepText, step)
                  ? stepText[step]!
                  : 'This step was reported by a running worker. Open its run for the recorded instructions and result.'}
              </p>
              {advanced ? <code>{step}</code> : ''}
            </li>
          )),
        )}
      </ol>
    </details>
  );
}
export function stageGuide(stage: string, flow: Flow, advanced = false): ReactNode {
  if (!Object.hasOwn(roles, stage)) return '';
  const [actor, goal] = roles[stage]!;
  const rules = rowRules().filter((r) => r.from.some((s) => s === stage));
  const rows = list(
    rules.map((r) => {
      const markers = r.events.kind === 'none' ? r.evidence : r.events.markers;
      const proof = advanced ? (
        <small>
          {r.key}
          {markers?.length ? ' · ' + markers.join(', ') : ''}
        </small>
      ) : (
        ''
      );
      return (
        <div>
          <div>
            <strong>{repairs[r.key] ?? branches[r.key] ?? r.key.replaceAll('-', ' ')}</strong>
            <br />
            {reasons[r.key] ?? r.key}
            {proof}
          </div>
          <b>
            →{' '}
            {list(
              r.to.map((t) => destination(t, flow)),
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
        <strong>{actor}</strong> · {goal}
        {manual}
      </p>
      {rows ? (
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

// The historical path uses GitHub events. Only the branches below describe possible outcomes.
const branches: Readonly<Record<string, string>> = {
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
};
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
    label: repairs[r.key] ?? branches[r.key] ?? r.key.replaceAll('-', ' '),
    text: reasons[r.key] ?? r.key,
    targets: r.to,
    proof: (r.events.kind === 'none' ? r.evidence : r.events.markers)?.join(' · ') ?? '',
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
export function stageTarget(
  target: string,
  flow: string,
  options?: { kind: string; detail: string },
): { title: string; href: string } {
  return {
    title: labels[target] ?? target,
    href: Object.hasOwn(roles, target)
      ? '?' +
        new URLSearchParams({ flow, node: target, detail: 'Advanced', ...options }).toString() +
        '#/workflows'
      : '',
  };
}
type Counts = Readonly<Record<string, number>>;
export function forks(
  stage: string,
  flow: Flow,
  signal = '',
  step = '',
  counts?: Counts,
  options?: { kind: string; detail: string },
): ReactNode {
  if (!Object.hasOwn(roles, stage)) return '';
  return (
    <Branches key={flow + stage + signal} {...{ stage, flow, signal, step, counts, options }} />
  );
}
function Branches({
  stage,
  flow,
  signal,
  step,
  counts,
  options,
}: {
  stage: string;
  flow: Flow;
  signal: string;
  step: string;
  counts: Counts | undefined;
  options: { kind: string; detail: string } | undefined;
}) {
  const [actor, goal] = roles[stage]!;
  const count = (s: string) => (counts ? String(counts[s] ?? 0) + ' open' : '');
  const technical = options?.detail === 'Advanced';
  const [expanded, toggle] = useState(false);
  const [selection, select] = useState('');
  const variant = flow === 'Delivery' ? KINDS.find((k) => k === options?.kind) : undefined;
  const steps = transitionRows(stage, signal).flatMap((row) => {
    if (!variant || !row.targets.length) return [row];
    const targets = row.targets.filter((target) => allowedTarget(variant, stage, row.key, target));
    return targets.length ? [{ ...row, targets }] : [];
  });
  const common = steps.filter(
    (s) =>
      [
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
      ].includes(s.key) || s.key === signal,
  );
  const first = [
    ...new Set([...common.filter((s) => s.key === signal), ...common, ...steps]),
  ].slice(0, 4);
  const visible = expanded ? [...first, ...steps.filter((row) => !first.includes(row))] : first;
  const active =
    visible.find((s) => s.key === selection) ?? visible.find((s) => s.key === signal) ?? visible[0];
  const rule = technical ? rowRules().find((r) => r.key === active?.key) : undefined;
  const points: Point[] = [
    {
      id: 'current',
      title: stageTarget(stage, flow).title,
      subtitle: [step.replaceAll('-', ' ') || actor, count(stage)].filter(Boolean).join(' · '),
      hint: goal,
      tone: options ? 'now' : 'current',
    },
  ];
  const links: Link[] = [];
  for (const row of visible) {
    const tone =
      row.key === signal
        ? 'observed'
        : row === active
          ? 'now'
          : Object.hasOwn(repairs, row.key)
            ? 'recovery'
            : '';
    points.push({
      id: row.key,
      title: row.label,
      shape: 'outcome',
      subtitle:
        technical && stage !== 'decide'
          ? row.key
          : row.key === signal
            ? 'Observed on this item'
            : row === active
              ? 'Selected outcome'
              : '',
      hint: row.text,
      tone,
    });
    links.push({ from: 'current', to: row.key, tone });
    for (const t of row.targets) {
      const dest = stageTarget(t, flow, options);
      const waiting = stage === 'decide' && t === 'same';
      const id = 'to-' + (waiting ? row.key : t);
      if (!points.some((p) => p.id === id))
        points.push({
          id,
          ...dest,
          ...(waiting
            ? {
                title:
                  row.key === 'first-pick' ? 'Wait for a second vote' : 'Ask the owner to choose',
              }
            : {}),
          shape: t.startsWith('closed-') || t === 'Merged' ? 'terminal' : 'stage',
          subtitle: waiting
            ? 'Still in Decide'
            : dest.href
              ? (technical && stage !== 'decide' ? 'stage:' + t + ' · ' : '') + count(t)
              : '',
        });
      links.push({ from: row.key, to: id, tone });
    }
  }
  return (
    <>
      <div className="branch-toolbar">
        <span>
          {actor} · {visible.length} of {steps.length} outcomes
        </span>
        {steps.length > 4 && (
          <button type="button" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
            {expanded ? 'Show common outcomes' : 'Show all ' + String(steps.length) + ' outcomes'}
          </button>
        )}
      </div>
      <Canvas
        data={{ points, links }}
        choose={select}
        height={expanded ? 570 : Math.min(420, steps.length * 100 + 80)}
      />
      {active && (
        <div className="branch-caption" aria-live="polite">
          <div>
            <b>{active.label}</b>
            {' · '}
            {active.text}
          </div>
          {rule && (
            <details className="rule-evidence" key={rule.key}>
              <summary>How the factory recognizes this outcome</summary>
              {stage === 'decide' && (
                <p>
                  {rule.key === 'first-pick'
                    ? 'The AI leaves its vote in a GitHub comment. A label records which company it came from so a second vote from that company cannot count.'
                    : rule.key === 'agreed-pick'
                      ? 'The second AI records its vote and the agreement in GitHub comments. The issue moves from stage:decide to stage:approval.'
                      : 'The disagreement is recorded in a comment. The wait:owner label tells workers to leave the choice to the owner.'}
                </p>
              )}
              {rule.events.kind !== 'none' && (
                <div>
                  {rule.events.kind === 'optional'
                    ? 'Optional comment markers'
                    : rule.events.kind === 'one-of'
                      ? 'Required comment markers (any one)'
                      : 'Required comment markers'}{' '}
                  ·{' '}
                  {rule.events.markers.map((m) => (
                    <code key={m}>{m}</code>
                  ))}
                </div>
              )}
              {rule.evidence?.length ? (
                <div>
                  Supporting evidence ·{' '}
                  {rule.evidence.map((m) => (
                    <code key={m}>{m}</code>
                  ))}
                </div>
              ) : null}
              {rule.labels.length > 0 && (
                <div>
                  Required labels ·{' '}
                  {rule.labels.map((l) => (
                    <code key={l}>{l}</code>
                  ))}
                </div>
              )}
              <div>
                Internal name for this outcome · <code>{rule.key}</code>
              </div>
            </details>
          )}
          {!options && active.proof && (
            <details>
              <summary>Evidence for this outcome</summary>
              <code>{active.proof}</code>
            </details>
          )}
        </div>
      )}
    </>
  );
}
