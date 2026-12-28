import type { AnswerLine } from '@better-effect/zf-model';

export interface OfferedModel {
  readonly model: string;
  readonly vendor: string;
}

const NUMBER_WORD: Readonly<RegExp> = Object.freeze(/^\d+$/u);

function wordsOf(model: string): readonly string[] {
  return model
    .toLowerCase()
    .split(/[-_.\s]+/u)
    .filter((word) => word !== '');
}

export function familyOf(model: string): string {
  return wordsOf(model)
    .filter((word) => !NUMBER_WORD.test(word))
    .join('-');
}

export function versionOf(model: string): readonly number[] {
  return wordsOf(model)
    .filter((word) => NUMBER_WORD.test(word))
    .map(Number);
}

function newer(left: readonly number[], right: readonly number[]): number {
  const length = Math.max(left.length, right.length);
  for (let at = 0; at < length; at += 1) {
    const difference = (right[at] ?? 0) - (left[at] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function replacementFor(
  line: AnswerLine,
  offered: readonly OfferedModel[],
  taken: readonly string[],
): OfferedModel | undefined {
  const family = familyOf(line.model);
  if (family === '') return undefined;
  return offered
    .filter((item) => familyOf(item.model) === family && !taken.includes(item.model))
    .toSorted((left, right) => newer(versionOf(left.model), versionOf(right.model)))[0];
}
