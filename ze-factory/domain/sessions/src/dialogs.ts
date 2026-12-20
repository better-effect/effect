import { freshOf } from '@better-effect/zf-harness-contract/internal/contract.ts';
import type { Dialog, DialogPhase } from '@better-effect/zf-harness-contract/internal/contract.ts';

export const BOTTOM_LINES = 15;
export const DIALOG_LINES = 5;
export const LAST_LINE_MAX = 200;

export const APPROVAL_SIGNS: readonly RegExp[] = Object.freeze([
  /\bAllow\b/u,
  /\bApprove\b/iu,
  /Do you want to (proceed|make this edit|run|create|delete)/iu,
  /\(y\/n\)/iu,
  /\[y\/n\]/iu,
  /don't ask again/iu,
  /Press enter to confirm/iu,
]);

const SELECTOR: Readonly<RegExp> = Object.freeze(/^\s*[❯›]\s*\d+\.\s/u);

function nonEmptyLines(screen: string): readonly string[] {
  return screen.split(/\r?\n/u).filter((line) => line.trim() !== '');
}

function holds(patterns: readonly RegExp[], text: string): boolean {
  return patterns.some((pattern) => freshOf(pattern).test(text));
}

export function bottomOf(screen: string, lines: number = BOTTOM_LINES): string {
  return nonEmptyLines(screen).slice(-lines).join('\n');
}

export function dialogsFor(list: readonly Dialog[], phase: DialogPhase): readonly Dialog[] {
  return list.filter((dialog) => dialog.when === phase || dialog.when === 'any');
}

export function matchDialog(
  screen: string,
  list: readonly Dialog[],
  phase: DialogPhase,
): Dialog | undefined {
  const bottom = bottomOf(screen);
  return dialogsFor(list, phase).find((dialog) =>
    dialog.patterns.every((pattern) => freshOf(pattern).test(bottom)),
  );
}

export function showsDialog(screen: string): boolean {
  const tail = nonEmptyLines(screen).slice(-DIALOG_LINES);
  return tail.some((line) => SELECTOR.test(line)) && holds(APPROVAL_SIGNS, tail.join('\n'));
}

export function lastLine(screen: string): string {
  return (nonEmptyLines(screen).at(-1) ?? '').trim().slice(0, LAST_LINE_MAX);
}
