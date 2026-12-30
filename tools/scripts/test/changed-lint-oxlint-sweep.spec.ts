import { afterAll, describe, expect, it } from '@rstest/core';
import {
  OXLINT_SUFFIX,
  createOxlintReplay,
  isOxlintEntry,
  ruleOfEntry,
} from '../changed-lint-sweep.ts';
import { messageOf } from '@better-effect/tools-test-support/results';
import { assertOk } from '../../../packages/kernel/test/support/outcomes.ts';
import { CLEAN, MEMO, PROCESS_TIMEOUT_MS } from './support/changed-lint.ts';
import {
  DOT,
  OXLINTRC,
  REVERSE_ENTRY,
  SORT,
  SORT_ENTRY,
  SUFFIX,
  TRAILER,
  cleanFixtures,
  commitSweep,
  differsLine,
  linesOf,
  repository,
  revision,
  run,
  skipLine,
  textOf,
  writeFixtureFile,
} from './support/oxlint-sweep-fixture.ts';
import type { Fixture, Run } from './support/oxlint-sweep-fixture.ts';

const NO_COMMENTS = '@better-effect/no-comments';
const NO_REPLAY = 'changed-lint has no replay for this rule';
const NO_AUTOFIX = 'changed-lint has no autofix for this rule';
const SWEEP_FLAG = '--sweep-oxlint';
const OTHER = 'packages/other/src/other.ts';
const UNCONFIGURED = 'unicorn/no-array-for-each';
const SORT_BASE = "// keep\nconst names = ['b', 'a'];\nexport const sorted = names.sort();\n";
const SORT_SWEPT = "// keep\nconst names = ['b', 'a'];\nexport const sorted = names.toSorted();\n";
const SORT_EDITED = "// keep\nconst names = ['c', 'a'];\nexport const sorted = names.toSorted();\n";
const STATEMENT_BASE =
  "// keep\nconst names = ['b', 'a'];\nnames.sort();\nexport const first = names[0];\n";
const STATEMENT_SWEPT =
  "// keep\nconst names = ['b', 'a'];\nnames.toSorted();\nexport const first = names[0];\n";
const STATEMENT_FIXED =
  "// keep\nconst names = ['b', 'a'];\nexport const sorted = names.toSorted();\nexport const first = names[0];\n";
const TWO_BASE =
  "// keep\nconst words = ['b', 'a'];\nconst letters = ['c', 'd'];\nexport const sorted = words.sort();\nexport const reversed = letters.reverse();\n";
const TWO_SORTED =
  "// keep\nconst words = ['b', 'a'];\nconst letters = ['c', 'd'];\nexport const sorted = words.toSorted();\nexport const reversed = letters.reverse();\n";
const TWO_BOTH =
  "// keep\nconst words = ['b', 'a'];\nconst letters = ['c', 'd'];\nexport const sorted = words.toSorted();\nexport const reversed = letters.toReversed();\n";
const MIXED_BASE =
  "// keep\nconst record = { key: 1 };\nconst names = ['b', 'a'];\nexport const value = record['key'];\nexport const sorted = names.sort();\n";
const MIXED_DOT =
  "// keep\nconst record = { key: 1 };\nconst names = ['b', 'a'];\nexport const value = record.key;\nexport const sorted = names.sort();\n";
const MIXED_BOTH =
  "// keep\nconst record = { key: 1 };\nconst names = ['b', 'a'];\nexport const value = record.key;\nexport const sorted = names.toSorted();\n";
const DOT_BASE = "// keep\nconst record = { key: 1 };\nexport const value = record['key'];\n";
const DOT_SWEPT = '// keep\nconst record = { key: 1 };\nexport const value = record.key;\n';
const COMMENTED =
  '// explains the record\nconst record = { key: 1 };\nexport const value = record.key; // trailing\n';
const SWEPT = 'const record = { key: 1 };\nexport const value = record.key;\n';
const OVERRIDE_RC = JSON.stringify({
  plugins: ['unicorn'],
  categories: {},
  rules: {},
  overrides: [
    {
      files: ['packages/cache/src/**'],
      rules: { [SORT]: ['error', { allowExpressionStatement: false }] },
    },
  ],
});

function expectSkipped(result: Run, entries: readonly string[], file: string): void {
  expect(linesOf(result.stdout), result.stderr).toContain(skipLine(entries, file));
  expect(result.stdout).not.toContain(NO_COMMENTS);
  expect(result.status, result.stderr).toBe(0);
}

function expectLintedInFull(result: Run, entries: readonly string[], file: string): void {
  expect(linesOf(result.stdout), result.stderr).toContain(differsLine(file, entries));
  expect(result.stdout).toContain(`${file}:1:1 ${NO_COMMENTS} `);
  expect(result.stdout).not.toContain(': skipped ');
  expect(result.status, result.stderr).toBe(1);
}

function expectRefused(fixture: Fixture, args: readonly string[], message: string): void {
  const result = run(fixture, args);
  expect(result.stderr).toContain(message);
  expect(result.status).toBe(2);
  expect(textOf(fixture, MEMO)).toBe(SORT_BASE);
}

