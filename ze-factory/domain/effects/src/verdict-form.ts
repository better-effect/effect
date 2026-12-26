import type { ResultEffect } from '@better-effect/zf-model';

export const CLASS_ROUND = 3;
export const PLAIN_FIX_WHY =
  'From round 3 each [fix] names its class: [fix:unfixed], [fix:latest-change], [fix:bug], [fix:security] or [fix:owner-decision]. A finding that fits none is a [note].';
export const FOLLOW_UP_WHY =
  'A change request files no follow-up issue. Write the finding as a [note] line of the verdict.';

const DECISION = 'kind:decision';
const ROUND_LINE: Readonly<RegExp> = Object.freeze(/^ROUND:\s*(\d+)\s*$/u);
const FENCE: Readonly<RegExp> = Object.freeze(/^\s*(?:`{3}|~{3})/u);
const PLAIN_FIX: Readonly<RegExp> = Object.freeze(
  /^\s{0,3}(?:#{1,6}\s+)?(?:(?:[-*+]|\d{1,3}[.)])\s+)?(?:\*\*|__)?`?\[fix\]/iu,
);

function requestsChanges(effect: ResultEffect): boolean {
  return effect.kind === 'comment' && effect.marker === 'verdict-changes-requested';
}

function hasPlainFix(lines: readonly string[]): boolean {
  let fenced = false;
  for (const line of lines) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced && PLAIN_FIX.test(line)) return true;
  }
  return false;
}

function plainFixProblem(body: string): string | undefined {
  const lines = body.split(/\r?\n/u);
  const round = Number(ROUND_LINE.exec(lines[1] ?? '')?.[1] ?? 0);
  return round >= CLASS_ROUND && hasPlainFix(lines) ? PLAIN_FIX_WHY : undefined;
}

export function verdictFormProblem(
  effect: ResultEffect,
  body: string,
  all: readonly ResultEffect[],
): string | undefined {
  if (requestsChanges(effect)) return plainFixProblem(body);
  return effect.kind === 'file-issue' &&
    !effect.labels.includes(DECISION) &&
    all.some(requestsChanges)
    ? FOLLOW_UP_WHY
    : undefined;
}
