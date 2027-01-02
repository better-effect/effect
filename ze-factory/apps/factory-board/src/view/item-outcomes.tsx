import type { ReactNode } from 'react';
import type { RecordItem } from '../model/history.ts';
import { workflow } from '@better-effect/tools-pick/workflows';
import { Canvas } from './canvas.tsx';
import type { Link, Point } from './canvas.tsx';

type Outcome = readonly [condition: string, target: string];

function trackingOutcomes(source: RecordItem): readonly Outcome[] {
  const closed: Outcome = [
    'All child issues closed',
    'Owner checks the scope and can close the parent',
  ];
  return source.completed < source.total
    ? [['Child issues still open', 'Follow the unfinished work below'], closed]
    : [closed];
}

function lostOutcomes(labels: readonly string[]): readonly Outcome[] {
  const recovered: Outcome = ['Clear handoff in history', 'Recover the recorded stage'];
  const unclear: Outcome = ['Unclear or incomplete history', 'Wait for intake'];
  if (!labels.includes('priority:hotfix')) return [recovered, unclear];
  return [
    recovered,
    [
      'New hotfix without a PR, history or blockers',
      'Planning after the picker checks eligibility',
    ],
    unclear,
  ];
}

function outcomesOf(
  entry: RecordItem,
  source: RecordItem,
  tracking: boolean,
  where: string,
): readonly Outcome[] {
  if (tracking && entry.kind === 'Issue') return trackingOutcomes(source);
  if (entry.kind === 'PR' && source.kind === 'PR')
    return [
      ['One linked issue identified', 'Follow its workflow'],
      ['No issue identified', 'Inspect PR checks and review on GitHub'],
    ];
  if (source.labels.includes('wait:owner'))
    return [
      ['No reply yet', 'Wait for the owner'],
      ['Owner replies', 'Check the latest handoff and stage'],
    ];
  if (source.labels.includes('wait:batch'))
    return [
      ['Batch merged', 'Check the acceptance criteria for this member'],
      ['Released from batch', 'Resume individual work'],
    ];
  if (where === 'Conflicting stage labels')
    return [['Labels disagree', 'Resolve the conflict before choosing a step']];
  if (workflow(source.labels) === 'Process')
    return [
      ['Request received', 'Follow the process instructions'],
      ['Work submitted', 'Check the validation results'],
    ];
  return lostOutcomes(source.labels);
}

export function intake(
  entry: RecordItem,
  source: RecordItem,
  tracking: boolean,
  where: string,
  nextText: string,
): ReactNode {
  const paths = outcomesOf(entry, source, tracking, where);
  const points: Point[] = [
    { id: 'current', title: where, hint: nextText, tone: 'current', shape: 'stage' },
  ];
  const links: Link[] = [];
  for (const [index, [condition, target]] of paths.entries()) {
    const from = `outcome-${String(index)}`;
    const to = `to-${String(index)}`;
    points.push(
      { id: from, title: condition, shape: 'outcome' },
      { id: to, title: target, shape: 'action' },
    );
    links.push({ from: 'current', to: from }, { from, to });
  }
  return (
    <section aria-label="Possible transitions">
      <p>{nextText}</p>
      <Canvas data={{ points, links }} height={Math.max(180, paths.length * 105 + 50)} />
      <details>
        <summary>Read the possible outcomes</summary>
        {paths.map(([condition, target]) => (
          <p key={condition}>
            <strong>{condition}</strong> → {target}
          </p>
        ))}
      </details>
    </section>
  );
}
