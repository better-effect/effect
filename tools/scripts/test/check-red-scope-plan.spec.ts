import { rmSync } from 'node:fs';
import { afterEach, describe, expect, it } from '@rstest/core';
import { expectEnding, linesOf, makeRepo, remove, tempDirs } from './support/pr-frozen.ts';
import type { ProcessResult, Repo } from './support/pr-frozen.ts';
import { HINT_LINE, headOf, headerLine, listedFiles, passedLine } from './support/red-scope.ts';
import {
  EDITED_AT,
  ISSUE,
  LISTED_JSON,
  NOTE_PREFIX,
  TOKEN,
  UNLISTED_JSON,
  VERDICT_AT,
  allowedHeading,
  bodyWithIssue,
  editedReason,
  gateVariables,
  listText,
  planReadyComment,
  runRedScopeAsync,
  startGithubFake,
  unlistedLine,
  verdictComment,
} from './support/red-scope-plan.ts';
import type { FakeComment } from './support/red-scope-plan.ts';

const ONE_ENTRY = listText(['a']);

const THREE_ENTRIES = listText(['a', 'b', 'c']);

const TWO_ENTRIES = listText(['a', 'b']);

const APPROVED_PLAN: readonly FakeComment[] = [planReadyComment([LISTED_JSON]), verdictComment()];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

interface Outcome extends ProcessResult {
  readonly lines: readonly string[];
  readonly requests: readonly string[];
}

function noteOf(outcome: Outcome): string {
  return outcome.lines.filter((line) => line.startsWith(NOTE_PREFIX)).join('\n');
}

function twoAppendsRepo(): Repo {
  return makeRepo({
    base: { [LISTED_JSON]: ONE_ENTRY, [UNLISTED_JSON]: ONE_ENTRY },
    red: { [LISTED_JSON]: THREE_ENTRIES, [UNLISTED_JSON]: THREE_ENTRIES },
  });
}

