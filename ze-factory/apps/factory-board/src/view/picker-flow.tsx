import { detailLevels, detailOf } from './detail.ts';
import { Sequence } from './canvas.tsx';
import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import type { FactoryBoardState } from '../model/types.ts';
import type { Catalog } from '../model/workflow.ts';

interface Phase {
  readonly title: string;
  readonly hint: string;
  readonly branch: string;
  readonly rules: readonly (readonly [string, string, string])[];
}

function rankingText(catalog: Catalog | undefined): string {
  const priority = catalog?.priorities.map((label) => label.replace('priority:', '')).join(' → ');
  const stages = catalog?.order.join(' → ');
  const ranking = [priority, stages].filter(Boolean).join(' · ');
  return ranking === '' ? 'Waiting for ranking rules from the catalog.' : ranking;
}
function phases(catalog: Catalog | undefined): readonly Phase[] {
  return [
    {
      title: 'Find a worker',
      hint: 'Is anyone free to take another task?',
      branch: 'Busy → wait',
      rules: [
        [
          'Recover pending claims',
          'If the last request timed out, check GitHub before trying again. After a restart, check which work still belongs to this worker.',
          'A saved run without a claim comment ID triggers a recovery check.',
        ],
        [
          'Find a free slot',
          'Wait if the computer is paused or all workers are busy. Otherwise, read the open issues, proposed changes and reservations once for everyone on this computer.',
          'Each slot applies its own stage permissions, model and vendor policy.',
        ],
      ],
    },
    {
      title: 'Check the stage',
      hint: 'Recover missing stages from issue and PR history before ranking.',
      branch: 'Unclear → skip',
      rules: [
        [
          'Restore a missing stage',
          'Start with hotfixes. Read issue comments, linked PR comments and reviews in time order. Use the latest workflow handoff, verdict or explicit stage answer. Leave existing stages alone.',
          'Inspect up to 5 issues per pass. RED READY → red-review. A matching test approval → green. GREEN READY → code-review. Only a code approval for the current head permits merge from a verdict.',
        ],
        [
          'Start an urgent fix',
          'A new unblocked hotfix without workflow history or a linked PR enters planning. Ordinary backlog waits for intake. Unclear history, active locks and owner waits stay out of automatic intake.',
          'Recheck the open issue, add stage:plan for a new hotfix or the recovered stage, then verify the single stage before ranking in this pass.',
        ],
        [
          'Check scope',
          'Skip owner waits, epics, tracking items and process polish. Check the worker can perform the stage.',
          'wait:owner excludes work. Decisions require a known asker vendor different from the worker’s.',
        ],
      ],
    },
    {
      title: 'Sort the work',
      hint: 'Compare each rule in order. Only ties reach the next rule.',
      branch: 'Resume unfinished work',
      rules: [
        [
          'Resume before new work',
          'First let the worker finish what it already reserved. Then check any tasks it was asked to try first.',
          'The runner requests up to 20 picks per slot. Explicit preferences follow resumable claims.',
        ],
        [
          'Fix failed checks',
          'If automatic tests fail on an approved change or one waiting to merge, fix that first. Next come failures in code review. Drafts get no boost.',
          'Use current-head failures. A running check can still prevent a claim.',
        ],
        [
          'Prefer open PRs',
          'Fix changes that clash with other changes first, except drafts. Prefer existing pull requests. Slow down new plans and tests when the next stage is full.',
          'Hotfix and P0 bypass these work limits. Local limits are checked again before claiming.',
        ],
        [
          'Break ties',
          'Compare priority, then stage, then how many issues this would unblock. Oldest wins the remaining tie.',
          rankingText(catalog),
        ],
      ],
    },
    {
      title: 'Verify & repair',
      hint: 'Check GitHub one more time. Someone else may have started work.',
      branch: 'Blocked → try next',
      rules: [
        [
          'Check what is blocking work',
          'Reviews and decisions wait for earlier tasks. Writing a plan, tests or code can continue while a decision is open, unless someone already paused the work for that decision.',
          'A RELEASED marker with reason=blocked keeps work parked while its decision is open.',
        ],
        [
          'Find a different reviewer',
          'Workers cannot review their own changes or fix the test they wrote. Some reviews also need a different model provider or a fresh reviewer. Skip reviews that already have a result.',
          'Check READY and VERDICT markers. Code review and merge require a non-draft PR with completed checks.',
        ],
        [
          'Check for updates',
          'Make sure the work is still at the same stage, free and ready. Give recent updates time to appear.',
          'A changed stage or another live holder rules out this attempt.',
        ],
        [
          'Repair missing links',
          'If an open prerequisite is named in the issue but missing from GitHub dependencies, restore the link and skip this item.',
          'Read the Depends on line. A cycle or failed lookup leaves eligibility unconfirmed.',
        ],
        [
          'Recover stale claims',
          'If a reservation expired, check that nobody renewed it. Only remove an old lock if no one else has taken over.',
          'For expiry, re-read the marker ID and check for a live holder. Post RELEASED with reason=lease-expired before deleting the claim ref.',
        ],
      ],
    },
    {
      title: 'Claim & run',
      hint: 'Only a confirmed claim starts work. Competing workers can change the outcome.',
      branch: 'Lost race → try next',
      rules: [
        [
          'Confirm ownership',
          'Reserve the step on GitHub and check who actually got it. If another worker won, try the next task. If the answer is unclear, check again before retrying.',
          'The lock is claim/{stage}-{issue}. The newest CLAIM must confirm ownership.',
        ],
        [
          'Run one step',
          'Give the worker instructions and keep its reservation active. When it finishes, check the latest progress before choosing again.',
          'The heartbeat checks for a newer holder or release.',
        ],
        [
          'Sync PR labels',
          'After a pass without a fatal error, copy issue stages to linked PRs. The next pass reads the result.',
          'Check up to 5 pairs when idle or 1 pair within 5 seconds after claiming work. Remove obsolete PR stages even if the issue has none. Skip issues with multiple stages. Never infer an issue stage from a PR.',
        ],
      ],
    },
  ];
}

