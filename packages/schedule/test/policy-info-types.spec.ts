/*
@schedule @S-schedule-03 @D-52
Feature: schedule/policy-info-types
  As an author of retry policies
  I want the policy record typed as the API source declares it
  So that a policy written or driven by hand against the spec compiles, and the retired names fail

  Each scenario writes one consumer file into a scratch folder of the package, under its node_modules (which scans of
  the repository skip), and compiles it with the repository's strict flags, in a project of that one file that emits
  nothing. A compile counts only when the compiler ran: it started and did not
  time out.

  Scenario: a consumer written against PolicyInfo compiles clean
    Given a consumer with a Policy that has default type arguments, a Policy<Error, string> that checks the types of
    error, value, startedAt and random(), a PolicyInfo<Error, string> built by hand with neither error nor value,
    and an interface that extends PolicyInfo<Error>
    When it is compiled
    Then the compiler ran, exited with status 0 and printed no line

  Scenario: the retired record names are not exported
    Given a consumer that imports RetryFailureInfo, RetryInfo and RetryValueInfo and uses all three
    When it is compiled
    Then the compiler ran and exited with a non-zero status
    And every printed line is a diagnostic in that consumer with code TS2305 or TS2724
    And the members the diagnostics call missing ("has no exported member") are the three names, one each;
    a name that the compiler only suggests does not count

  Scenario: [regression] a callback that checks for the optional fields compiles before and after
    Given a consumer that retries an Op<string, Fail> with a policy that reads info.value only after checking that
    it is there, and an onAttempt that reads info.error only after 'error' in info
    When it is compiled
    Then the compiler ran, exited with status 0 and printed no line

  Scenario: a callback that relied on union narrowing no longer compiles (the documented break)
    Given a consumer whose policy reads info.value.length where 'error' in info is false
    When it is compiled
    Then the compiler ran and exited with a non-zero status
    And it printed exactly one line, a TS18048 diagnostic in that consumer

Unit tests are generated from this BDD description.
*/
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from '@rstest/core';

const TEST_DIR = fileURLToPath(new URL('.', import.meta.url));
const TSC_PATH = join(TEST_DIR, '..', '..', '..', 'node_modules', 'typescript', 'lib', 'tsc.js');
// Outside the folders that repository-wide scans walk, so a scan running beside the tests never sees a vanishing file.
const SCRATCH_ROOT = join(TEST_DIR, '..', 'node_modules');
const COMPILE_TIMEOUT_MS = 120_000;

const FILE_DIAGNOSTIC = /^(.+?)\(\d+,\d+\): error (TS\d+): (.*)$/u;
const PROJECT_DIAGNOSTIC = /^error (TS\d+): (.*)$/u;
/** The member a TS2305 or TS2724 message calls missing, not the one it may suggest instead. */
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

/** A project of one file that emits nothing, with the repository's strict flags. */
function scratchConfig(fileName: string): string {
  return JSON.stringify({
    extends: '../../../../tsconfig.base.json',
    compilerOptions: {
      noEmit: true,
      composite: false,
      incremental: false,
      declaration: false,
      emitDeclarationOnly: false,
      isolatedDeclarations: false,
      rewriteRelativeImportExtensions: false,
      types: ['node'],
    },
    include: [fileName],
  });
}

/** Compiles one consumer in a scratch folder under `SCRATCH_ROOT`, and removes the folder. */
function compileScratch(
  fileName: string,
  source: string,
  extraFiles: Readonly<Record<string, string>> = {},
): CompileResult {
  const dir = mkdtempSync(join(SCRATCH_ROOT, '.work-'));
  try {
    for (const [file, text] of Object.entries({ ...extraFiles, [fileName]: source })) {
      writeFileSync(join(dir, file), text);
    }
    const config = join(dir, 'tsconfig.json');
    writeFileSync(config, scratchConfig(fileName));
    const child = spawnSync(process.execPath, [TSC_PATH, '-p', config, '--pretty', 'false'], {
      encoding: 'utf8',
      timeout: COMPILE_TIMEOUT_MS,
    });
    return {
      spawnError: child.error,
      timedOut: child.signal === 'SIGTERM',
      status: child.status,
      ...parseOutput(`${child.stdout}\n${child.stderr}`),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The compiler ran, exited 0 and printed nothing. */
function expectClean(result: CompileResult): void {
  expect(result).toEqual({
    spawnError: undefined,
    timedOut: false,
    status: 0,
    diagnostics: [],
    unparsed: [],
  });
}

/** The compiler ran and failed with diagnostics of these codes in this file, and printed nothing else. */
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

/** What each diagnostic calls missing, sorted; a message without that clause stays whole. */
function missingMembers(result: CompileResult): readonly string[] {
  return result.diagnostics
    .map(({ message }) => MISSING_MEMBER.exec(message)?.[1] ?? message)
    .toSorted((left, right) => left.localeCompare(right));
}

describe('schedule/policy-info-types', () => {
  it(
    '[policy-info-types:1] a consumer written against PolicyInfo compiles clean',
    () => {
      expectClean(compileScratch('valid.ts', VALID_SOURCE));
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[policy-info-types:2] the retired record names are not exported',
    () => {
      const result = compileScratch('retired.ts', RETIRED_SOURCE);
      expectOnly(result, 'retired.ts', ['TS2305', 'TS2724']);
      expect(missingMembers(result)).toEqual(['RetryFailureInfo', 'RetryInfo', 'RetryValueInfo']);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[policy-info-types:3] [regression] a callback that checks for the optional fields compiles before and after',
    () => {
      expectClean(compileScratch('optional-fields.ts', OPTIONAL_FIELDS_SOURCE));
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[policy-info-types:4] a callback that relied on union narrowing no longer compiles (the documented break)',
    () => {
      const result = compileScratch('union-narrowing.ts', UNION_NARROWING_SOURCE);
      expectOnly(result, 'union-narrowing.ts', ['TS18048']);
      expect(result.diagnostics).toHaveLength(1);
    },
    COMPILE_TIMEOUT_MS,
  );

  it(
    '[policy-info-types:5] a scratch consumer that imports a notImplemented() stub compiles clean',
    () => {
      expectClean(
        compileScratch(
          'probe.ts',
          "import { greet } from './stubbed.ts'; export const greeting: string = greet('x');\n",
          {
            'stubbed.ts':
              'export function greet(name: string): string { throw notImplemented(name); }\n',
          },
        ),
      );
    },
    COMPILE_TIMEOUT_MS,
  );
});
