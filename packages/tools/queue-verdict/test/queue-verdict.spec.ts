import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { ScriptIoError } from '@better-effect/tools-io/script-io-error';
import {
  EXIT_MISSING,
  EXIT_PASS,
  EXIT_UNREADABLE,
  GITHUB_API_ORIGIN,
  main,
  prNumberOf,
  VERDICT_CONTEXT,
} from '../src/queue-verdict.ts';
import type { QueueSources } from '../src/queue-verdict.ts';

const REPOSITORY = 'better-effect/effect';
const TOKEN = 'secret-token-value';
const BASE_SHA = '1'.repeat(40);
const HEAD_SHA = '2'.repeat(40);
const HEAD_A = 'a'.repeat(40);
const HEAD_B = 'b'.repeat(40);
const SHORT_LENGTH = 7;
const PULL_A = 11;
const PULL_B = 12;
const SUCCESS = 'success';
const ABORT_REASON = new Error('the request was stopped');
const DEFECT = new TypeError('getJson blew up');
const ENVIRONMENT: Readonly<Record<string, string | undefined>> = {
  GITHUB_REPOSITORY: REPOSITORY,
  GITHUB_TOKEN: TOKEN,
  QUEUE_BASE_SHA: BASE_SHA,
  QUEUE_HEAD_SHA: HEAD_SHA,
};

interface Status {
  readonly context: string;
  readonly state: string;
}

interface Recorded {
  readonly origin: string;
  readonly path: string;
  readonly token: string;
}

interface Outcome {
  readonly code: number;
  readonly lines: readonly string[];
}

interface Pull {
  readonly head: string;
  readonly statuses?: readonly Status[];
}

interface BadEnvironment {
  readonly name: string;
  readonly environment: Readonly<Record<string, string | undefined>>;
}

type Answer = Result<unknown, ScriptIoError>;
type Reply = Answer | Promise<Answer>;

const statusOf = (state: string): Status => ({ context: VERDICT_CONTEXT, state });

const subjectOf = (number: number): string => `fix the queue (#${String(number)})`;

function sourcesFor(
  subjects: readonly string[],
  answer: (path: string) => Reply,
  seen: Recorded[] = [],
): QueueSources {
  const getJSON: QueueSources['getJson'] = async (origin, path, token) => {
    seen.push({ origin, path, token });
    return await Promise.resolve(answer(path));
  };
  return { subjects, getJson: getJSON };
}

function tableSources(
  subjects: readonly string[],
  table: ReadonlyMap<number, Pull>,
  seen: Recorded[] = [],
): QueueSources {
  return sourcesFor(
    subjects,
    (path) => {
      const pull = /\/pulls\/(\d+)$/u.exec(path);
      if (pull !== null) {
        const found = table.get(Number(pull[1]));
        return ok(found === undefined ? {} : { head: { sha: found.head } });
      }
      const found = [...table.values()].find((entry) =>
        path.includes(`/commits/${entry.head}/statuses`),
      );
      return ok(found?.statuses ?? []);
    },
    seen,
  );
}

async function run(
  sources: QueueSources,
  environment: Readonly<Record<string, string | undefined>> = ENVIRONMENT,
): Promise<Outcome> {
  const lines: string[] = [];
  const code = await main(environment, sources, (line) => {
    lines.push(line);
  });
  return { code, lines };
}