export function pickerOptions(params: URLSearchParams): Record<string, string> {
  const detail = detailOf(params);
  const phase = params.get('phase') ?? '';
  if (detail === undefined) return {};
  return /^[1-5]$/u.test(phase) ? { detail, phase } : { detail };
}
function toneOf(index: number, active: boolean): string {
  if (active) return 'now';
  return index === 3 ? 'recovery' : '';
}

export function pickerFlow(
  _state: FactoryBoardState,
  params: URLSearchParams,
  catalog: Catalog | undefined,
  destination: 'picker' | 'how-it-works' = 'picker',
): ReactNode {
  const detail = pickerOptions(params)['detail'] ?? 'Overview';
  const url = (level: string, phase = ''): string => {
    const query = new URLSearchParams({ help: destination, detail: level });
    if (phase !== '') query.set('phase', phase);
    if (params.get('skipped') === 'hide') query.set('skipped', 'hide');
    const page = destination === 'picker' ? destination : 'how-it-works/picker';
    return `?${query.toString()}#/${page}`;
  };
  const choices = list(
    detailLevels.map((level) => (
      <a href={url(level)} className={detail === level ? 'on' : ''}>
        {level}
      </a>
    )),
  );
  const steps = phases(catalog);
  const selected = steps.findIndex((_, i) => String(i + 1) === params.get('phase'));
  const nodes = steps.map((step, i) => {
    const id = String(i + 1);
    const active = selected === i && detail !== 'Overview';
    return {
      title: `${id} · ${step.title}`,
      subtitle: step.branch,
      hint: step.hint,
      shape: 'action' as const,
      tone: toneOf(i, active),
      href: url('Advanced', active ? '' : id),
    };
  });
  const rows =
    detail === 'Overview'
      ? ''
      : list(
          steps.map((step, i): ReactNode => {
            if (selected !== -1 && selected !== i) return '';
            const rules = list(
              step.rules.map(([label, text, evidence]) => (
                <div>
                  <strong>{label}</strong>
                  <div>
                    {text}
                    {detail === 'Advanced' ? <small>{evidence}</small> : ''}
                  </div>
                </div>
              )),
            );
            return (
              <section className="pick-rules">
                <h3>
                  {String(i + 1)} · {step.title}
                </h3>
                {rules}
              </section>
            );
          }),
        );
  const reset =
    selected !== -1 && detail !== 'Overview' ? <a href={url(detail)}>Show all steps</a> : '';
  return (
    <section className="box picker-map">
      <div className="bar">
        <h2>Inside the picker</h2>
        <div className="choices">{choices}</div>
      </div>
      <Sequence items={nodes} />
      <details>
        <summary>Picker steps as text</summary>
        <ol>
          {nodes.map((n) => (
            <li key={n.href}>
              <a href={n.href}>{n.title}</a> · {n.hint}
            </li>
          ))}
        </ol>
      </details>
      <p className="meta">
        {detail === 'Overview' ? 'Select a step above to see its rules. ' : ''}The director also
        checks that pull requests show the same stage as their issues, even after assigning work.{' '}
        {reset}
      </p>
      {pickerEvidence(catalog)}
      {rows}
    </section>
  );
}

