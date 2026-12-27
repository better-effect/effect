import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { baseCompilerOptions, programOf } from '@better-effect/tools-io/typescript-source';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const PROBE = path.join(ROOT, 'ze-factory/apps/cli/test/event-name-probe.ts');
const NOT_ASSIGNABLE = 2322;
const NOT_ASSIGNABLE_HINTED = 2820;
const NO_OVERLAP = 2367;

const IMPORTS = [
  "import type { eventDetails } from '@better-effect/zf-model';",
  "import type { Log, LogEvent } from '@better-effect/zf-ports';",
  "import type { ReportEvent } from '@better-effect/zf-run-report';",
  'export type Imported = [typeof eventDetails, Log, LogEvent, ReportEvent];',
];

function hostWith(text: string, options: ts.CompilerOptions): ts.CompilerHost {
  const host = ts.createCompilerHost(options, true);
  const fileExists = host.fileExists.bind(host);
  const readFile = host.readFile.bind(host);
  host.fileExists = (file) => file === PROBE || fileExists(file);
  host.readFile = (file) => (file === PROBE ? text : readFile(file));
  return host;
}

function codesOf(...lines: readonly string[]): readonly number[] {
  const base = baseCompilerOptions(ROOT);
  assert(base !== undefined, 'the base compiler options are not readable');
  const options = { ...base, composite: false, noEmit: true };
  const text = [...IMPORTS, ...lines, ''].join('\n');
  const program = programOf([PROBE], options, hostWith(text, options));
  const probe = program.getSourceFile(PROBE);
  assert(probe !== undefined, 'the program does not hold the probe');
  return program
    .getSemanticDiagnostics(probe)
    .map(({ code }) => (code === NOT_ASSIGNABLE_HINTED ? NOT_ASSIGNABLE : code));
}

const written = (name: string, index: number): string =>
  `export const written${String(index)}: LogEvent = { event: '${name}' };`;

const logged = (name: string, index: number): string =>
  `export const logged${String(index)} = (log: Log): void => log.event({ event: '${name}' });`;

const compared = (name: string, index: number): string =>
  `export const compared${String(index)} = (e: ReportEvent): boolean => e.event === '${name}';`;

const keyed = (name: string, index: number): string =>
  `export const keyed${String(index)}: keyof ReturnType<typeof eventDetails> = '${name}';`;

describe('the names of the log events in the type check', () => {
  it('[ENM-01] [regression] listed names, composed names and a listed detail key compile', () => {
    const names = [
      'run-ended',
      'gate-ran',
      'early-gate-ran',
      'recover-clear',
      'recover-continue',
      'recover-drop',
      'recover-finish',
      'recover-wait',
    ];
    expect(
      codesOf(
        ...names.map(written),
        ...names.map(logged),
        ...[...names, 'unlisted'].map(compared),
        ...['run-ended', 'gate-ran'].map(keyed),
      ),
    ).toStrictEqual([]);
  });

  it('[ENM-02] an unlisted name to write does not compile, also behind a prefix, and unlisted is no name to write', () => {
    const names = [
      'retired-name',
      'early-retired-name',
      'early-early-gate-ran',
      'recover-retired',
      'unlisted',
    ];
    expect(codesOf(...names.map(written))).toStrictEqual(names.map(() => NOT_ASSIGNABLE));
    expect(codesOf(...names.map(logged))).toStrictEqual(names.map(() => NOT_ASSIGNABLE));
  });

  it('[ENM-03] a comparison of a report event with an unlisted name does not compile, also behind a prefix', () => {
    const names = ['retired-name', 'early-retired-name', 'early-early-gate-ran', 'recover-retired'];
    expect(codesOf(...names.map(compared))).toStrictEqual(names.map(() => NO_OVERLAP));
  });

  it('[ENM-04] an unlisted key of the event details does not compile, also behind a prefix', () => {
    const names = ['retired-name', 'early-retired-name', 'recover-retired', 'unlisted'];
    expect(codesOf(...names.map(keyed))).toStrictEqual(names.map(() => NOT_ASSIGNABLE));
  });
});
