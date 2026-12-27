import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';
import { COMPILE_TIMEOUT_MS, compileFixture } from '../../kernel/test/support/scratch-compile.ts';
import type { ScratchProject } from '../../kernel/test/support/scratch-compile.ts';

const TEST_DIR = fileURLToPath(new URL('.', import.meta.url));
const REPOSITORY_DIR = join(TEST_DIR, '..', '..', '..');
const SCRATCH_PROJECT: ScratchProject = {
  scratchRoot: join(TEST_DIR, '..', 'node_modules'),
  typetestConfigPath: join(TEST_DIR, 'tsconfig.typetest.json'),
  baseConfigPath: join(REPOSITORY_DIR, 'tsconfig.base.json'),
  tscPath: join(REPOSITORY_DIR, 'node_modules', 'typescript', 'lib', 'tsc.js'),
};

const FILE_DIAGNOSTIC = /^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/u;
const PROJECT_DIAGNOSTIC = /^error (TS\d+): (.*)$/u;
const MISSING_MEMBER = /has no exported member(?: named)? '([^']+)'/u;

const VALID_SOURCE = `import type { Policy, PolicyInfo } from '../../src/index.ts';
import { expectEqual } from '../../test/support/expect-type.ts';

export const linear: Policy = (info) => info.attempt * 100;

export const typed: Policy<Error, string> = (info) => {
  expectEqual<typeof info.error, Error | undefined>();
  expectEqual<typeof info.value, string | undefined>();
  expectEqual<typeof info.startedAt, number>();
  expectEqual<ReturnType<typeof info.random>, number>();
  return info.attempt;
};

export const byHand: PolicyInfo<Error, string> = {
  attempt: 1,
  elapsed: 0,
  startedAt: 0,
  random: () => 0.5,
};

export interface Labelled extends PolicyInfo<Error> {
  readonly label: string;
}
`;

const RETIRED_SOURCE = `import type { RetryFailureInfo, RetryInfo, RetryValueInfo } from '../../src/index.ts';

export type Retired = [RetryFailureInfo<Error>, RetryInfo<string, Error>, RetryValueInfo<string>];
`;

const OPTIONAL_FIELDS_SOURCE = `import type { Op } from '@better-effect/core';
import { retry } from '../../src/index.ts';

export interface Fail {
  readonly name: 'Fail';
}

export const seen: unknown[] = [];

export function patient(target: Op<string, Fail>) {
  return retry(target, {
    times: 2,
    policy: (info) =>
      'value' in info && info.value !== undefined ? info.value.length : info.attempt * 100,
    onAttempt: (info) => {
      if ('error' in info) {
        seen.push(info.error);
      }
    },
  });
}
`;

const UNION_NARROWING_SOURCE = `import type { Op } from '@better-effect/core';
import { retry } from '../../src/index.ts';

export interface Fail {
  readonly name: 'Fail';
}

export function narrowed(target: Op<string, Fail>) {
  return retry(target, {
    times: 2,
    policy: (info) => ('error' in info ? 100 : info.value.length),
  });
}
`;

interface Diagnostic {
  readonly file: string | undefined;
  readonly code: string;
  readonly message: string;
}

interface CompileResult {
  readonly spawnError: Error | undefined;
  readonly timedOut: boolean;
  readonly status: number | null;
  readonly diagnostics: readonly Diagnostic[];
  readonly unparsed: readonly string[];
}

function diagnosticOf(line: string): Diagnostic | undefined {
  const inFile = FILE_DIAGNOSTIC.exec(line);
  if (inFile !== null) {
    const [, file, code = '', message = ''] = inFile;
    return { file, code, message };
  }
  const inProject = PROJECT_DIAGNOSTIC.exec(line);
  if (inProject !== null) {
    const [, code = '', message = ''] = inProject;
    return { file: undefined, code, message };
  }
  return undefined;
}

function parseOutput(output: string): Pick<CompileResult, 'diagnostics' | 'unparsed'> {
  const diagnostics: Diagnostic[] = [];
  const unparsed: string[] = [];
  for (const line of output.split('\n').filter((text) => text.trim() !== '')) {
    const diagnostic = diagnosticOf(line);
    if (diagnostic === undefined) {
      unparsed.push(line);
    } else {
      diagnostics.push(diagnostic);
    }
  }
  return { diagnostics, unparsed };
}

function compileNamed(fileName: string, source: string): CompileResult {
  const compiled = compileFixture(SCRATCH_PROJECT, { fileName, source });
  return {
    spawnError: compiled.spawnError,
    timedOut: compiled.signal === 'SIGTERM',
    status: compiled.status,
    ...parseOutput(`${compiled.stdout}\n${compiled.stderr}`),
  };
}

function expectClean(result: CompileResult): void {
  expect(result).toEqual({
    spawnError: undefined,
    timedOut: false,
    status: 0,
    diagnostics: [],
    unparsed: [],
  });
}

function expectOnly(result: CompileResult, fileName: string, codes: readonly string[]): void {
  expect(result.spawnError).toBeUndefined();
  expect(result.timedOut).toBe(false);
  expect(result.status).toBeGreaterThan(0);
  expect(result.diagnostics).not.toEqual([]);
  expect(result.unparsed).toEqual([]);
  const strays = result.diagnostics.filter(
    ({ file, code }) => file?.endsWith(fileName) !== true || !codes.includes(code),
  );
  expect(strays).toEqual([]);
}

function missingMembers(result: CompileResult): readonly string[] {
  return result.diagnostics
    .map(({ message }) => MISSING_MEMBER.exec(message)?.[1] ?? message)
    .toSorted((left, right) => left.localeCompare(right));
}

describe('schedule/policy-info-types', () => {
  it(
    '[policy-info-types:1] a consumer written against PolicyInfo compiles clean',
    () => {
      expectClean(compileNamed('valid.ts', VALID_SOURCE));
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[policy-info-types:2] the retired record names are not exported',
    () => {
      const result = compileNamed('retired.ts', RETIRED_SOURCE);
      expectOnly(result, 'retired.ts', ['TS2305', 'TS2724']);
      expect(missingMembers(result)).toEqual(['RetryFailureInfo', 'RetryInfo', 'RetryValueInfo']);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[policy-info-types:3] [regression] a callback that checks for the optional fields compiles before and after',
    () => {
      expectClean(compileNamed('optional-fields.ts', OPTIONAL_FIELDS_SOURCE));
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[policy-info-types:4] a callback that relied on union narrowing no longer compiles (the documented break)',
    () => {
      const result = compileNamed('union-narrowing.ts', UNION_NARROWING_SOURCE);
      expectOnly(result, 'union-narrowing.ts', ['TS18048']);
      expect(result.diagnostics).toHaveLength(1);
    },
    COMPILE_TIMEOUT_MS,
  );
});