describe('queue-verdict', () => {
  it('[QV-01] a pull request with a successful review/verdict passes and names the pull request and short head', async () => {
    const sources = tableSources(
      [subjectOf(PULL_A)],
      new Map([[PULL_A, { head: HEAD_A, statuses: [statusOf(SUCCESS)] }]]),
    );
    const outcome = await run(sources);
    expect(outcome.code).toBe(EXIT_PASS);
    expect(outcome.lines).toHaveLength(1);
    const [line = ''] = outcome.lines;
    expect(line).toContain(`#${String(PULL_A)}`);
    expect(line).toContain(HEAD_A.slice(0, SHORT_LENGTH));
  });

  const missingStatuses: readonly {
    readonly id: string;
    readonly found: string;
    readonly statuses: readonly Status[];
  }[] = [
    { id: 'QV-02', found: 'none', statuses: [] },
    { id: 'QV-03', found: 'pending', statuses: [statusOf('pending')] },
    { id: 'QV-04', found: 'failure', statuses: [statusOf('failure')] },
    { id: 'QV-05', found: 'error', statuses: [statusOf('error')] },
  ];
  for (const { id, found, statuses } of missingStatuses) {
    it(`[${id}] a pull request with ${found} review/verdict fails and names the pull request, head and state`, async () => {
      const sources = tableSources(
        [subjectOf(PULL_A)],
        new Map([[PULL_A, { head: HEAD_A, statuses }]]),
      );
      const outcome = await run(sources);
      expect(outcome.code).toBe(EXIT_MISSING);
      expect(outcome.lines).toHaveLength(1);
      const [line = ''] = outcome.lines;
      expect(line).toContain(`#${String(PULL_A)}`);
      expect(line).toContain(HEAD_A.slice(0, SHORT_LENGTH));
      expect(line).toContain(found);
    });
  }

  it('[QV-06] the newest review/verdict counts, so an older success after a newer pending does not pass', async () => {
    const pendingFirst = tableSources(
      [subjectOf(PULL_A)],
      new Map([[PULL_A, { head: HEAD_A, statuses: [statusOf('pending'), statusOf(SUCCESS)] }]]),
    );
    expect((await run(pendingFirst)).code).toBe(EXIT_MISSING);
    const successFirst = tableSources(
      [subjectOf(PULL_A)],
      new Map([[PULL_A, { head: HEAD_A, statuses: [statusOf(SUCCESS), statusOf('pending')] }]]),
    );
    expect((await run(successFirst)).code).toBe(EXIT_PASS);
  });

  it('[QV-07] only an exact review/verdict status counts, not another context or a lookalike', async () => {
    const sources = tableSources(
      [subjectOf(PULL_A)],
      new Map([
        [
          PULL_A,
          {
            head: HEAD_A,
            statuses: [
              { context: 'review/red', state: SUCCESS },
              { context: 'ci', state: SUCCESS },
              { context: 'review/verdict-red', state: SUCCESS },
            ],
          },
        ],
      ]),
    );
    const outcome = await run(sources);
    expect(outcome.code).toBe(EXIT_MISSING);
    expect(outcome.lines).toHaveLength(1);
    expect(outcome.lines[0]).toContain('none');
  });

  it('[QV-08] a group names only the failing pull requests, and names every failing one', async () => {
    const subjects = [subjectOf(PULL_A), subjectOf(PULL_B)];
    const secondFails = new Map([
      [PULL_A, { head: HEAD_A, statuses: [statusOf(SUCCESS)] }],
      [PULL_B, { head: HEAD_B, statuses: [] }],
    ]);
    const outcome = await run(tableSources(subjects, secondFails));
    expect(outcome.code).toBe(EXIT_MISSING);
    expect(outcome.lines).toHaveLength(1);
    expect(outcome.lines[0]).toContain(`#${String(PULL_B)}`);
    expect(outcome.lines[0]).not.toContain(`#${String(PULL_A)}`);
    const bothFail = new Map([
      [PULL_A, { head: HEAD_A, statuses: [] }],
      [PULL_B, { head: HEAD_B, statuses: [] }],
    ]);
    const both = await run(tableSources(subjects, bothFail));
    expect(both.code).toBe(EXIT_MISSING);
    expect(both.lines).toHaveLength(2);
  });

  it('[QV-09] a status request that answers an error or returns a non-array is unreadable', async () => {
    const pullPath = `/pulls/${String(PULL_A)}`;
    const answeredError = sourcesFor([subjectOf(PULL_A)], (path) =>
      path.endsWith(pullPath)
        ? ok({ head: { sha: HEAD_A } })
        : err(new ScriptIoError({ message: 'GET the statuses: 500' })),
    );
    const failed = await run(answeredError);
    expect(failed.code).toBe(EXIT_UNREADABLE);
    expect(failed.lines.join('\n')).toContain(`#${String(PULL_A)}`);
    expect(failed.lines.join('\n')).toContain('GET the statuses: 500');
    const notAnArray = sourcesFor([subjectOf(PULL_A)], (path) =>
      path.endsWith(pullPath) ? ok({ head: { sha: HEAD_A } }) : ok({ message: 'not an array' }),
    );
    expect((await run(notAnArray)).code).toBe(EXIT_UNREADABLE);
  });

  it('[QV-10] a pull request answer without a valid head sha is unreadable', async () => {
    const pullPath = `/pulls/${String(PULL_A)}`;
    const missing = sourcesFor([subjectOf(PULL_A)], (path) =>
      path.endsWith(pullPath) ? ok({}) : ok([]),
    );
    const short = sourcesFor([subjectOf(PULL_A)], (path) =>
      path.endsWith(pullPath) ? ok({ head: { sha: 'abc' } }) : ok([]),
    );
    for (const sources of [missing, short]) {
      const outcome = await run(sources);
      expect(outcome.code).toBe(EXIT_UNREADABLE);
      expect(outcome.lines.join('\n')).toContain(`#${String(PULL_A)}`);
    }
  });

  it('[QV-11] a subject without a pull request number and an empty range are unreadable', async () => {
    const unnumbered = await run(tableSources(['fix #5 thing'], new Map()));
    expect(unnumbered.code).toBe(EXIT_UNREADABLE);
    const empty = await run(tableSources([], new Map()));
    expect(empty.code).toBe(EXIT_UNREADABLE);
  });

  it('[QV-12] a missing or malformed variable is unreadable, named, and the token is never printed', async () => {
    const badEnvironments: readonly BadEnvironment[] = [
      {
        name: 'GITHUB_REPOSITORY',
        environment: { ...ENVIRONMENT, GITHUB_REPOSITORY: 'no-slash' },
      },
      { name: 'GITHUB_TOKEN', environment: { ...ENVIRONMENT, GITHUB_TOKEN: undefined } },
      { name: 'QUEUE_BASE_SHA', environment: { ...ENVIRONMENT, QUEUE_BASE_SHA: '-not-a-sha' } },
      { name: 'QUEUE_HEAD_SHA', environment: { ...ENVIRONMENT, QUEUE_HEAD_SHA: 'abc' } },
    ];
    for (const { name, environment } of badEnvironments) {
      const outcome = await run(tableSources([], new Map()), environment);
      expect(outcome.code).toBe(EXIT_UNREADABLE);
      const text = outcome.lines.join('\n');
      expect(text).toContain(name);
      expect(text).not.toContain(TOKEN);
    }
  });

  it('[QV-13] prNumberOf reads the last (#n) suffix or a merge subject and nothing else', () => {
    expect(prNumberOf('title (#12)')).toBe(12);
    expect(prNumberOf('a (#5) b (#12)')).toBe(12);
    expect(prNumberOf('Merge pull request #7 from x/y')).toBe(7);
    expect(prNumberOf('fix #5 thing')).toBeUndefined();
    expect(prNumberOf('(#5) trailing')).toBeUndefined();
  });

  it('[QV-14] the requests go to the repository paths on the GitHub API origin with the token outside the URL', async () => {
    const seen: Recorded[] = [];
    const sources = tableSources(
      [subjectOf(PULL_A)],
      new Map([[PULL_A, { head: HEAD_A, statuses: [statusOf(SUCCESS)] }]]),
      seen,
    );
    await run(sources);
    expect(seen).toHaveLength(2);
    for (const request of seen) {
      expect(request.origin).toBe(GITHUB_API_ORIGIN);
      expect(request.path.startsWith(`/repos/${REPOSITORY}/`)).toBe(true);
      expect(request.path).not.toContain(TOKEN);
      expect(request.token).toBe(TOKEN);
    }
    const statusRequest = seen.find((request) => request.path.includes('/statuses'));
    expect(statusRequest?.path.endsWith('?per_page=100')).toBe(true);
  });

  it('[QV-15] a failing pull request first in a group is not hidden by a passing one', async () => {
    const subjects = [subjectOf(PULL_A), subjectOf(PULL_B)];
    const firstFails = new Map([
      [PULL_A, { head: HEAD_A, statuses: [] }],
      [PULL_B, { head: HEAD_B, statuses: [statusOf(SUCCESS)] }],
    ]);
    const outcome = await run(tableSources(subjects, firstFails));
    expect(outcome.code).toBe(EXIT_MISSING);
    expect(outcome.lines).toHaveLength(1);
    expect(outcome.lines[0]).toContain(`#${String(PULL_A)}`);
  });

  it('[QV-27] GITHUB_API_URL changes nothing, so every request still goes to the GitHub API origin', async () => {
    const environments: readonly Readonly<Record<string, string | undefined>>[] = [
      { ...ENVIRONMENT, GITHUB_API_URL: 'http://evil.example' },
      { ...ENVIRONMENT, GITHUB_API_URL: 'http://127.0.0.1:1' },
    ];
    for (const environment of environments) {
      const seen: Recorded[] = [];
      const sources = tableSources(
        [subjectOf(PULL_A)],
        new Map([[PULL_A, { head: HEAD_A, statuses: [statusOf(SUCCESS)] }]]),
        seen,
      );
      await run(sources, environment);
      for (const request of seen) {
        expect(request.origin).toBe(GITHUB_API_ORIGIN);
        expect(request.path).not.toContain('evil.example');
        expect(request.path).not.toContain('127.0.0.1');
      }
    }
  });

  it('[ACL-33] [regression] a getJson failure for the pull request or its statuses gives the verdict unreadable with the message', async () => {
    const pullFails = sourcesFor([subjectOf(PULL_A)], () =>
      err(new ScriptIoError({ message: 'GET the pull request: 404' })),
    );
    const first = await run(pullFails);
    expect(first.code).toBe(EXIT_UNREADABLE);
    expect(first.lines.join('\n')).toContain('GET the pull request: 404');
  });

  it('[QV-2184-1] [regression] a pull request read that rejects at the transport or answers an HTTP error is unreadable and names the pull request and cause', async () => {
    const pullPath = `/repos/${REPOSITORY}/pulls/${String(PULL_A)}`;
    for (const message of ['connection refused', 'HTTP 503']) {
      const sources = sourcesFor([subjectOf(PULL_A)], (path) =>
        path === pullPath ? err(new ScriptIoError({ message })) : ok([]),
      );
      const outcome = await run(sources);
      expect(outcome.code).toBe(EXIT_UNREADABLE);
      expect(outcome.lines).toStrictEqual([
        `queue-verdict: PR #${String(PULL_A)} cannot be read: ${message}`,
      ]);
    }
  });

  it('[QV-2184-2] [regression] a group with a missing verdict and an unreadable pull request is unreadable and reports each one', async () => {
    const subjects = [subjectOf(PULL_A), subjectOf(PULL_B)];
    const assignments: readonly {
      readonly missing: number;
      readonly unreadable: number;
      readonly head: string;
    }[] = [
      { missing: PULL_A, unreadable: PULL_B, head: HEAD_A },
      { missing: PULL_B, unreadable: PULL_A, head: HEAD_B },
    ];
    for (const assignment of assignments) {
      const sources = tableSources(
        subjects,
        new Map([[assignment.missing, { head: assignment.head, statuses: [] }]]),
      );
      const outcome = await run(sources);
      expect(outcome.code).toBe(EXIT_UNREADABLE);
      expect(outcome.lines).toHaveLength(2);
      const missing = outcome.lines.find((line) =>
        line.startsWith(`queue-verdict: PR #${String(assignment.missing)} `),
      );
      const unread = outcome.lines.find((line) =>
        line.startsWith(`queue-verdict: PR #${String(assignment.unreadable)} `),
      );
      expect(missing).toContain('found: none');
      expect(unread).toContain('cannot be read');
    }
  });

  const stoppedReads: readonly {
    readonly id: string;
    readonly what: string;
    readonly stopped: Answer;
    readonly sameObject: unknown;
  }[] = [
    {
      id: 'ACL-34',
      what: 'an aborted getJson',
      stopped: { kind: 'aborted', reason: ABORT_REASON },
      sameObject: ABORT_REASON,
    },
    {
      id: 'ACL-35',
      what: 'a defect of getJson',
      stopped: { kind: 'defect', defect: DEFECT },
      sameObject: DEFECT,
    },
  ];
  for (const { id, what, stopped, sameObject } of stoppedReads) {
    it(`[${id}] ${what} rejects with the same object and gives no verdict`, async () => {
      const reports: string[] = [];
      const headStops = sourcesFor([subjectOf(PULL_A)], () => stopped);
      await expect(main(ENVIRONMENT, headStops, (line) => reports.push(line))).rejects.toBe(
        sameObject,
      );
      const pullPath = `/pulls/${String(PULL_A)}`;
      const statusStops = sourcesFor([subjectOf(PULL_A)], (path) =>
        path.endsWith(pullPath) ? ok({ head: { sha: HEAD_A } }) : stopped,
      );
      await expect(main(ENVIRONMENT, statusStops, (line) => reports.push(line))).rejects.toBe(
        sameObject,
      );
      expect(reports).toEqual([]);
    });
  }
  const PULL_ENVIRONMENT: Readonly<Record<string, string | undefined>> = {
    GITHUB_REPOSITORY: REPOSITORY,
    GITHUB_TOKEN: TOKEN,
    QUEUE_BASE_SHA: '',
    QUEUE_HEAD_SHA: '',
    VERDICT_PR_NUMBER: String(PULL_A),
  };

  it('[QV-28] on a pull request the one pull request is judged without a queue range', async () => {
    const table = new Map([[PULL_A, { head: HEAD_A, statuses: [statusOf(SUCCESS)] }]]);
    const passed = await run(tableSources([], table), PULL_ENVIRONMENT);
    expect(passed.code).toBe(EXIT_PASS);
    expect(passed.lines).toHaveLength(1);
    expect(passed.lines[0]).toContain(`#${String(PULL_A)}`);
    const missing = await run(
      tableSources([], new Map([[PULL_A, { head: HEAD_A, statuses: [] }]])),
      PULL_ENVIRONMENT,
    );
    expect(missing.code).toBe(EXIT_MISSING);
    expect(missing.lines[0]).toContain('found: none');
  });

  it('[QV-29] on a pull request a malformed number is unreadable, and the queue shas are not needed', async () => {
    const table = new Map([[PULL_A, { head: HEAD_A, statuses: [statusOf(SUCCESS)] }]]);
    const bad = await run(tableSources([], table), {
      ...PULL_ENVIRONMENT,
      VERDICT_PR_NUMBER: '11a',
    });
    expect(bad.code).toBe(EXIT_UNREADABLE);
    expect(bad.lines).toStrictEqual(['queue-verdict: VERDICT_PR_NUMBER is missing or malformed']);
    const subjects = [subjectOf(PULL_B)];
    const judged = await run(tableSources(subjects, table), PULL_ENVIRONMENT);
    expect(judged.code).toBe(EXIT_PASS);
    expect(judged.lines[0]).toContain(`#${String(PULL_A)}`);
  });
});
