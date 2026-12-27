import { afterAll, describe, expect, it } from '@rstest/core';
import { useConsoleCapture } from '@better-effect/tools-test-support/console';
import { useIsolatedGit } from '@better-effect/tools-test-support/git-environment';
import { main } from '../check-red-scope.ts';
import {
  RED_SPEC,
  commit,
  expectEnding,
  linesOf,
  makeRepo,
  remove,
  removeTempDirs,
} from '@better-effect/tools-test-support/pr-frozen';
import type {
  Files,
  ProcessResult,
  Repo,
  Variables,
} from '@better-effect/tools-test-support/pr-frozen';
import {
  HINT_LINE,
  headerLine,
  listedFiles,
  passedLine,
  skippedLine,
} from './support/red-scope.ts';
import {
  EDITED_AT,
  ISSUE,
  LISTED_JSON,
  NOTE_PREFIX,
  REPOSITORY,
  TOKEN,
  UNLISTED_JSON,
  VERDICT_AT,
  allowedHeading,
  bodyWithIssue,
  editedReason,
  gateVariables,
  listText,
  planReadyComment,
  planTextComment,
  startGithubFake,
  unlistedLine,
  verdictComment,
} from './support/red-scope-plan.ts';
import type { FakeComment, FakeOptions } from './support/red-scope-plan.ts';

const ONE_ENTRY = listText(['a']);

const THREE_ENTRIES = listText(['a', 'b', 'c']);

const TWO_ENTRIES = listText(['a', 'b']);

const APPROVED_PLAN: readonly FakeComment[] = [planReadyComment([LISTED_JSON]), verdictComment()];

const EMPTY_PLAN: readonly FakeComment[] = [planReadyComment(undefined), verdictComment()];

const capture = useConsoleCapture();

useIsolatedGit();

afterAll(removeTempDirs);

interface Outcome extends ProcessResult {
  readonly lines: readonly string[];
  readonly requests: readonly string[];
}

function noteOf(outcome: Outcome): string {
  return outcome.lines.filter((line) => line.startsWith(NOTE_PREFIX)).join('\n');
}

const EDITED_FILE = 'docs/notes.md';

const DELETED_FILE = 'docs/old.md';

const listedAppendsRepo = makeRepo({
  base: { [LISTED_JSON]: ONE_ENTRY },
  red: { [LISTED_JSON]: THREE_ENTRIES },
});

const twoAppendsRepo = makeRepo({
  base: { [LISTED_JSON]: ONE_ENTRY, [UNLISTED_JSON]: ONE_ENTRY },
  red: { [LISTED_JSON]: THREE_ENTRIES, [UNLISTED_JSON]: THREE_ENTRIES },
});

const oneAppendRepo = makeRepo({
  base: { [LISTED_JSON]: ONE_ENTRY },
  red: { [LISTED_JSON]: TWO_ENTRIES },
});

const handEditRepo = makeRepo({
  base: { [EDITED_FILE]: 'one\ntwo\n', [DELETED_FILE]: 'gone\n' },
  red: { [EDITED_FILE]: 'one\nchanged\nmore\n' },
});

const DELETE_SHA = remove(handEditRepo.cwd, 'delete', [DELETED_FILE]);

const STATEMENT = 'RED files: none';

const NO_RED_PLAN: readonly FakeComment[] = [planTextComment(STATEMENT), verdictComment()];

const COMMENTS_PATH = `/repos/${REPOSITORY}/issues/${String(ISSUE)}/comments?per_page=100&page=1`;

const CORE_OP = 'packages/core/src/op.ts';

const OP_BEFORE = 'export function op(a: number): number {\n  return a + 1;\n}\n';

const OP_AFTER = 'export function op(a: number): number {\n  return a + 2;\n}\n';

const STUB_FINDING: readonly string[] = [
  `red-scope: ${CORE_OP}:1 holds logic in a RED stub.`,
  'Fix: replace the body with the stub. GREEN writes the logic.',
  '  export function op(a: number): number { return notImplemented(); }',
  'Guide: ai-sdlc/repository/knowledge/stubs.md',
];

const RENAME_NOTES = 'docs/rename.md';

const SHARED_NOTES = 'docs/shared.md';

const REPAIR_NOTES = 'docs/repair.md';

function branchOf(steps: readonly (readonly [string, Files])[]): Repo {
  const repo = makeRepo({ base: { [CORE_OP]: OP_BEFORE } });
  const shas = steps.map(([subject, files]) => commit(repo.cwd, subject, files));
  return { ...repo, redSha: shas.at(-1) ?? repo.redSha };
}

