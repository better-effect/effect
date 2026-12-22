import type { OrderInput, WorkOrder } from '@better-effect/zf-model';

export const SCRATCH_END_TEXT =
  'The agent-director removes a scratch worktree at the end of the run, and first saves any change in it as a patch in the run folder. It keeps the room of your slot for the next order.';

export type FollowUpCause =
  | {
      readonly kind: 'inputs';
      readonly asked: readonly string[];
      readonly files: readonly OrderInput[];
      readonly failed: readonly { readonly asked: string; readonly file: string }[];
      readonly scratch:
        | {
            readonly path: string;
            readonly base: string;
            readonly conflicts: readonly string[];
            readonly prepared: boolean;
          }
        | undefined;
    }
  | { readonly kind: 'gate'; readonly gate: string; readonly log: string; readonly round: number }
  | {
      readonly kind: 'refused';
      readonly lines: readonly string[];
      readonly effectsDone: number;
    };

function inputsPart(cause: Extract<FollowUpCause, { kind: 'inputs' }>): readonly string[] {
  const lines = [
    `You asked for: ${cause.asked.join(', ')}. The agent-director did it:`,
    ...cause.files.map((file) => `- \`${file.path}\`: ${file.what}`),
    ...cause.failed.map(
      (item) =>
        `- \`${item.file}\`: the request \`${item.asked}\` failed; the file holds the error. Decide without that input.`,
    ),
  ];
  if (cause.scratch !== undefined) {
    const { path, base, conflicts, prepared } = cause.scratch;
    const state = prepared ? 'installed and built' : 'not installed and not built';
    const stopped =
      conflicts.length === 0
        ? ''
        : ` The merge of main stopped with conflicts in: ${conflicts.join(', ')}. Take the side of main in each of them, install, and run the generators again.`;
    lines.push(
      `- Your scratch worktree is \`${path}\`, detached at \`${base}\`, ${state}.${stopped} ${SCRATCH_END_TEXT}`,
    );
  }
  return lines;
}

function refusedPart(cause: Extract<FollowUpCause, { kind: 'refused' }>): readonly string[] {
  const done =
    cause.effectsDone === 0
      ? 'No effect is done.'
      : `The first ${String(cause.effectsDone)} effects are done: put them first again, unchanged and in the same order. The agent-director does not do them twice. Change only the refused effect and the effects after it.`;
  return [`Your result was refused: ${cause.lines.join(' ')}`, done];
}

function partOf(order: WorkOrder, cause: FollowUpCause): readonly string[] {
  switch (cause.kind) {
    case 'inputs':
      return inputsPart(cause);
    case 'refused':
      return refusedPart(cause);
    case 'gate':
      return [
        `The gate \`${cause.gate}\` failed after your result (round ${String(cause.round)} of ${String(order.limits.gateRounds)}). Its log is \`${cause.log}\`. Repair the cause in your worktree.`,
        'No effect of your result is done, because the gates run before the first effect. Keep each effect in the result that you write again.',
      ];
    default:
      return cause satisfies never;
  }
}

export function renderFollowUp(order: WorkOrder, k: number, cause: FollowUpCause): string {
  const part = partOf(order, cause);
  return `${[
    `# Work order ${order.runId}, round ${String(k)}`,
    '',
    ...part,
    '',
    `Your earlier result is \`${order.runDir}/result-${String(k - 1)}.json\`. Go on from where you stopped. Write \`result.json\` again, as "How you answer" of \`work-order.md\` says.`,
  ].join('\n')}\n`;
}
