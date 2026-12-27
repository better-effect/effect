import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { attempt } from '@better-effect/zf-model';
import type { StateError, WorkOrder } from '@better-effect/zf-model';
import { ATTRIBUTES_FILE } from '@better-effect/zf-work-order';
import type { ActInput } from './finish-stage.ts';
import type { Held, Step } from './finish-common.ts';
import { retry, stop } from './proposal-common.ts';

const PLAIN_LINE: Readonly<RegExp> = Object.freeze(
  /^(?!["#]|\[attr\])[\x21-\x7e]+(?:[\t ]+(?:linguist-generated|generator|gate)=[\w.:/@*-]+)+$/u,
);
const IDLE_LINE: Readonly<RegExp> = Object.freeze(/^(?:[\t ]*|#.*)$/u);
const HUNK = '@@ ';
const HUNK_START: Readonly<RegExp> = Object.freeze(/^@@ -(\d+)(?:,(\d+))? \+/u);
const SHOWN_LINES = 10;
const SHOWN_LENGTH = 200;
const NAME = `"${ATTRIBUTES_FILE}"`;
const REMOVED_TEXT = `The director does not remove ${NAME}. Restore the file.`;
const UNREAD_TEXT = `The director cannot read the staged change of ${NAME} as text lines, so it does not commit it. Correct the file or restore it.`;
const AGAIN_TEXT = `The director read the staged ${NAME} again after the upkeep and the generators.`;

export function attributesPathsOf(order: Pick<WorkOrder, 'attributesPlanned'>): readonly string[] {
  return order.attributesPlanned === true ? [ATTRIBUTES_FILE] : [];
}

export function unplannedText(refused: readonly string[]): string {
  return refused.includes(ATTRIBUTES_FILE)
    ? ` The plan of this issue does not list ${NAME} in a file heading of its How section.`
    : '';
}

function otherLinesOf(text: string): readonly string[] {
  return text.split('\n').filter((line) => !PLAIN_LINE.test(line) && !IDLE_LINE.test(line));
}

export function attributesProblem(before: string, after: string): string | undefined {
  const old = otherLinesOf(before);
  const left = otherLinesOf(after);
  if (old.length === left.length && old.every((line, at) => line === left[at])) return undefined;
  const changed = [
    ...left.filter((line) => !old.includes(line)),
    ...old.filter((line) => !left.includes(line)),
  ];
  const shown = changed
    .slice(0, SHOWN_LINES)
    .map((line) => JSON.stringify(line.slice(0, SHOWN_LENGTH)))
    .join(', ');
  const why =
    shown === ''
      ? 'Lines with other attributes changed their order or their count.'
      : `These lines do not fit: ${shown}.`;
  return `The director commits ${NAME} only when each line that the change adds or removes is blank, a comment, or one pattern with only the attributes linguist-generated, generator and gate, each with a value. Git can run a command for another attribute, such as filter, diff or merge. ${why} Correct the file or restore it.`;
}

function stagedTextOf(before: string, hunks: readonly string[]): string | undefined {
  const old = before.split('\n');
  const staged: string[] = [];
  let at = 0;
  for (const line of hunks) {
    const start = HUNK_START.exec(line);
    if (start !== null) {
      const next = Number(start[1]) - (start[2] === '0' ? 0 : 1);
      if (next < at || next > old.length) return undefined;
      staged.push(...old.slice(at, next));
      at = next;
    } else if (line.startsWith('+')) {
      staged.push(line.slice(1));
    } else if (!line.startsWith('\\')) {
      if (line.slice(1) !== old[at]) return undefined;
      if (!line.startsWith('-')) staged.push(line.slice(1));
      at += 1;
    }
  }
  return [...staged, ...old.slice(at)].join('\n');
}

export function stagedAttributesProblem(before: string, diff: string): string | undefined {
  if (diff === '') return undefined;
  const lines = diff.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const first = lines.findIndex((line) => line.startsWith(HUNK));
  if (first === -1) return UNREAD_TEXT;
  if (lines.slice(0, first).some((line) => line.startsWith('deleted file mode '))) {
    return REMOVED_TEXT;
  }
  const staged = stagedTextOf(before, lines.slice(first));
  return staged === undefined ? UNREAD_TEXT : attributesProblem(before, staged);
}

interface AttributesInput {
  readonly path: string;
  readonly head: string;
  readonly files: readonly string[];
}

export function attributesStep(
  a: ActInput,
  held: Held,
  input: AttributesInput,
): Op<Step | undefined, StateError> {
  return op<{ errors: StateError }>('attributes-step')(async (inner) => {
    const { path, head, files } = input;
    if (!files.includes(ATTRIBUTES_FILE)) return undefined;
    const before = await inner.use(attempt(a.d.git.showFile(head, ATTRIBUTES_FILE)));
    const after = await inner.use(attempt(a.d.readText(`${path}/${ATTRIBUTES_FILE}`)));
    if (before.kind !== 'ok' || after.kind !== 'ok') {
      return stop('director-commit-failed');
    }
    if (after.value === undefined) return inner.use(retry(a, held, REMOVED_TEXT));
    const problem = attributesProblem(before.value ?? '', after.value);
    return problem === undefined ? undefined : inner.use(retry(a, held, problem));
  });
}

interface StagedInput {
  readonly path: string;
  readonly head: string;
  readonly allowed: readonly string[];
}

export function stagedAttributesStep(
  a: ActInput,
  held: Held,
  input: StagedInput,
): Op<Step | undefined, StateError> {
  return op<{ errors: StateError }>('staged-attributes')(async (inner) => {
    const { path, head, allowed } = input;
    if (!allowed.includes(ATTRIBUTES_FILE)) return undefined;
    const diff = await inner.use(attempt(a.d.git.diffCached(path, [ATTRIBUTES_FILE])));
    const before = await inner.use(attempt(a.d.git.showFile(head, ATTRIBUTES_FILE)));
    if (diff.kind !== 'ok' || before.kind !== 'ok') return stop('director-commit-failed');
    const problem = stagedAttributesProblem(before.value ?? '', diff.value);
    if (problem === undefined) return undefined;
    return inner.use(retry(a, held, `${AGAIN_TEXT} ${problem}`));
  });
}
