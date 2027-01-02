import { createHash } from 'node:crypto';
import { readInputBox, squashed } from '@better-effect/zf-harness-contract';
import type { InputBoxShape } from '@better-effect/zf-harness-contract';
import { slotOf } from '@better-effect/zf-state';
import type { LaunchDeps, Target } from './launch-kit.ts';

export const SUBMIT_KEY = 'enter';
export const HASH_LENGTH = 12;

export type BoxVerdict = 'typed' | 'lost' | 'unknown';
export interface Sight {
  readonly verdict: BoxVerdict;
  readonly why: string;
}
export interface LineMark {
  readonly length: number;
  readonly hash: string;
}

export function lineMark(line: string): LineMark {
  return {
    length: line.length,
    hash: createHash('sha256').update(line).digest('hex').slice(0, HASH_LENGTH),
  };
}

export function shapeOf(deps: LaunchDeps, slot: string): InputBoxShape | undefined {
  const record = slotOf(deps.book.get(), slot);
  return record === undefined ? undefined : deps.harnessOf(record.harness)?.session.inputBox;
}

export function boxTextOf(deps: LaunchDeps, slot: string, screen: string): string | undefined {
  const shape = shapeOf(deps, slot);
  if (shape === undefined) return undefined;
  const read = readInputBox(screen, shape);
  return read.kind === 'box' ? read.text : undefined;
}

export function noteBoxBefore(deps: LaunchDeps, slot: string, key: string, screen: string): void {
  const text = boxTextOf(deps, slot, screen);
  if (text === undefined) deps.memory.boxBefore.delete(key);
  else deps.memory.boxBefore.set(key, text);
}

export function boxVerdict(deps: LaunchDeps, target: Target, screen: string, line: string): Sight {
  const shape = shapeOf(deps, target.slot);
  if (shape === undefined) return { verdict: 'unknown', why: 'no-input-shape' };
  const read = readInputBox(screen, shape);
  if (read.kind === 'other') return { verdict: 'unknown', why: read.why };
  if (squashed(read.text) === squashed(line)) return { verdict: 'typed', why: 'in-box' };
  if (read.text === '') return { verdict: 'lost', why: 'box-empty' };
  return read.text === deps.memory.boxBefore.get(target.key)
    ? { verdict: 'lost', why: 'box-unchanged' }
    : { verdict: 'unknown', why: 'box-other' };
}
