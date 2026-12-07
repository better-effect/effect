import { renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { commitAll } from './support/isolated-git.ts';
import {
  ASSERTED,
  ASSERTION_RULE,
  ASSERTION_TEXT,
  AWAITED,
  BORROWED,
  CHECKED_NEIGHBOUR,
  CLEAN,
  DOUBLE_ASSERTED,
  FINDING,
  FLOATING,
  HINT,
  MEMO,
  PASS_LINE,
  PROCESS_TIMEOUT_MS,
  PROMISED,
  PROMISE_ASYNC,
  SYNC_CONTRACT,
  createFixtures,
  expectFindings,
  expectLine,
  expectPass,
  linesOf,
  pathsOf,
} from './support/changed-lint.ts';

const APP_SOURCE = 'apps/website/src/x.ts';
const COMMENTED = '// a note\nexport const answer = 42;\n';
const BRACKET_READ = [
  'export function read(record: { readonly known: number }, key: string): number {',
  "  return record['known'] + (Object.hasOwn(record, key) ? 1 : 0);",
  '}',
  '',
].join('\n');

const { changed, cleanup, repository, run } = createFixtures();

afterAll(cleanup);

describe('[changed-lint] the full rule set on the changed files', () => {
  it(
    '[CL-1] a finding in a changed source file fails the run with its place and rule, warnings too',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: `${FINDING}debugger;\n` })), 1);
      expectLine(findings, /^packages\/cache\/src\/memo\.ts:1:1 local\/no-export-all Use named/);
      expectLine(findings, /^packages\/cache\/src\/memo\.ts:2:1 no-debugger /);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-2] a clean change passes while unchanged files hold findings',
    () => {
      const fixture = repository({ 'packages/cache/src/old.ts': FINDING });
      commitAll(fixture.root, { [MEMO]: CLEAN }, fixture.environment);
      expectPass(run(fixture), 'changed-lint: 1 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-APP] a comment in a source file of an app is reported',
    () => {
      const findings = expectFindings(run(changed({ [APP_SOURCE]: COMMENTED })), 1);
      expectLine(findings, /^apps\/website\/src\/x\.ts:1:1 @better-effect\/no-comments /);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-4] a changed spec and a changed tool script are both reported',
    () => {
      const fixture = changed({
        'packages/cache/test/memo.spec.ts': FINDING.replace('./other.ts', '../src/other.ts'),
        'tools/scripts/report.ts': FINDING.replace(
          './other.ts',
          '../../packages/cache/src/other.ts',
        ),
      });
      expect(pathsOf(expectFindings(run(fixture), 2))).toEqual([
        'packages/cache/test/memo.spec.ts',
        'tools/scripts/report.ts',
      ]);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-5] a deleted file is not linted and a renamed file is linted at its new path',
    () => {
      const fixture = repository({
        'packages/cache/src/gone.ts': FINDING,
        'packages/cache/src/before.ts': `${FINDING}export const kept = 1;\n`,
      });
      const source = path.join(fixture.root, 'packages/cache/src');
      rmSync(path.join(source, 'gone.ts'));
      renameSync(path.join(source, 'before.ts'), path.join(source, 'after.ts'));
      commitAll(fixture.root, {}, fixture.environment);
      expect(pathsOf(expectFindings(run(fixture), 1))).toEqual(['packages/cache/src/after.ts']);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-7] a finding is reported in a spec although the base config switches the rule off',
    () => {
      const findings = expectFindings(
        run(changed({ 'packages/cache/test/load.spec.ts': FLOATING })),
        1,
      );
      expectLine(
        findings,
        /^packages\/cache\/test\/load\.spec\.ts:3:\d+ @better-effect\/no-floating-op /,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-8] a changed file that belongs to no TypeScript project fails the run and is named',
    () => {
      const findings = expectFindings(run(changed({ 'packages/outside/src/lost.ts': CLEAN })), 1);
      expectLine(findings, /^packages\/outside\/src\/lost\.ts:\S+ parse /);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-14] both borrowed rule lists run on a changed file with their options',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: BORROWED })), 1);
      expectLine(findings, /^packages\/cache\/src\/memo\.ts:2:\d+ no-empty /);
      expectLine(
        findings,
        /^packages\/cache\/src\/memo\.ts:3:\d+ @typescript-eslint\/no-floating-promises /,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-20] a type assertion in a changed file is reported with a hint, while as const and satisfies pass',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: ASSERTION_TEXT })), 1);
      const assertion = (line: number): RegExp =>
        new RegExp(
          `^packages/cache/src/memo\\.ts:${String(line)}:\\d+ @typescript-eslint/consistent-type-assertions Do not use any type assertions\\. .*${HINT.source}`,
        );
      expectLine(findings, assertion(1));
      expectLine(findings, assertion(4));
      expect(findings.filter((line) => line.includes(` ${ASSERTION_RULE} `))).toHaveLength(2);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-21] a double assertion gives two findings on its line',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: DOUBLE_ASSERTED })), 1);
      const onLine = findings.filter(
        (line) =>
          line.startsWith('packages/cache/src/memo.ts:1:') && line.includes(` ${ASSERTION_RULE} `),
      );
      expect(onLine, findings.join('\n')).toHaveLength(2);
      for (const line of onLine) expect(line).toMatch(HINT);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1786] a changed function that returns a promise without async is reported with its place',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: PROMISED })), 1);
      expectLine(
        findings,
        /^packages\/cache\/src\/memo\.ts:1:\d+ @typescript-eslint\/promise-function-async Functions that return promises must be async\./,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1800] a bracket read of a declared property in a changed file is reported with its place',
    () => {
      const findings = expectFindings(run(changed({ [MEMO]: BRACKET_READ })), 1);
      expectLine(
        findings,
        /^packages\/cache\/src\/memo\.ts:2:\d+ @typescript-eslint\/dot-notation /,
      );
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-22] [regression] an unchanged file with an assertion passes while a clean change is linted',
    () => {
      const fixture = repository({ 'packages/cache/src/old.ts': ASSERTED });
      commitAll(fixture.root, { [MEMO]: CLEAN }, fixture.environment);
      expectPass(run(fixture), 'changed-lint: 1 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1786-clean] [regression] an async function and a function without a promise pass this rule',
    () => {
      const result = run(changed({ [MEMO]: AWAITED }));
      expect(linesOf(result.stdout).filter((line) => line.includes(PROMISE_ASYNC))).toEqual([]);
      expect(result.stdout).toMatch(PASS_LINE);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1786-sync] the fake clock file keeps its synchronous contract while its neighbour is checked',
    () => {
      const result = run(changed({ [SYNC_CONTRACT]: PROMISED, [CHECKED_NEIGHBOUR]: PROMISED }));
      const reported = linesOf(result.stdout).filter((line) => line.includes(PROMISE_ASYNC));
      expect(pathsOf(reported)).toEqual([CHECKED_NEIGHBOUR]);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[CL-1786-unchanged] [regression] an unchanged file with a finding does not fail a clean change',
    () => {
      const fixture = repository({ 'packages/cache/src/old.ts': PROMISED });
      commitAll(fixture.root, { [MEMO]: CLEAN }, fixture.environment);
      expectPass(run(fixture), 'changed-lint: 1 files, 0 findings');
    },
    PROCESS_TIMEOUT_MS,
  );
});
