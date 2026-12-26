import assert from 'node:assert/strict';
import { err } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import {
  COMMENT_PAGE_SIZE,
  MAX_COMMENT_PAGES,
  PlanEvidenceError,
  approvedRedFiles,
  botsOfConfig,
  redFilesOf,
  targetOf,
} from '../red-scope-plan.ts';
import type { PlanTarget } from '../red-scope-plan.ts';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import {
  EDITED_AT,
  ISSUE,
  REPOSITORY,
  TOKEN,
  VERDICT_AT,
  chatterComment,
  editedReason,
  pagesOf,
  planReadyComment,
  planTextComment,
  readerOf,
  verdictComment,
} from './support/red-scope-plan.ts';
import type { Call, FakeComment } from './support/red-scope-plan.ts';

const ORIGIN = 'http://127.0.0.1:9';

const TARGET: PlanTarget = { origin: ORIGIN, repository: REPOSITORY, token: TOKEN, issue: ISSUE };

const BODY = `Closes #${String(ISSUE)}\n\nRED-SHA: 0123456\n`;

const ENVIRONMENT = {
  GITHUB_TOKEN: TOKEN,
  GITHUB_REPOSITORY: REPOSITORY,
  GITHUB_API_URL: ORIGIN,
  GITHUB_HEAD_REF: `issue-${String(ISSUE)}`,
};

const FIRST_FILES = ['tools/scripts/a.json'];

const SECOND_FILES = ['tools/scripts/b.json', 'docs/c.md'];

const LATER_FILES = ['tools/scripts/later.json'];

const STATING_TEXTS: readonly string[] = [
  'RED files: none',
  'RED files: none \t \nThe rest of the plan.',
  'RED files: none\r\nThe rest of the plan.\r\n',
  'RED files: none.',
  'This plan only renames exports. RED files: none.',
  'Is this a rename? RED files: none. GREEN changes four files.',
  'RED files: none\n\n<!-- red-files\n-->',
];

const OTHER_TEXTS: readonly (readonly [string, readonly string[]])[] = [
  ['RED files: none\n\n<!-- red-files\ntools/scripts/a.json\n-->', FIRST_FILES],
  ['<!-- red-files\nRED files: none\n-->', ['RED files: none']],
  ['`RED files: none`', []],
  ['The check looks for "RED files: none".', []],
  ['> RED files: none', []],
  ['red files: none', []],
  ['**RED files: none**', []],
  ['- RED files: none', []],
  ['RED files: none, GREEN files: four', []],
  ['RED files: none of them is new.', []],
  ['RED files: none.json', []],
  ['This plan has RED files: none.', []],
];

function okValue<Value, Failure>(result: Result<Value, Failure>): Value {
  if (result.kind !== 'ok') assert.fail(`expected ok, got ${result.kind}`);
  return result.value;
}

function failureOf<Value>(result: Result<Value, PlanEvidenceError>): PlanEvidenceError {
  if (result.kind !== 'failure') assert.fail(`expected failure, got ${result.kind}`);
  return result.error;
}

async function approved(
  comments: readonly FakeComment[],
  calls: Call[] = [],
): Promise<
  Result<
    { readonly issue: number; readonly commentId: number; readonly files: readonly string[] },
    PlanEvidenceError
  >
> {
  return await approvedRedFiles(readerOf(pagesOf(comments, COMMENT_PAGE_SIZE), calls), TARGET);
}

describe('red-scope-plan: the red-files block', () => {
  it('[RSP-01] redFilesOf returns the paths of the first block, one per line, trimmed (valid)', () => {
    const text =
      'PLAN READY\n\n<!-- red-files\n  tools/scripts/a.json  \ndocs/b.md\n-->\n\n<!-- red-files\nignored.txt\n-->\n';
    expect(redFilesOf(text)).toEqual(['tools/scripts/a.json', 'docs/b.md']);
  });

  it('[RSP-02] redFilesOf returns an empty list for text with no block (invalid)', () => {
    expect(redFilesOf('PLAN READY\n\nno block here\ntools/scripts/a.json\n')).toEqual([]);
    expect(redFilesOf('')).toEqual([]);
  });

  it('[RSP-03] redFilesOf skips blank lines and ignores a block that is not closed (exceptional)', () => {
    expect(redFilesOf('<!-- red-files\n\na.ts\n   \n\nb.ts\n-->')).toEqual(['a.ts', 'b.ts']);
    expect(redFilesOf('<!-- red-files\na.ts\nb.ts\n')).toEqual([]);
    expect(redFilesOf('<!-- red-files\n-->')).toEqual([]);
  });
});

