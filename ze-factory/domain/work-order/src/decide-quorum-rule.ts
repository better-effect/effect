import type { WorkState } from '@better-effect/zf-model';

const HEAD =
  'This rule holds for this run, also when a process file says something else about who may pick and which picks count.';

const VENDORS_RULE = `The quorum in force is \`vendors\`. ${HEAD} Two counted picks come from two different vendors, and neither vendor is the vendor in the line \`Asker-vendor:\`. The oldest pick of each vendor counts. Every other pick is void.`;

function topRule(topModels: readonly string[], agentID: string): string {
  return [
    `The quorum in force is \`top-models\`. ${HEAD}`,
    `The top models are the families ${topModels.map((name) => `\`${name}\``).join(', ')}.`,
    'Two counted picks come from two different worker ids. The worker id of a pick is its field `run=` before the `@`.',
    'A pick of a top model counts when its worker id asked no part of the question: the body names the askers in the lines `Asker-worker:` and `Filed by`. When the body names no asker, the pick counts only when its vendor is not the vendor in the line `Asker-vendor:`.',
    'An older pick of another model, or with no `run=`, counts when its vendor is not the asker vendor and no older pick has its vendor.',
    `The vendors and the families of two picks may be the same. A second pick of one worker id and a pick after two counted picks are void. Your worker id is \`${agentID}\`.`,
  ].join(' ');
}

export function decideRulesOf(
  state: WorkState,
  agentID: string,
  topModels: readonly string[] | undefined,
): readonly string[] {
  if (state !== 'decide') return [];
  return [topModels === undefined ? VENDORS_RULE : topRule(topModels, agentID)];
}
