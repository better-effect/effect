import type { InvalidCase } from '../harness.ts';
import { report } from './cases.ts';

export type Declaration = readonly [before: string, after: string];

export interface Sample {
  readonly name: string;
  readonly given?: readonly Declaration[];
  readonly header?: string;
  readonly body: string;
  readonly result?: string;
  readonly reports?: readonly string[];
  readonly isWhole?: boolean;
}

export const lines = (...rows: readonly string[]): string => rows.join('\n');
export const tagged = (value: string): string =>
  `{ kind: 'some'; value: ${value} } | { kind: 'none' }`;
export const some = (value: string): string => `{ kind: 'some' as const, value: ${value} }`;
export const NONE = "{ kind: 'none' as const }";
export const same = (text: string): Declaration => [text, text];

export const A: Declaration = [
  'declare const a: Option.Option<string>;',
  'declare const a: string | undefined;',
];
export const B: Declaration = [
  'declare const b: Option.Option<number>;',
  'declare const b: number | undefined;',
];
export const C: Declaration = [
  'declare const c: Option.Option<string>;',
  'declare const c: string | undefined;',
];
export const N: Declaration = [
  'declare const n: Option.Option<string | null>;',
  'declare const n: string | null | undefined;',
];
export const U: Declaration = [
  'declare const u: Option.Option<string | undefined>;',
  `declare const u: ${tagged('string | undefined')};`,
];
export const P: Declaration = same('declare const p: string | undefined;');
export const Q: Declaration = same('declare const q: number | undefined;');
export const S: Declaration = same('declare const s: string | undefined;');

const HEADER = "import { Option } from 'effect';";

export function sampleCase(sample: Sample): InvalidCase {
  const { name, given = [], header = HEADER, body, result = body } = sample;
  const { reports = ['autoCombine'], isWhole = false } = sample;
  const declared = given.filter(([before, after]) => before !== after);
  const code = lines(header, ...given.map(([before]) => before), body);
  const output = lines(header, ...given.map(([, after]) => after), result);
  return {
    name,
    code,
    errors: [...declared.map(() => 'autoType'), ...reports].map((id) => report(id)),
    output: isWhole || output === code ? null : output,
    followUp: reports.some((id) => id.startsWith('fallback')),
  };
}
