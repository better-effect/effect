import type { HarnessKind } from './model.ts';

export type DialogWhen = 'start' | 'run' | 'any';
export type DialogPhase = 'start' | 'run';
export interface Dialog {
  readonly harness: HarnessKind;
  readonly name: string;
  readonly patterns: readonly RegExp[];
  readonly keys: readonly string[];
  readonly when: DialogWhen;
}

export const BOTTOM_LINES = 15;
export const DIALOG_LINES = 5;
export const LAST_LINE_MAX = 200;

export const DIALOGS: readonly Dialog[] = Object.freeze([
  Object.freeze({
    harness: 'claude',
    name: 'trust-folder',
    patterns: Object.freeze([/Do you trust the files in this folder/u]),
    keys: Object.freeze(['enter']),
    when: 'start',
  } satisfies Dialog),
  Object.freeze({
    harness: 'claude',
    name: 'bypass-warning',
    patterns: Object.freeze([/Bypass Permissions mode/u, /Yes, I accept/u]),
    keys: Object.freeze(['down', 'enter']),
    when: 'start',
  } satisfies Dialog),
]);

export const FORBIDDEN_WORDS: readonly RegExp[] = Object.freeze([
  /\ballow\b/iu,
  /\bapprove\b/iu,
  /run this command/iu,
]);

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

function freshOf(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, pattern.flags.replaceAll(/[gy]/gu, ''));
}

function holds(patterns: readonly RegExp[], text: string): boolean {
  return patterns.some((pattern) => freshOf(pattern).test(text));
}

export function bottomOf(screen: string, lines: number = BOTTOM_LINES): string {
  return nonEmptyLines(screen).slice(-lines).join('\n');
}

export function dialogsFor(
  harness: HarnessKind,
  phase: DialogPhase,
  list: readonly Dialog[] = DIALOGS,
): readonly Dialog[] {
  return list.filter(
    (dialog) => dialog.harness === harness && (dialog.when === phase || dialog.when === 'any'),
  );
}

export function matchDialog(
  screen: string,
  harness: HarnessKind,
  phase: DialogPhase,
  list: readonly Dialog[] = DIALOGS,
): Dialog | undefined {
  const bottom = bottomOf(screen);
  return dialogsFor(harness, phase, list).find((dialog) =>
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

export function isSafeDialog(dialog: Dialog): boolean {
  const sources = [dialog.name, ...dialog.patterns.map((pattern) => pattern.source)];
  return !sources.some((text) => holds(FORBIDDEN_WORDS, text));
}