const renameRepo = branchOf([
  ['refactor(core): rename', { [CORE_OP]: OP_AFTER }],
  ['test(core): repair', { [RED_SPEC]: 'repair a\n' }],
]);

function stubsNotCheckedLine(sha: string): string {
  return `red-scope: the stub shape is not checked: the branch has GREEN commits before ${sha.slice(0, 8)}.`;
}

async function runRedScope(repo: Repo, variables: Variables): Promise<ProcessResult> {
  const start = capture.lines.length;
  const status = await main([], variables, repo.cwd);
  const output = capture.lines.slice(start).join('\n');
  return { status, stdout: output, output };
}

async function gate(
  repo: Repo,
  comments: readonly FakeComment[],
  body: string = bodyWithIssue(ISSUE, repo.redSha),
  overrides: Variables = {},
  options: FakeOptions = {},
): Promise<Outcome> {
  const fake = await startGithubFake(comments, options);
  try {
    const result = await runRedScope(repo, gateVariables(fake.origin, body, overrides));
    return {
      ...result,
      lines: linesOf(result.output).filter((line) => line.trim() !== ''),
      requests: fake.requests.map((request) => request.path),
    };
  } finally {
    await fake.close();
  }
}

describe('check-red-scope reads the approved red-files list (DL-423)', () => {
  it('[RSG-01] the #2170 case: a listed JSON file with two appended entries passes and is printed under the approved list (valid)', async () => {
    const outcome = await gate(listedAppendsRepo, APPROVED_PLAN);
    expect(outcome.status).toBe(0);
    expect(outcome.lines).toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(LISTED_JSON);
    expect(outcome.lines).not.toContain(headerLine(listedAppendsRepo.redSha));
    expect(outcome.requests).toHaveLength(1);
  });

  it('[RSG-02] a listed file with a hand edit and a listed file that RED deletes pass (valid)', async () => {
    const outcome = await gate(
      handEditRepo,
      [planReadyComment([EDITED_FILE, DELETED_FILE]), verdictComment()],
      bodyWithIssue(ISSUE, DELETE_SHA),
    );
    expect(outcome.status).toBe(0);
    expect(outcome.lines).toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(EDITED_FILE);
    expect(outcome.lines).toContain(DELETED_FILE);
    expect(outcome.lines).not.toContain(headerLine(DELETE_SHA));
  });

  it('[RSG-03] an unlisted JSON file with two appended entries fails with the per-file line that names the list of #<n> and the fix, while the listed file of the same commit passes (invalid)', async () => {
    const outcome = await gate(twoAppendsRepo, APPROVED_PLAN);
    expect(outcome.status).toBe(1);
    expect(outcome.lines).toContain(headerLine(twoAppendsRepo.redSha));
    expect(outcome.lines).toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(LISTED_JSON);
    expect(listedFiles(outcome)).toEqual([UNLISTED_JSON]);
    const hint = outcome.lines.indexOf(HINT_LINE);
    expect(hint).toBeGreaterThan(0);
    expect(outcome.lines.slice(hint + 1)).toContain(unlistedLine(UNLISTED_JSON, ISSUE));
    expect(outcome.output).not.toContain(unlistedLine(LISTED_JSON, ISSUE));
  });

  it("[RSG-04] a plan with no block gives today's rules: two appends fail (invalid)", async () => {
    const outcome = await gate(twoAppendsRepo, EMPTY_PLAN);
    expect(outcome.status).toBe(1);
    expect(outcome.lines).toContain(headerLine(twoAppendsRepo.redSha));
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(unlistedLine(LISTED_JSON, ISSUE));
    expect(outcome.lines).toContain(unlistedLine(UNLISTED_JSON, ISSUE));
  });

  it('[RSG-13] [regression] a plan with no block still passes one appended item (valid)', async () => {
    const outcome = await gate(oneAppendRepo, EMPTY_PLAN);
    expectEnding(outcome, 0, passedLine(oneAppendRepo.redSha));
    expect(outcome.requests).toEqual([]);
  });

  it('[RSG-05] a plan comment edited after the verdict gives the edit note before the header and exit 1, even for a listed file (invalid)', async () => {
    const comments = [
      planReadyComment([LISTED_JSON], { id: 100, updatedAt: EDITED_AT }),
      verdictComment({ id: 900 }),
    ];
    const outcome = await gate(twoAppendsRepo, comments);
    const note = `${NOTE_PREFIX}${editedReason(100, EDITED_AT, VERDICT_AT)}`;
    expect(outcome.status).toBe(1);
    expect(outcome.lines).toContain(note);
    expect(outcome.lines.indexOf(note)).toBeLessThan(
      outcome.lines.indexOf(headerLine(twoAppendsRepo.redSha)),
    );
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(LISTED_JSON);
    expect(outcome.lines).toContain(UNLISTED_JSON);
    expect(outcome.lines.at(-1)).toBe(HINT_LINE);
  });

  it("[RSG-06] no approving verdict gives the missing-evidence note, today's finding and exit 1 (invalid)", async () => {
    const outcome = await gate(twoAppendsRepo, [planReadyComment([LISTED_JSON, UNLISTED_JSON])]);
    expect(outcome.status).toBe(1);
    const note = noteOf(outcome);
    expect(note).toContain('VERDICT: APPROVED');
    expect(outcome.lines.findIndex((line) => line.startsWith(NOTE_PREFIX))).toBeLessThan(
      outcome.lines.indexOf(headerLine(twoAppendsRepo.redSha)),
    );
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines.at(-1)).toBe(HINT_LINE);
  });

  it('[RSG-14] [regression] a verdict that requests changes gives a note that names it and exit 1 (invalid)', async () => {
    const outcome = await gate(twoAppendsRepo, [
      planReadyComment([LISTED_JSON]),
      verdictComment({ verdict: 'CHANGES_REQUESTED' }),
    ]);
    expect(outcome.status).toBe(1);
    expect(outcome.output).toContain('CHANGES_REQUESTED');
  });

  it('[RSG-07] a verdict from an author association other than MEMBER or OWNER is ignored (invalid)', async () => {
    const outcome = await gate(twoAppendsRepo, [
      planReadyComment([LISTED_JSON, UNLISTED_JSON]),
      verdictComment({ association: 'CONTRIBUTOR' }),
    ]);
    expect(outcome.status).toBe(1);
    expect(noteOf(outcome)).toContain('VERDICT: APPROVED');
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(UNLISTED_JSON);
  });

  it('[RSG-15] [regression] a plan from an author association other than MEMBER or OWNER is ignored (invalid)', async () => {
    const outcome = await gate(twoAppendsRepo, [
      planReadyComment([LISTED_JSON, UNLISTED_JSON], { association: 'NONE' }),
      verdictComment(),
    ]);
    expect(outcome.status).toBe(1);
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
  });

  it("[RSG-08] [regression] a PR whose RED files pass today's rules makes no request and exits 0 (valid)", async () => {
    const outcome = await gate(oneAppendRepo, APPROVED_PLAN);
    expectEnding(outcome, 0, passedLine(oneAppendRepo.redSha));
    expect(outcome.requests).toEqual([]);
    expect(outcome.output).not.toContain('DL-423');
  });

  it('[RSG-09] an HTTP 500 gives a note with the cause, no token in the output, exit 1 (exceptional)', async () => {
    const outcome = await gate(twoAppendsRepo, APPROVED_PLAN, undefined, {}, { status: 500 });
    expect(outcome.status).toBe(1);
    expect(outcome.output).toContain(NOTE_PREFIX);
    expect(outcome.output).toContain('500');
    expect(outcome.output).not.toContain(TOKEN);
    expect(outcome.output).toContain(headerLine(twoAppendsRepo.redSha));
  });

  it('[RSG-16] [regression] a closed port gives a note, no token in the output, exit 1 (exceptional)', async () => {
    const closed = await startGithubFake(APPROVED_PLAN);
    await closed.close();
    const body = bodyWithIssue(ISSUE, twoAppendsRepo.redSha);
    const refused = await runRedScope(twoAppendsRepo, gateVariables(closed.origin, body));
    expect(refused.status).toBe(1);
    expect(refused.output).toContain(NOTE_PREFIX);
    expect(refused.output).not.toContain(TOKEN);
    expect(refused.output).toContain(headerLine(twoAppendsRepo.redSha));
  });

  it('[RSG-10] a PR body without a Closes line gives the note and makes no request (invalid)', async () => {
    const outcome = await gate(
      twoAppendsRepo,
      APPROVED_PLAN,
      `No issue link\n\nRED-SHA: ${twoAppendsRepo.redSha}\n`,
    );
    expect(outcome.status).toBe(1);
    const note = noteOf(outcome);
    expect(note).toContain('Closes');
    expect(outcome.requests).toEqual([]);
    expect(outcome.lines).toContain(headerLine(twoAppendsRepo.redSha));
    expect(outcome.lines.at(-1)).toBe(HINT_LINE);
  });

  it('[RSG-11] a branch issue-<m> that differs from Closes #<n> gives the note (invalid)', async () => {
    const outcome = await gate(twoAppendsRepo, APPROVED_PLAN, undefined, {
      GITHUB_HEAD_REF: 'issue-12',
    });
    expect(outcome.status).toBe(1);
    const note = noteOf(outcome);
    expect(note).toContain('issue-12');
    expect(outcome.requests).toEqual([]);
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines.at(-1)).toBe(HINT_LINE);
  });

  it('[RSG-12] [regression] a PR body without RED-SHA exits 0, says the scope is not checked and makes no request (valid)', async () => {
    const outcome = await gate(twoAppendsRepo, APPROVED_PLAN, `Closes #${String(ISSUE)}\n`);
    expectEnding(outcome, 0, 'no RED-SHA line: RED scope is not checked');
    expect(outcome.requests).toEqual([]);
  });
});