function lateText(round: number): string {
  return round === 0 ? 'In late review rounds' : `From round ${String(round)}`;
}
function pickerEvidence(catalog: Catalog | undefined): ReactNode {
  const order = [
    [
      'Failed checks',
      'Approved or merge-stage PR first, then code review, then everything else. Drafts get no repair boost.',
    ],
    ['Merge conflicts', 'A conflicting non-draft PR wins a tie.'],
    ['Open PR', 'Finish a change already in progress before opening another.'],
    [
      'Capacity',
      'Delay new planning or test writing if downstream work is full. Hotfix and P0 bypass this limit.',
    ],
    [
      'Priority',
      catalog?.priorities.map((p) => p.replace('priority:', '')).join(' → ') ??
        'Reading priority order…',
    ],
    ['Stage', catalog?.order.join(' → ') ?? 'Reading stage order…'],
    ['Impact', 'More dependent issues first.'],
    ['Age', 'Oldest issue first. Exact ties keep the original order.'],
  ];
  const markers = [
    [
      'CLAIM',
      'stage, worker, lease-until',
      'A live reservation belongs to its worker. Recheck an expired lease before taking over.',
    ],
    [
      'RELEASED',
      'stage, reason',
      'A newer release ends a reservation. With reason=blocked and an open decision, author work can remain parked.',
    ],
    ['PLAN READY', 'planner, model', 'Identify the plan author before assigning plan review.'],
    [
      'RED READY',
      'worker, model',
      'Identify the test author. That worker cannot implement the fix or review their own tests.',
    ],
    [
      'GREEN READY',
      'worker, model',
      'Check the author before code review or merge. A vendor restriction can exclude a second worker too.',
    ],
    [
      'VERDICT:',
      'APPROVED or CHANGES_REQUESTED',
      'A verdict newer than the handoff prevents repeating the same review.',
    ],
    ['MERGE WITHDRAWN', 'time of comment', 'A withdrawal after the verdict allows another review.'],
    [
      'ROUND:',
      'round number on a marker',
      `${lateText(catalog?.lateRound ?? 0)}, a previous claim at this stage can exclude a repeat reviewer.`,
    ],
  ];
  const results = [
    ['handed-off', 'The worker passed the result on. Look for the next stage and a new claim.'],
    [
      'completed',
      'This run finished. Check the issue or merge queue to see whether the whole request is done.',
    ],
    ['blocked', 'Read the dependency or question before retrying.'],
    ['paused / stopped', 'Check the runner and the last release before expecting another attempt.'],
    ['failed', 'Read the last run and its evidence. A local cooldown may delay a retry.'],
    [
      'ownership-lost',
      'The worker lost the reservation. Check the newest claim before assuming nobody is working.',
    ],
  ];
  return (
    <div className="picker-evidence">
      <details data-lesson="sort-order">
        <summary>Why a P2 can come before a hotfix · 8 sorting rules</summary>
        <p>
          Compare the first rule. Only ties reach the next one. A P2 with failing checks on approved
          code beats a hotfix without a PR. Each free worker can resume its own claim first, then
          try local preferences on its shortlist.
        </p>
        <ol>
          {list(
            order.map(([title, text]) => (
              <li>
                <b>{title}</b> · {text ?? ''}
              </li>
            )),
          )}
        </ol>
      </details>
      <details data-lesson="marker-list">
        <summary>Which GitHub markers does the picker read?</summary>
        <p>
          It reads the first line of issue and PR comments. A marker is a short message left by a
          worker. ROUND can appear on another line. Stage repair also reads review history and
          explicit stage answers.
        </p>
        <div className="pick-rules">
          {list(
            markers.map(([word, fields, meaning]) => (
              <div>
                <code>{word}</code>
                <div>
                  {meaning}
                  <small>{fields}</small>
                </div>
              </div>
            )),
          )}
        </div>
      </details>
      <details data-lesson="outcome-list">
        <summary>What happens when a worker finishes?</summary>
        <p>
          Follow the claim → step → result → release. The director checks the latest state before
          assigning more work. A result describes one attempt.
        </p>
        <div className="pick-rules">
          {list(
            results.map(([label, text]) => (
              <div>
                <code>{label}</code>
                <div>{text}</div>
              </div>
            )),
          )}
        </div>
        <a href="#/runs">Inspect recent runs →</a>
      </details>
    </div>
  );
}