afterAll(cleanFixtures);

describe('[changed-lint] oxlint --fix-suggestions sweep commits', () => {
  it(
    '[OXS-01] a file changed only by the replay of the oxlint trailer rule is skipped and named',
    () => {
      const fixture = repository({ [MEMO]: SORT_BASE });
      commitSweep(fixture, { [MEMO]: SORT_SWEPT }, [SORT_ENTRY]);
      expectSkipped(run(fixture), [SORT_ENTRY], MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-02] one extra byte inside an oxlint trailer commit makes the file linted in full with a notice',
    () => {
      const fixture = repository({ [MEMO]: SORT_BASE });
      commitSweep(fixture, { [MEMO]: `${SORT_SWEPT}export const extra = 1;\n` }, [SORT_ENTRY]);
      expectLintedInFull(run(fixture), [SORT_ENTRY], MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-03] a later hand commit on the swept file makes it linted in full',
    () => {
      const fixture = repository({ [MEMO]: SORT_BASE });
      commitSweep(fixture, { [MEMO]: SORT_SWEPT }, [SORT_ENTRY]);
      writeFixtureFile(fixture, { [MEMO]: SORT_EDITED });
      expectLintedInFull(run(fixture), [SORT_ENTRY], MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-04] two oxlint trailer commits on one file replay in order and name both rules',
    () => {
      const fixture = repository({ [MEMO]: TWO_BASE });
      commitSweep(fixture, { [MEMO]: TWO_SORTED }, [SORT_ENTRY]);
      commitSweep(fixture, { [MEMO]: TWO_BOTH }, [REVERSE_ENTRY]);
      expectSkipped(run(fixture), [SORT_ENTRY, REVERSE_ENTRY], MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-05] an ESLint trailer commit and then an oxlint trailer commit both replay and are named in one line',
    () => {
      const fixture = repository({ [MEMO]: MIXED_BASE });
      commitSweep(fixture, { [MEMO]: MIXED_DOT }, [DOT]);
      commitSweep(fixture, { [MEMO]: MIXED_BOTH }, [SORT_ENTRY]);
      expectSkipped(run(fixture), [DOT, SORT_ENTRY], MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-05] [regression] a file with only an ESLint trailer is skipped as before',
    () => {
      const fixture = repository({ [MEMO]: DOT_BASE });
      commitSweep(fixture, { [MEMO]: DOT_SWEPT }, [DOT]);
      expectSkipped(run(fixture), [DOT], MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-06] a trailer for a rule that is not on in the oxlint config is refused and says what to do (invalid)',
    () => {
      const entry = `${UNCONFIGURED}${SUFFIX}`;
      const fixture = repository({ [MEMO]: SORT_BASE });
      commitSweep(fixture, { [MEMO]: SORT_SWEPT }, [entry]);
      const result = run(fixture);
      expect(`${result.stdout}${result.stderr}`).toContain(
        `changed-lint: ${TRAILER} ${entry} in ${revision(fixture, '--short=7', 'HEAD')}: ${NO_REPLAY}; change ${MEMO} in a hand-edit commit without the trailer`,
      );
      expect(result.status).toBe(1);
      const eslint = repository({ [MEMO]: DOT_BASE });
      commitSweep(eslint, { [MEMO]: DOT_SWEPT }, ['@better-effect/not-a-rule']);
      const second = run(eslint);
      expect(`${second.stdout}${second.stderr}`).toContain(
        `${TRAILER} @better-effect/not-a-rule in ${revision(eslint, '--short=7', 'HEAD')}: ${NO_AUTOFIX}; change ${MEMO}`,
      );
      expect(second.status).toBe(1);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-07] the sweep command writes the formatted oxlint result and names the trailer to commit',
    () => {
      const fixture = repository({ [MEMO]: SORT_BASE, [OTHER]: CLEAN });
      const result = run(fixture, [SWEEP_FLAG, SORT, MEMO, OTHER]);
      expect(result.stdout, result.stderr).toContain(
        `changed-lint: ${TRAILER} ${SORT_ENTRY}: rewrote 1 of 2 files; commit them with the trailer "${TRAILER}: ${SORT_ENTRY}"`,
      );
      expect(result.status).toBe(0);
      expect(textOf(fixture, MEMO)).toBe(SORT_SWEPT);
      expect(textOf(fixture, OTHER)).toBe(CLEAN);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-08] the sweep command refuses an unconfigured rule, a missing file, a path outside and no file, and writes nothing (invalid)',
    () => {
      const fixture = repository({ [MEMO]: SORT_BASE });
      const outside = `${fixture.folder}/x.ts`;
      expectRefused(fixture, [SWEEP_FLAG, UNCONFIGURED, MEMO], NO_REPLAY);
      expectRefused(
        fixture,
        [SWEEP_FLAG, SORT, MEMO, 'packages/cache/src/absent.ts'],
        'packages/cache/src/absent.ts does not exist',
      );
      expectRefused(
        fixture,
        [SWEEP_FLAG, SORT, MEMO, '../x.ts'],
        '../x.ts is outside the repository',
      );
      expectRefused(
        fixture,
        [SWEEP_FLAG, SORT, MEMO, outside],
        `${outside} is outside the repository`,
      );
      expectRefused(fixture, [SWEEP_FLAG, SORT], 'changed-lint: usage:');
      expectRefused(fixture, [SWEEP_FLAG], SWEEP_FLAG);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-09] a rule set only under an overrides entry is replayed with that option inside its glob and not outside it',
    () => {
      const inside = "// keep\nconst names = ['b', 'a'];\nnames.sort();\n";
      const fixture = repository({ [MEMO]: inside, [OTHER]: inside }, OVERRIDE_RC);
      const result = run(fixture, [SWEEP_FLAG, SORT, MEMO, OTHER]);
      expect(result.stdout, result.stderr).toContain('rewrote 1 of 2 files');
      expect(result.status).toBe(0);
      expect(textOf(fixture, MEMO)).toBe("// keep\nconst names = ['b', 'a'];\nnames.toSorted();\n");
      expect(textOf(fixture, OTHER)).toBe(inside);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-10] a statement-form site is accepted byte for byte, and a later hand fix makes the file linted in full',
    () => {
      const fixture = repository({ [MEMO]: STATEMENT_BASE });
      commitSweep(fixture, { [MEMO]: STATEMENT_SWEPT }, [SORT_ENTRY]);
      expectSkipped(run(fixture), [SORT_ENTRY], MEMO);
      writeFixtureFile(fixture, { [MEMO]: STATEMENT_FIXED });
      expectLintedInFull(run(fixture), [SORT_ENTRY], MEMO);
    },
    PROCESS_TIMEOUT_MS,
  );
});

describe('[changed-lint] the sweep of no-comments', () => {
  it(
    '[MS-26] --sweep deletes an own-line and a trailing comment, names the trailer, and the commit passes',
    () => {
      const fixture = repository({ [MEMO]: COMMENTED });
      const swept = run(fixture, ['--sweep', NO_COMMENTS, MEMO]);
      expect(linesOf(swept.stdout), swept.stderr).toContain(
        `changed-lint: ${TRAILER} ${NO_COMMENTS}: rewrote 1 of 1 files; commit them with the trailer "${TRAILER}: ${NO_COMMENTS}"`,
      );
      expect(swept.status, swept.stderr).toBe(0);
      expect(textOf(fixture, MEMO)).toBe(SWEPT);
      commitSweep(fixture, {}, [NO_COMMENTS]);
      const checked = run(fixture);
      expect(linesOf(checked.stdout), checked.stderr).toContain(skipLine([NO_COMMENTS], MEMO));
      expect(checked.status, checked.stderr).toBe(0);
    },
    PROCESS_TIMEOUT_MS,
  );
});

describe('[changed-lint] the oxlint replay airlock', () => {
  const identity = (_file: string, text: string): { kind: 'ok'; value: string } => ({
    kind: 'ok',
    value: text,
  });

  it('[OXS-11] an entry is an oxlint entry only with the suffix at its end, and the rule id is what comes before it', () => {
    expect(OXLINT_SUFFIX).toBe(SUFFIX);
    expect(isOxlintEntry(SORT_ENTRY)).toBe(true);
    expect(isOxlintEntry(DOT)).toBe(false);
    expect(isOxlintEntry(`${SORT}${SUFFIX} x`)).toBe(false);
    expect(ruleOfEntry(SORT_ENTRY)).toBe(SORT);
    expect(ruleOfEntry(DOT)).toBe(DOT);
    expect(ruleOfEntry(`${SORT}${SUFFIX} x`)).toBe(`${SORT}${SUFFIX} x`);
  });

  it(
    '[OXS-11] the replay knows a configured rule, not another, and returns the fixed text',
    async () => {
      const fixture = repository({ [MEMO]: SORT_BASE });
      const replay = createOxlintReplay(fixture.root, identity);
      expect(assertOk(await replay.hasReplay(SORT))).toBe(true);
      expect(assertOk(await replay.hasReplay(UNCONFIGURED))).toBe(false);
      expect(assertOk(await replay.replayedText(MEMO, SORT, SORT_BASE))).toBe(SORT_SWEPT);
      expect(assertOk(await replay.replayedText(MEMO, SORT, SORT_SWEPT))).toBe(SORT_SWEPT);
      expect(OXLINTRC.length).toBeGreaterThan(0);
    },
    PROCESS_TIMEOUT_MS,
  );

  it(
    '[OXS-11] a config that is not valid JSON gives a failure result (exceptional)',
    async () => {
      const fixture = repository({ [MEMO]: SORT_BASE }, '{ not json');
      const replay = createOxlintReplay(fixture.root, identity);
      const known = await replay.hasReplay(SORT);
      expect({ kind: known.kind, message: messageOf(known).length > 0 }).toStrictEqual({
        kind: 'failure',
        message: true,
      });
      expect((await replay.replayedText(MEMO, SORT, SORT_BASE)).kind).toBe('failure');
    },
    PROCESS_TIMEOUT_MS,
  );
});