describe('check-red-scope under an approved plan with no RED files (DL-423)', () => {
  it('[RSG-17] a refactor commit that changes source before the first test commit counts as GREEN, and the plan is read once (valid)', async () => {
    const outcome = await gate(renameRepo, NO_RED_PLAN);
    expect(outcome.status).toBe(0);
    expect(outcome.lines).toStrictEqual([
      skippedLine(1),
      passedLine(renameRepo.redSha),
      stubsNotCheckedLine(renameRepo.redSha),
    ]);
    expect(outcome.requests).toStrictEqual([COMMENTS_PATH]);
  });

  it('[RSG-18] files outside RED scope that only implementation commits changed are not listed, and each such commit is counted (valid)', async () => {
    const repo = branchOf([
      ['refactor(core): rename', { [CORE_OP]: OP_AFTER, [RENAME_NOTES]: 'rename\n' }],
      ['docs(core): describe the rename', { [SHARED_NOTES]: 'shared\n' }],
      ['test(core): repair', { [RED_SPEC]: 'repair a\n' }],
    ]);
    const outcome = await gate(repo, NO_RED_PLAN);
    expect(outcome.status).toBe(0);
    expect(outcome.lines).toStrictEqual([
      skippedLine(2),
      passedLine(repo.redSha),
      stubsNotCheckedLine(repo.redSha),
    ]);
  });

  it('[RSG-19] files outside RED scope that the test commit changed are listed, also one that the refactor commit changed before (invalid)', async () => {
    const repo = branchOf([
      [
        'refactor(core): rename',
        { [CORE_OP]: OP_AFTER, [RENAME_NOTES]: 'rename\n', [SHARED_NOTES]: 'shared\n' },
      ],
      ['test(core): repair', { [SHARED_NOTES]: 'shared repair\n', [REPAIR_NOTES]: 'repair\n' }],
    ]);
    const outcome = await gate(repo, NO_RED_PLAN);
    expect(outcome.status).toBe(1);
    expect(listedFiles(outcome)).toStrictEqual([REPAIR_NOTES, SHARED_NOTES]);
    expect(outcome.lines).toContain(headerLine(repo.redSha));
    expect(outcome.lines).toContain(skippedLine(1));
    expect(outcome.lines).toContain(stubsNotCheckedLine(repo.redSha));
  });

  it('[RSG-20] [regression] a plan without the statement, or with the statement and a listed RED file, keeps the stub findings (invalid)', async () => {
    const listing = planTextComment(`${STATEMENT}\n\n<!-- red-files\n${RED_SPEC}\n-->`);
    for (const comments of [EMPTY_PLAN, [listing, verdictComment()]]) {
      const outcome = await gate(renameRepo, comments);
      expect(outcome.status).toBe(1);
      expect(outcome.lines).toStrictEqual([passedLine(renameRepo.redSha), ...STUB_FINDING]);
    }
  });

  it('[RSG-21] [regression] logic that a test commit adds is reported with no request when the branch has no implementation commit (invalid)', async () => {
    const repo = branchOf([['test(core): repair', { [CORE_OP]: OP_AFTER }]]);
    const outcome = await gate(repo, NO_RED_PLAN);
    expect(outcome.status).toBe(1);
    expect(outcome.lines).toStrictEqual([passedLine(repo.redSha), ...STUB_FINDING]);
    expect(outcome.requests).toStrictEqual([]);
  });

  it('[RSG-22] a plan that cannot be read gives the note with the cause and keeps the stub findings (exceptional)', async () => {
    const outcome = await gate(renameRepo, NO_RED_PLAN, undefined, {}, { status: 500 });
    expect(outcome.status).toBe(1);
    expect(noteOf(outcome).replace(/127\.0\.0\.1:\d+/u, 'host')).toBe(
      `${NOTE_PREFIX}GET http://host${COMMENTS_PATH}: HTTP 500`,
    );
    expect(outcome.lines.slice(-STUB_FINDING.length)).toStrictEqual(STUB_FINDING);
    expect(outcome.lines).not.toContain(skippedLine(1));
    expect(outcome.output).not.toContain(TOKEN);
  });

  it('[RSG-23] a plan comment edited after the verdict gives the edit note and keeps the stub findings (invalid)', async () => {
    const outcome = await gate(renameRepo, [
      planTextComment(STATEMENT, { id: 100, updatedAt: EDITED_AT }),
      verdictComment({ id: 900 }),
    ]);
    expect(outcome.status).toBe(1);
    expect(noteOf(outcome)).toBe(`${NOTE_PREFIX}${editedReason(100, EDITED_AT, VERDICT_AT)}`);
    expect(outcome.lines.slice(-STUB_FINDING.length)).toStrictEqual(STUB_FINDING);
    expect(outcome.lines).not.toContain(skippedLine(1));
  });

  it('[RSG-24] [regression] a branch with no finding makes no request, with the implementation commit after or before the first test commit (valid)', async () => {
    const greenAfterRed = branchOf([
      ['test(core): op red', { [RED_SPEC]: 'red again\n' }],
      ['refactor(core): rename', { [CORE_OP]: OP_AFTER, [RENAME_NOTES]: 'rename\n' }],
      ['test(core): repair', { [RED_SPEC]: 'repair a\n' }],
    ]);
    const after = await gate(greenAfterRed, NO_RED_PLAN);
    expect(after.status).toBe(0);
    expect(after.lines).toStrictEqual([
      skippedLine(1),
      passedLine(greenAfterRed.redSha),
      stubsNotCheckedLine(greenAfterRed.redSha),
    ]);
    expect(after.requests).toStrictEqual([]);

    const nothingFound = branchOf([
      ['refactor(core): move a case', { [RED_SPEC]: 'moved\n' }],
      ['test(core): repair', { [RED_SPEC]: 'repair a\n' }],
    ]);
    const before = await gate(nothingFound, NO_RED_PLAN);
    expect(before.status).toBe(0);
    expect(before.lines).toStrictEqual([passedLine(nothingFound.redSha)]);
    expect(before.requests).toStrictEqual([]);
  });

  it('[RSG-25] a file outside RED scope that only the refactor commit changed is not listed when there is no stub finding, and the plan is read once (valid)', async () => {
    const repo = branchOf([
      ['refactor(core): rename', { [RENAME_NOTES]: 'rename\n' }],
      ['test(core): repair', { [RED_SPEC]: 'repair a\n' }],
    ]);
    const outcome = await gate(repo, NO_RED_PLAN);
    expect(outcome.status).toBe(0);
    expect(outcome.lines).toStrictEqual([
      skippedLine(1),
      passedLine(repo.redSha),
      stubsNotCheckedLine(repo.redSha),
    ]);
    expect(outcome.requests).toStrictEqual([COMMENTS_PATH]);
  });

  it('[RSG-26] with no stub finding, only the files outside RED scope that the test commit changed are listed, and the plan is read once (invalid)', async () => {
    const repo = branchOf([
      ['refactor(core): rename', { [RENAME_NOTES]: 'rename\n', [SHARED_NOTES]: 'shared\n' }],
      ['test(core): repair', { [SHARED_NOTES]: 'shared repair\n', [REPAIR_NOTES]: 'repair\n' }],
    ]);
    const outcome = await gate(repo, NO_RED_PLAN);
    expect(outcome.status).toBe(1);
    expect(listedFiles(outcome)).toStrictEqual([REPAIR_NOTES, SHARED_NOTES]);
    expect(outcome.lines).toContain(skippedLine(1));
    expect(outcome.requests).toStrictEqual([COMMENTS_PATH]);
  });
});
