import { notImplemented } from '@better-effect/kernel';

export const UNDOCUMENTED_MESSAGE_ID = 'ae-undocumented';

export const DOC_HINT =
  'Add a doc block above it: one summary sentence and one @see link (DL-217).';

export const DOC_GATE_PENDING: readonly string[] = Object.freeze([
  'cache',
  'cli',
  'core',
  'kernel',
  'lint',
  'schedule',
  'schema',
  'test',
  'wire',
]);

export type DeclarationKind = 'export' | 'member' | 'unknown';

export interface UndocumentedMessage {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly text: string;
}

export const declarationKindAt: (text: string, line: number, column: number) => DeclarationKind =
  notImplemented;

export const undocumentedExports: (
  messages: readonly UndocumentedMessage[],
  texts: ReadonlyMap<string, string>,
  root: string,
) => readonly string[] = notImplemented;

export const docOutcome: (
  project: string,
  findings: readonly string[],
  pending?: readonly string[],
) => readonly string[] = notImplemented;
