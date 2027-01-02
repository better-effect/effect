import { STAGES } from '@better-effect/tools-pick';
import { NO_LIMIT } from '@better-effect/zf-model';
import type { GateFinding, OrderInput, WorkOrder } from '@better-effect/zf-model';
import { DATA_RULE } from './order-rules.ts';

export const SCRATCH_END_TEXT =
  'The agent-director removes a scratch worktree at the end of the run, and first saves any change in it as a patch in the run folder. It keeps the room of your slot for the next order.';

export const UNBUILT_TEXT =
  'not installed and not built (a `run-tests` or `run-target` request installs and builds it before its run)';

export type FollowUpCause =
  | { readonly kind: 'verified'; readonly lines: readonly string[] }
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
      readonly pickPosted?: boolean;
    }
  | {
      readonly kind: 'gate';
      readonly effectsDone: number;
      readonly gate: string;
      readonly round: number;
      readonly findings: readonly GateFinding[];
      readonly head?: string | undefined;
    }
  | {
      readonly kind: 'refused';
      readonly lines: readonly string[];
      readonly effectsDone: number;
    };

function pickText(vendor: string): string {
  return `The first 2 effects of your first result are done: the comment with the marker \`pick\` and the label \`picked-by:${vendor}\`. The agent-director does not do them twice. Write only the effects after them, or write them first again, unchanged.`;
}

function inputsPart(
  order: WorkOrder,
  cause: Extract<FollowUpCause, { kind: 'inputs' }>,
): readonly string[] {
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
    const state = prepared ? 'installed and built' : UNBUILT_TEXT;
    const stopped =
      conflicts.length === 0
        ? ''
        : ` The merge of main stopped with conflicts in: ${conflicts.join(', ')}. Report the conflict to the director. Do not edit the scratch worktree. The scratch worktree does not measure the branch until each conflict is resolved with the side of the branch.`;
    lines.push(
      `- Your scratch worktree is \`${path}\`, detached at \`${base}\`, ${state}.${stopped} ${SCRATCH_END_TEXT}`,
    );
  }
  return [...lines, ...(cause.pickPosted === true ? [pickText(order.vendor)] : []), DATA_RULE];
}

function effectsText(effectsDone: number): string {
  return effectsDone === 0
    ? 'No effect is done.'
    : `The first ${String(effectsDone)} effects are done: put them first again, unchanged and in the same order. The agent-director does not do them twice. Change only the refused effect and the effects after it.`;
}

function gateEffectsText(effectsDone: number): string {
  return effectsDone === 0
    ? 'No effect of your result is done, because the gates run before the first effect. For the first exit, keep each effect in the result that you write again. The blocked exit drops the effect `push`, the ready marker and the swap.'
    : `The gates run before the next effect. ${effectsText(effectsDone)}`;
}

function refusedPart(cause: Extract<FollowUpCause, { kind: 'refused' }>): readonly string[] {
  return [`Your result was refused: ${cause.lines.join(' ')}`, effectsText(cause.effectsDone)];
}

export const MAX_FINDINGS = 20;
const PLAN_BASE_GATE = 'plan-base';
const PLAN_BASE_EXITS =
  'To read the changed files, send a `scratch-worktree` request with the base `origin/main`: the director makes a new one when main moved. Your exits: change the plan in the body file and write the result again, or end with `blocked` and a cause that starts with `gate not mine: plan-base:`, with the record of a blocked case.';