describe('red-scope-plan: where to look', () => {
  it('[RSP-04] targetOf reads the issue from the first Closes line, the repository, the token and GITHUB_API_URL (valid)', () => {
    expect(okValue(targetOf(ENVIRONMENT, BODY))).toEqual(TARGET);
    expect(
      okValue(targetOf(ENVIRONMENT, `Closes #${String(ISSUE)}\nCloses #${String(ISSUE)}\n`)).issue,
    ).toBe(ISSUE);
  });

  it('[RSP-05] targetOf falls back to https://api.github.com when GITHUB_API_URL is unset (valid)', () => {
    expect(okValue(targetOf({ ...ENVIRONMENT, GITHUB_API_URL: undefined }, BODY)).origin).toBe(
      'https://api.github.com',
    );
    expect(okValue(targetOf({ ...ENVIRONMENT, GITHUB_API_URL: '' }, BODY)).origin).toBe(
      'https://api.github.com',
    );
  });

  it('[RSP-06] targetOf names the missing token, the malformed repository, a body without Closes, and a body that names two issues (invalid)', () => {
    const cases: readonly (readonly [
      Readonly<Record<string, string | undefined>>,
      string,
      string,
    ])[] = [
      [{ ...ENVIRONMENT, GITHUB_TOKEN: undefined }, BODY, 'GITHUB_TOKEN'],
      [{ ...ENVIRONMENT, GITHUB_TOKEN: '' }, BODY, 'GITHUB_TOKEN'],
      [{ ...ENVIRONMENT, GITHUB_REPOSITORY: 'not a repository' }, BODY, 'GITHUB_REPOSITORY'],
      [{ ...ENVIRONMENT, GITHUB_REPOSITORY: undefined }, BODY, 'GITHUB_REPOSITORY'],
      [ENVIRONMENT, 'No link to an issue here\n', 'Closes'],
      [ENVIRONMENT, '', 'Closes'],
      [ENVIRONMENT, 'Closes #11\nCloses #12\n', '#12'],
    ];
    for (const [environment, body, mention] of cases) {
      const outcome = targetOf(environment, body);
      expect(outcome.kind).toBe('failure');
      if (outcome.kind === 'failure') {
        expect(outcome.error).toBeInstanceOf(PlanEvidenceError);
        expect(outcome.error.message).toContain(mention);
        expect(outcome.error.message).not.toContain(TOKEN);
      }
    }
  });

  it('[RSP-07] targetOf refuses a branch issue-<m> that differs from Closes #<n> and accepts a branch that is not issue-<m> (invalid, valid)', () => {
    const mismatch = failureOf(targetOf({ ...ENVIRONMENT, GITHUB_HEAD_REF: 'issue-12' }, BODY));
    expect(mismatch.message).toBe('the branch issue-12 does not match "Closes #2759"');
    expect(mismatch.message).toContain(`#${String(ISSUE)}`);
    for (const branch of ['feature/other', 'issue-2759-extra', '', undefined]) {
      const outcome = targetOf({ ...ENVIRONMENT, GITHUB_HEAD_REF: branch }, BODY);
      expect(okValue(outcome).issue).toBe(ISSUE);
    }
  });
});

