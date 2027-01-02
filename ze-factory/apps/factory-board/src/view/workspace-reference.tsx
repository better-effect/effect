import type { Flow } from '@better-effect/tools-pick/workflows';
import { useState } from 'react';
import { Sequence } from './canvas.tsx';
import { itemCount, pathOf } from './workspace-parts.tsx';

type Steps = readonly (readonly [string, string])[];

const PROCESS_STEPS: Steps = Object.freeze([
  Object.freeze([
    'Route request',
    'Identify which workflow or instruction the request changes.',
  ] as const),
  Object.freeze([
    'Check schema',
    'Check that the updated process has all required fields.',
  ] as const),
  Object.freeze([
    'Check links',
    'Check that references point to existing instructions and steps.',
  ] as const),
  Object.freeze([
    'Run agent evals',
    'Exercise the updated instructions with representative tasks.',
  ] as const),
  Object.freeze(['Report gaps', 'Record anything the checks missed or could not verify.'] as const),
]);
const TRACKING_STEPS: Steps = Object.freeze([
  Object.freeze([
    'Tracking issue',
    'This record groups work. The picker considers individual tasks separately.',
  ] as const),
  Object.freeze([
    'Inspect linked issues',
    'Open the journey for the parent and follow the child issue links.',
  ] as const),
  Object.freeze([
    'Check child progress',
    'Look at completed children and outstanding blockers on the parent.',
  ] as const),
]);
const CONFLICT_STEPS: Steps = Object.freeze([
  Object.freeze(['Multiple labels', 'More than one stage label is present.'] as const),
  Object.freeze([
    'Inspect the last handoff',
    'Check the latest workflow event on the issue and its linked PR.',
  ] as const),
  Object.freeze([
    'Resolve the conflict',
    'Confirm the correct stage before changing any labels.',
  ] as const),
]);
const RESTORE_STEPS: Steps = Object.freeze([
  Object.freeze([
    'Check workflow history',
    'The picker looks for previous handoffs and reviews. A claim or a hold can prevent repair.',
  ] as const),
  Object.freeze([
    'Restore or triage',
    'A clear history can restore the stage. A new unblocked hotfix without a PR can enter planning. Other new requests wait for triage.',
  ] as const),
]);
const UNKNOWN_STEPS: Steps = Object.freeze([
  Object.freeze(['Check issue labels', 'The current labels do not establish a workflow.'] as const),
  Object.freeze([
    'Read workflow history',
    'Open a journey to check for earlier handoffs, reviews and linked work.',
  ] as const),
  Object.freeze([
    'Confirm the route',
    'Determine the correct workflow before assigning a stage.',
  ] as const),
]);

function intakeSteps(first: string): Steps {
  return [
    [first, 'The issue has no stage label. It may be new or have previous work.'],
    ...RESTORE_STEPS,
  ];
}
function stepsOf(flow: Flow, stage: string, kind: string): Steps {
  if (flow === 'Process') return PROCESS_STEPS;
  if (flow === 'Tracking') return TRACKING_STEPS;
  if (stage === 'conflicting stages') return CONFLICT_STEPS;
  if (stage === 'no stage' && (kind === 'Hotfixes' || pathOf(flow).length > 0))
    return intakeSteps(kind === 'Hotfixes' ? 'Unstaged hotfix' : 'Intake');
  return UNKNOWN_STEPS;
}
function subtitleOf(index: number, count: number, documented: boolean): string {
  if (index === 0) return itemCount(count);
  return documented ? 'process-docs-by-request' : '';
}

interface ReferencePathProps {
  readonly flow: Flow;
  readonly stage: string;
  readonly kind: string;
  readonly count: number;
  readonly advanced: boolean;
}

export const ReferencePath = ({
  flow,
  stage,
  kind,
  count,
  advanced,
}: ReferencePathProps): React.JSX.Element => {
  const [index, select] = useState(0);
  const steps = stepsOf(flow, stage, kind);
  const documented = advanced && flow === 'Process';
  return (
    <>
      <Sequence
        choose={(id) => {
          select(Number(id));
        }}
        items={steps.map(([title, hint], i) => ({
          title,
          hint,
          shape: i === 1 ? 'outcome' : 'action',
          subtitle: subtitleOf(i, count, documented),
          tone: i === index ? 'now' : '',
        }))}
      />
      <p aria-live="polite">
        <b>{steps[index]?.[0]}</b> · {steps[index]?.[1]}
      </p>
    </>
  );
};
