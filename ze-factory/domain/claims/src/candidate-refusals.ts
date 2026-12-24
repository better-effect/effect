import type { Board, Pick } from '@better-effect/tools-pick';
import { skipOf } from '@better-effect/zf-model';
import type { Skip } from '@better-effect/zf-model';
import { NOT_FRESH } from './candidate-check.ts';
import type { LineCheck } from './candidate-check.ts';
import type { CandidateMemory, CandidatePorts } from './candidate-ports.ts';
import { noteOnce } from './candidate-skip.ts';

export const REFUSAL_KEEP_MS = 1_800_000;

export interface Refusal {
  readonly stamp: string;
  readonly until: number;
  readonly skip: Skip;
}

interface Asked {
  readonly board: Board;
  readonly line: Pick;
  readonly worker: string;
  readonly now: number;
}

function keyOf(asked: Asked): string {
  return `${String(asked.line.number)}:${asked.line.state}:${asked.worker}`;
}

function stampOf(asked: Asked): string | undefined {
  const { board, line } = asked;
  const issue = board.issues.find((each) => each.number === line.number)?.updatedAt;
  if (issue === undefined) return undefined;
  if (line.pull === undefined) return issue;
  const pull = board.pulls.find((each) => each.number === line.pull);
  return pull?.updatedAt === undefined
    ? undefined
    : [issue, pull.updatedAt, pull.headSha].join('|');
}

function lastingSkip(check: LineCheck): Skip | undefined {
  if (check.kind === 'unknown' && check.scope === 'worker') return skipOf('unknown', check.why);
  const lasting = check.kind === 'skip' && check.scope === 'worker' && check.why !== NOT_FRESH;
  return lasting ? skipOf(check.code, check.why) : undefined;
}

export function rememberRefusal(
  memory: CandidateMemory,
  asked: Asked & { readonly check: LineCheck },
): void {
  const skip = lastingSkip(asked.check);
  const stamp = stampOf(asked);
  if (skip === undefined || stamp === undefined) return;
  memory.refusals.set(keyOf(asked), { stamp, skip, until: asked.now + REFUSAL_KEEP_MS });
}

export function knownRefusal(memory: CandidateMemory, asked: Asked): Skip | undefined {
  const key = keyOf(asked);
  const found = memory.refusals.get(key);
  if (found === undefined) return undefined;
  if (found.until > asked.now && found.stamp === stampOf(asked)) return found.skip;
  memory.refusals.delete(key);
  return undefined;
}

export function noteUnclear(
  ports: CandidatePorts,
  line: Pick,
  check: { readonly why: string; readonly scope?: 'worker' },
): void {
  if (check.scope !== 'worker') return;
  const { why } = check;
  noteOnce(ports, `unclear-${String(line.number)}-${line.state}-${why}`, () => {
    ports.log.warn(
      `contribute: #${String(line.number)} (${line.state}): the runner cannot tell who may work it: ${why}. A person must repair the marker or the label of the item.`,
    );
    ports.log.event({
      event: 'line-unclear',
      detail: { issue: line.number, state: line.state, why },
    });
  });
}