describe('red-scope-plan: the approved plan', () => {
  it('[RSP-10] approvedRedFiles returns the files of the newest PLAN READY before the newest APPROVED verdict (valid)', async () => {
    for (const association of ['MEMBER', 'OWNER']) {
      const comments = [
        chatterComment(1),
        planReadyComment(FIRST_FILES, { id: 100, association }),
        verdictComment({
          id: 200,
          verdict: 'CHANGES_REQUESTED',
          association,
          createdAt: '2026-12-10T02:59:44Z',
        }),
        planReadyComment(SECOND_FILES, {
          id: 101,
          association,
          createdAt: '2026-12-10T03:12:40Z',
        }),
        verdictComment({ id: 900, association }),
        planReadyComment(LATER_FILES, { id: 102, association, createdAt: '2026-12-10T04:00:00Z' }),
      ];
      const plan = okValue(await approved(comments));
      expect(plan).toEqual({
        issue: ISSUE,
        commentId: 101,
        files: SECOND_FILES,
        noRedFiles: false,
      });
    }
  });

  it('[RSP-11] a verdict with a PLAN READY that has no block gives an empty list (valid)', async () => {
    const plan = okValue(await approved([planReadyComment(undefined), verdictComment()]));
    expect(plan).toEqual({ issue: ISSUE, commentId: 100, files: [], noRedFiles: false });
  });

  it('[RSP-24] a plan that says it has no RED files, as a whole line or a whole sentence and with no listed path, is read as such (valid)', async () => {
    for (const text of STATING_TEXTS) {
      const plan = okValue(await approved([planTextComment(text), verdictComment()]));
      expect([text, plan]).toEqual([
        text,
        { issue: ISSUE, commentId: 100, files: [], noRedFiles: true },
      ]);
    }
  });

  it('[RSP-25] a plan that lists a path, that has the words in another form, or that follows a plan with the words, is not read as one with no RED files (invalid)', async () => {
    for (const [text, files] of OTHER_TEXTS) {
      const plan = okValue(await approved([planTextComment(text), verdictComment()]));
      expect([text, plan]).toEqual([
        text,
        { issue: ISSUE, commentId: 100, files, noRedFiles: false },
      ]);
    }
    const replaced = await approved([
      planTextComment('RED files: none', { id: 99, createdAt: '2026-12-09T19:10:00Z' }),
      planReadyComment(undefined),
      verdictComment(),
    ]);
    expect(okValue(replaced)).toEqual({
      issue: ISSUE,
      commentId: 100,
      files: [],
      noRedFiles: false,
    });
  });

  it('[RSP-12] an APPROVED verdict from a non-collaborator is ignored and the failure names the missing verdict (invalid)', async () => {
    for (const association of ['NONE', 'CONTRIBUTOR', 'COLLABORATOR', 'FIRST_TIME_CONTRIBUTOR']) {
      const outcome = await approved([
        planReadyComment(FIRST_FILES),
        verdictComment({ association }),
      ]);
      expect(failureOf(outcome).message).toBe(
        'no VERDICT: APPROVED for stage=plan-review from a MEMBER or OWNER',
      );
    }
    const hidden = await approved([
      planReadyComment(FIRST_FILES),
      verdictComment({ id: 900, createdAt: VERDICT_AT }),
      verdictComment({
        id: 901,
        verdict: 'CHANGES_REQUESTED',
        association: 'NONE',
        createdAt: '2026-12-10T05:00:00Z',
      }),
    ]);
    expect(okValue(hidden).files).toEqual(FIRST_FILES);
  });

  it('[RSP-13] a PLAN READY from a non-collaborator is ignored and the earlier one is used (invalid)', async () => {
    const comments = [
      planReadyComment(FIRST_FILES, { id: 100 }),
      planReadyComment(['tools/scripts/forged.json'], {
        id: 101,
        association: 'CONTRIBUTOR',
        createdAt: '2026-12-10T03:00:00Z',
      }),
      verdictComment(),
    ];
    expect(okValue(await approved(comments))).toEqual({
      issue: ISSUE,
      commentId: 100,
      files: FIRST_FILES,
      noRedFiles: false,
    });
    const onlyForged = await approved([
      planReadyComment(FIRST_FILES, { association: 'NONE' }),
      verdictComment(),
    ]);
    expect(failureOf(onlyForged).message).toBe(
      'no PLAN READY comment from a MEMBER or OWNER before the approving verdict',
    );
  });

  it('[RSP-14] a newest plan-review verdict of CHANGES_REQUESTED fails and names it (invalid)', async () => {
    const outcome = await approved([
      planReadyComment(FIRST_FILES),
      verdictComment({ id: 900 }),
      verdictComment({ id: 901, verdict: 'CHANGES_REQUESTED', createdAt: '2026-12-10T06:00:00Z' }),
    ]);
    expect(failureOf(outcome).message).toBe(
      'the newest plan-review verdict is CHANGES_REQUESTED (comment 901); no VERDICT: APPROVED for stage=plan-review from a MEMBER or OWNER',
    );
  });

  it('[RSP-15] a plan comment edited after the verdict fails and names the comment id and both times (invalid)', async () => {
    const outcome = await approved([
      planReadyComment(FIRST_FILES, { id: 100, updatedAt: EDITED_AT }),
      verdictComment({ id: 900 }),
    ]);
    expect(failureOf(outcome).message).toContain(editedReason(100, EDITED_AT, VERDICT_AT));
  });

  it('[RSP-16] a plan comment edited before the verdict is used (valid)', async () => {
    const outcome = await approved([
      planReadyComment(FIRST_FILES, { id: 100, updatedAt: '2026-12-10T03:00:00Z' }),
      verdictComment({ id: 900 }),
    ]);
    expect(okValue(outcome)).toEqual({
      issue: ISSUE,
      commentId: 100,
      files: FIRST_FILES,
      noRedFiles: false,
    });
  });

  it('[RSP-17] no PLAN READY before the verdict fails and names it (invalid)', async () => {
    const none = await approved([chatterComment(1), verdictComment()]);
    expect(failureOf(none).message).toBe(
      'no PLAN READY comment from a MEMBER or OWNER before the approving verdict',
    );
    const late = await approved([
      verdictComment(),
      planReadyComment(FIRST_FILES, { createdAt: '2026-12-10T04:00:00Z' }),
    ]);
    expect(failureOf(late).message).toBe(
      'no PLAN READY comment from a MEMBER or OWNER before the approving verdict',
    );
  });

  it('[RSP-22] a verdict of another stage is ignored (invalid)', async () => {
    const outcome = await approved([
      planReadyComment(FIRST_FILES),
      verdictComment({ stage: 'code-review' }),
    ]);
    expect(failureOf(outcome).message).toBe(
      'no VERDICT: APPROVED for stage=plan-review from a MEMBER or OWNER',
    );
  });

  it('[RSP-18] comments on a second page are read, and more than 20 pages fail (exceptional)', async () => {
    const fillers = Array.from({ length: COMMENT_PAGE_SIZE }, (_, index) =>
      chatterComment(index + 1),
    );
    const calls: Call[] = [];
    const plan = okValue(
      await approved(
        [...fillers, planReadyComment(FIRST_FILES, { id: 500 }), verdictComment()],
        calls,
      ),
    );
    expect(plan.commentId).toBe(500);
    expect(calls.map((call) => call.path)).toHaveLength(2);

    const endless: Call[] = [];
    const outcome = await approvedRedFiles(
      readerOf(() => fillers, endless),
      TARGET,
    );
    expect(failureOf(outcome).message).toContain(String(MAX_COMMENT_PAGES));
    expect(endless).toHaveLength(MAX_COMMENT_PAGES);
  });

  it('[RSP-19] a reader failure becomes a PlanEvidenceError that holds the cause and not the token (exceptional)', async () => {
    const reader = async (): Promise<Result<unknown, ScriptIoError>> =>
      await Promise.resolve(
        err(
          new ScriptIoError({
            message: 'GET /repos/better-effect/effect failed: connection reset',
          }),
        ),
      );
    const outcome = await approvedRedFiles(reader, TARGET);
    const failure = failureOf(outcome);
    expect(failure).toBeInstanceOf(PlanEvidenceError);
    expect(failure.message).toBe('GET /repos/better-effect/effect failed: connection reset');
    expect(failure.message).not.toContain(TOKEN);
  });

  it('[RSP-20] an answer that is not a list fails, and entries without the expected fields are skipped (exceptional)', async () => {
    const notList = await approvedRedFiles(
      readerOf(() => ({ message: 'Not Found' })),
      TARGET,
    );
    expect(failureOf(notList).message).toBe('the comments answer is not a list');
    const mixed = await approvedRedFiles(
      readerOf(() => [
        null,
        5,
        'text',
        { body: 'PLAN READY' },
        { id: 7, body: 'VERDICT: APPROVED\nstage=plan-review', author_association: 'MEMBER' },
        planReadyComment(FIRST_FILES),
        verdictComment(),
      ]),
      TARGET,
    );
    expect(okValue(mixed).files).toEqual(FIRST_FILES);
  });

  it('[RSP-21] the request path is /repos/<repo>/issues/<n>/comments?per_page=100&page=<k> and carries the token and the origin (valid)', async () => {
    const calls: Call[] = [];
    await approved([planReadyComment(FIRST_FILES), verdictComment()], calls);
    expect(calls).toEqual([
      {
        origin: ORIGIN,
        path: `/repos/${REPOSITORY}/issues/${String(ISSUE)}/comments?per_page=100&page=1`,
        token: TOKEN,
      },
    ]);
  });

  it('[RSP-22] a plan and a verdict of the bot that the runner config lists are read, and another bot or a user with its name is not (valid, invalid)', async () => {
    const bots = botsOfConfig('{"github":{"actsFor":{"runner-app[bot]":"octo"}}}');
    const kindOf = async (login: string, listed: readonly string[]): Promise<string> => {
      const by = { author_association: 'NONE', user: { login } };
      const comments = [
        { ...planReadyComment(FIRST_FILES), ...by },
        { ...verdictComment(), ...by },
      ];
      const reader = readerOf(pagesOf(comments, COMMENT_PAGE_SIZE), []);
      return (await approvedRedFiles(reader, { ...TARGET, bots: listed })).kind;
    };
    expect(await kindOf('runner-app[bot]', bots)).toBe('ok');
    expect(await kindOf('other[bot]', bots)).toBe('failure');
    expect(await kindOf('runner-app', ['runner-app'])).toBe('failure');
    expect(await kindOf('runner-app[bot]', [])).toBe('failure');
  });

  it('[RSP-23] an odd runner config lists no bot (exceptional)', () => {
    const odd = ['', '{', '{}', '{"github":{"actsFor":[]}}', '{"github":{"actsFor":{"a":"b"}}}'];
    for (const text of odd) expect(botsOfConfig(text)).toStrictEqual([]);
  });
});
