import type { ApiFinding } from './lint-api-model.ts';

export function compareText(left: string, right: string): number {
  return left.localeCompare(right, 'en');
}

export function thenBy(first: number, next: () => number): number {
  return first === 0 ? next() : first;
}

export function byPosition(left: Pick<ApiFinding, 'file' | 'line'>, right: typeof left): number {
  return thenBy(compareText(left.file, right.file), () => left.line - right.line);
}