async function gate(
  repo: Repo,
  comments: readonly FakeComment[],
  body: string = bodyWithIssue(ISSUE, headOf(repo)),
  overrides: Readonly<Record<string, string>> = {},
): Promise<Outcome> {
  const fake = await startGithubFake(comments);
  try {
    const result = await runRedScopeAsync(repo, [], gateVariables(fake.origin, body, overrides));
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
    const repo = makeRepo({
      base: { [LISTED_JSON]: ONE_ENTRY },
      red: { [LISTED_JSON]: THREE_ENTRIES },
    });
    const outcome = await gate(repo, APPROVED_PLAN);
    expect(outcome.status).toBe(0);
    expect(outcome.lines).toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(LISTED_JSON);
    expect(outcome.lines).not.toContain(headerLine(repo.redSha));
    expect(outcome.requests).toHaveLength(1);
  });

  it('[RSG-02] a listed file with a hand edit and a listed file that RED deletes pass (valid)', async () => {
    const edited = 'docs/notes.md';
    const deleted = 'docs/old.md';
    const repo = makeRepo({
      base: { [edited]: 'one\ntwo\n', [deleted]: 'gone\n' },
      red: { [edited]: 'one\nchanged\nmore\n' },
    });
    const sha = remove(repo.cwd, 'delete', [deleted]);
    const outcome = await gate(
      repo,
      [planReadyComment([edited, deleted]), verdictComment()],
      bodyWithIssue(ISSUE, sha),
    );
    expect(outcome.status).toBe(0);
    expect(outcome.lines).toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(edited);
    expect(outcome.lines).toContain(deleted);
    expect(outcome.lines).not.toContain(headerLine(sha));
  });

  it('[RSG-03] an unlisted JSON file with two appended entries fails with the per-file line that names the list of #<n> and the fix, while the listed file of the same commit passes (invalid)', async () => {
    const repo = twoAppendsRepo();
    const outcome = await gate(repo, APPROVED_PLAN);
    expect(outcome.status).toBe(1);
    expect(outcome.lines).toContain(headerLine(repo.redSha));
    expect(outcome.lines).toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(LISTED_JSON);
    expect(listedFiles(outcome)).toEqual([UNLISTED_JSON]);
    const hint = outcome.lines.indexOf(HINT_LINE);
    expect(hint).toBeGreaterThan(0);
    expect(outcome.lines.slice(hint + 1)).toContain(unlistedLine(UNLISTED_JSON, ISSUE));
    expect(outcome.output).not.toContain(unlistedLine(LISTED_JSON, ISSUE));
  });

  it("[RSG-04] a plan with no block gives today's rules: two appends fail, [regression] one appended item still passes (invalid)", async () => {
    const failing = twoAppendsRepo();
    const emptyPlan = [planReadyComment(undefined), verdictComment()];
    const outcome = await gate(failing, emptyPlan);
    expect(outcome.status).toBe(1);
    expect(outcome.lines).toContain(headerLine(failing.redSha));
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(unlistedLine(LISTED_JSON, ISSUE));
    expect(outcome.lines).toContain(unlistedLine(UNLISTED_JSON, ISSUE));

    const single = makeRepo({
      base: { [LISTED_JSON]: ONE_ENTRY },
      red: { [LISTED_JSON]: TWO_ENTRIES },
    });
    const passing = await gate(single, emptyPlan);
    expectEnding(passing, 0, passedLine(single.redSha));
    expect(passing.requests).toEqual([]);
  });

  it('[RSG-05] a plan comment edited after the verdict gives the edit note before the header and exit 1, even for a listed file (invalid)', async () => {
    const repo = twoAppendsRepo();
    const comments = [
      planReadyComment([LISTED_JSON], { id: 100, updatedAt: EDITED_AT }),
      verdictComment({ id: 900 }),
    ];
    const outcome = await gate(repo, comments);
    const note = `${NOTE_PREFIX}${editedReason(100, EDITED_AT, VERDICT_AT)}`;
    expect(outcome.status).toBe(1);
    expect(outcome.lines).toContain(note);
    expect(outcome.lines.indexOf(note)).toBeLessThan(
      outcome.lines.indexOf(headerLine(repo.redSha)),
    );
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(LISTED_JSON);
    expect(outcome.lines).toContain(UNLISTED_JSON);
    expect(outcome.lines.at(-1)).toBe(HINT_LINE);
  });

  it("[RSG-06] no approving verdict gives the missing-evidence note, today's finding and exit 1 (invalid)", async () => {
    const repo = twoAppendsRepo();
    const outcome = await gate(repo, [planReadyComment([LISTED_JSON, UNLISTED_JSON])]);
    expect(outcome.status).toBe(1);
    const note = noteOf(outcome);
    expect(note).toContain('VERDICT: APPROVED');
    expect(outcome.lines.findIndex((line) => line.startsWith(NOTE_PREFIX))).toBeLessThan(
      outcome.lines.indexOf(headerLine(repo.redSha)),
    );
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines.at(-1)).toBe(HINT_LINE);
    const requestedChanges = await gate(repo, [
      planReadyComment([LISTED_JSON]),
      verdictComment({ verdict: 'CHANGES_REQUESTED' }),
    ]);
    expect(requestedChanges.status).toBe(1);
    expect(requestedChanges.output).toContain('CHANGES_REQUESTED');
  });

  it('[RSG-07] a verdict from an author association other than MEMBER or OWNER is ignored (invalid)', async () => {
    const repo = twoAppendsRepo();
    const outcome = await gate(repo, [
      planReadyComment([LISTED_JSON, UNLISTED_JSON]),
      verdictComment({ association: 'CONTRIBUTOR' }),
    ]);
    expect(outcome.status).toBe(1);
    expect(noteOf(outcome)).toContain('VERDICT: APPROVED');
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines).toContain(UNLISTED_JSON);
    const forgedPlan = await gate(repo, [
      planReadyComment([LISTED_JSON, UNLISTED_JSON], { association: 'NONE' }),
      verdictComment(),
    ]);
    expect(forgedPlan.status).toBe(1);
    expect(forgedPlan.lines).not.toContain(allowedHeading(ISSUE));
  });

  it("[RSG-08] [regression] a PR whose RED files pass today's rules makes no request and exits 0 (valid)", async () => {
    const repo = makeRepo({
      base: { [LISTED_JSON]: ONE_ENTRY },
      red: { [LISTED_JSON]: TWO_ENTRIES },
    });
    const outcome = await gate(repo, APPROVED_PLAN);
    expectEnding(outcome, 0, passedLine(repo.redSha));
    expect(outcome.requests).toEqual([]);
    expect(outcome.output).not.toContain('DL-423');
  });

  it('[RSG-09] an HTTP 500 or a closed port gives a note with the cause, no token in the output, exit 1 (exceptional)', async () => {
    const repo = twoAppendsRepo();
    const body = bodyWithIssue(ISSUE, headOf(repo));
    const failing = await startGithubFake(APPROVED_PLAN, { status: 500 });
    try {
      const result = await runRedScopeAsync(repo, [], gateVariables(failing.origin, body));
      expect(result.status).toBe(1);
      expect(result.output).toContain(NOTE_PREFIX);
      expect(result.output).toContain('500');
      expect(result.output).not.toContain(TOKEN);
      expect(result.output).toContain(headerLine(repo.redSha));
    } finally {
      await failing.close();
    }
    const closed = await startGithubFake(APPROVED_PLAN);
    const origin = closed.origin;
    await closed.close();
    const refused = await runRedScopeAsync(repo, [], gateVariables(origin, body));
    expect(refused.status).toBe(1);
    expect(refused.output).toContain(NOTE_PREFIX);
    expect(refused.output).not.toContain(TOKEN);
    expect(refused.output).toContain(headerLine(repo.redSha));
  });

  it('[RSG-10] a PR body without a Closes line gives the note and makes no request (invalid)', async () => {
    const repo = twoAppendsRepo();
    const outcome = await gate(repo, APPROVED_PLAN, `No issue link\n\nRED-SHA: ${headOf(repo)}\n`);
    expect(outcome.status).toBe(1);
    const note = noteOf(outcome);
    expect(note).toContain('Closes');
    expect(outcome.requests).toEqual([]);
    expect(outcome.lines).toContain(headerLine(repo.redSha));
    expect(outcome.lines.at(-1)).toBe(HINT_LINE);
  });

  it('[RSG-11] a branch issue-<m> that differs from Closes #<n> gives the note (invalid)', async () => {
    const repo = twoAppendsRepo();
    const outcome = await gate(repo, APPROVED_PLAN, undefined, { GITHUB_HEAD_REF: 'issue-12' });
    expect(outcome.status).toBe(1);
    const note = noteOf(outcome);
    expect(note).toContain('issue-12');
    expect(outcome.requests).toEqual([]);
    expect(outcome.lines).not.toContain(allowedHeading(ISSUE));
    expect(outcome.lines.at(-1)).toBe(HINT_LINE);
  });

  it('[RSG-12] [regression] a PR body without RED-SHA exits 0, says the scope is not checked and makes no request (valid)', async () => {
    const repo = twoAppendsRepo();
    const outcome = await gate(repo, APPROVED_PLAN, `Closes #${String(ISSUE)}\n`);
    expectEnding(outcome, 0, 'no RED-SHA line: RED scope is not checked');
    expect(outcome.requests).toEqual([]);
  });
});