function findingPart(found: GateFinding): readonly string[] {
  const logs =
    found.logs.length === 0 ? '' : ` Logs: ${found.logs.map((log) => `\`${log}\``).join(', ')}.`;
  const exit = found.exit === undefined ? [] : [`  ${found.exit}`];
  const end = /[.!?:]$/u.test(found.what) ? '' : '.';
  return [`- ${found.what}${end}${logs}`, ...exit];
}

const REMOTE_GATE = 'remote-moved';
const REMOTE_EXIT =
  'You may not merge, and a blocked item waits for a person who is not needed here. Your one exit: end with the outcome `failed`, the reason `stopped` and a cause that starts with `environment: remote-moved`. Add no effect. Your commits stay in the worktree.';

const OLD_LINE_EXIT =
  'A finding on an old line of a file that your change touches is yours, because a touched file passes every rule: fix it in the same change. When that fix needs a file or a change that the plan does not hold, report a plan gap: the comment `plan-gap` and the swap to `plan`, with no `push`.';

const FROZEN_GATES: readonly string[] = Object.freeze(['main-merge', 'frozen-paths']);
const DISPUTE_EXIT =
  ' For a frozen test that stays in the way, your exit is the dispute: the comment `dispute` and the swap `green-dispute`, without the effect `push`. The runner then skips this gate. Do not end with `blocked` for it.';

export function gateExitsText(gate: string, editing = false, green = false): string {
  if (gate === REMOTE_GATE && editing) return REMOTE_EXIT;
  if (gate === PLAN_BASE_GATE) return PLAN_BASE_EXITS;
  if (editing) {
    return `Your exits: edit the files of the worktree and send \`change\` again, with the head that the director named as \`base\`, or end with \`blocked\` and a cause that starts with \`gate not mine: ${gate}:\`, with the record of a blocked case. A result with no new change gets the same failure back at once, with no gate run.${green && FROZEN_GATES.includes(gate) ? DISPUTE_EXIT : ''} ${OLD_LINE_EXIT}`;
  }
  return `Your exits: change the tree and commit, or end with \`blocked\` and a cause that starts with \`gate not mine: ${gate}:\`, with the record of a blocked case. A result with no new commit gets the same failure back at once, with no gate run.`;
}

export function redFlagExits(gate: string): readonly string[] {
  return gate === 'red-proof'
    ? [
        'When the failures are your new RED cases and only the field `expectedRedFailures` was missing or `false`: edit no file, and send the same result again with `"expectedRedFailures": true`. When that result held a `change`, keep it with the same `message` and no `patch`, and set `base` to the head that the director named, although you changed no file. The gates then run again on the commit that they already have. The rule below about a result with no new change does not hold for it.',
        'When a review edit strengthens an existing `[regression]` case, the plan expects the repair to pass, and every changed spec passes: when the only problem is that `expectedRedFailures` was `true`, edit no file, and send the same result again with `"expectedRedFailures": false`. Keep the same `message`, set `base` to the head that the director named, and send no `patch`. Keep the assertion and evidence against the wrong implementation; an old case that fails still counts as a failure. This correction is exempt from the general rule below about a result with no new change.',
      ]
    : [];
}

function roundText(round: number, limit: number): string {
  return limit === NO_LIMIT ? String(round) : `${String(round)} of ${String(limit)}`;
}

function gatePart(
  order: WorkOrder,
  cause: Extract<FollowUpCause, { kind: 'gate' }>,
): readonly string[] {
  const shown = cause.findings.slice(0, MAX_FINDINGS);
  const more = cause.findings.length - shown.length;
  return [
    `The gate \`${cause.gate}\` failed after your result (round ${roundText(cause.round, order.limits.gateRounds)}).`,
    ...redFlagExits(cause.gate),
    ...shown.flatMap(findingPart),
    ...(more > 0 ? [`and ${String(more)} more findings: read the logs`] : []),
    gateExitsText(cause.gate, STAGES[order.state]?.code === true, order.state === 'green'),
    ...(cause.head === undefined
      ? []
      : [
          `The director committed your change. The head of the worktree is now \`${cause.head}\`: use it as \`base\` of the next \`change\`.`,
        ]),
    gateEffectsText(cause.effectsDone),
  ];
}

function partOf(order: WorkOrder, cause: FollowUpCause): readonly string[] {
  switch (cause.kind) {
    case 'inputs':
      return inputsPart(order, cause);
    case 'verified':
      return cause.lines;
    case 'refused':
      return refusedPart(cause);
    case 'gate':
      return gatePart(order, cause);
    default:
      return cause satisfies never;
  }
}

export function renderFollowUp(order: WorkOrder, k: number, cause: FollowUpCause): string {
  const part = partOf(order, cause);
  return `${[
    `# Work order ${order.runId}, follow-up ${String(k)}`,
    '',
    ...part,
    '',
    `Your earlier result is \`${order.runDir}/result-${String(k - 1)}.json\`. Go on from where you stopped. Write \`result.json\` again, as "How you answer" of \`${order.runDir}/work-order.md\` says.`,
  ].join('\n')}\n`;
}
