import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { SyncResult } from '@better-effect/kernel';
import {
  dependsOn,
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  LINE_PREFIX,
  parseOptions,
  planLinks,
  run,
  SHOWN_LINKS,
  USAGE,
} from '../../../packages/tools/dependencies-migration/src/index.ts';
import type { Ports } from '../../../packages/tools/dependencies-migration/src/index.ts';

type Reply = SyncResult<string, Error>;

interface Setup {
  readonly issues?: readonly { readonly number: number; readonly body: string }[];
  readonly linked?: Readonly<Record<number, readonly number[]>>;
  readonly postReplies?: readonly Reply[];
  readonly listFails?: boolean;
  readonly idFails?: boolean;
}

interface Fake {
  readonly ports: Ports;
  readonly calls: readonly (readonly string[])[];
  readonly pauses: readonly number[];
  readonly posts: readonly string[];
}

const PATH_PATTERN = /repos\/[^/]+\/[^/]+\/issues(?:\/(\d+))?/u;

function listReply(setup: Setup): Reply {
  if (setup.listFails === true) return err(new Error('HTTP 502'));
  const rows = setup.issues ?? [];
  return ok(rows.map((row) => JSON.stringify({ number: row.number, body: row.body })).join('\n'));
}

function idReply(setup: Setup, number: number): Reply {
  if (number === 0) return err(new Error('unexpected call'));
  return setup.idFails === true ? err(new Error('HTTP 404')) : ok(`${String(number)}00`);
}

function readReply(setup: Setup, path: string, number: number): Reply {
  if (path.includes('/dependencies/blocked_by?')) {
    return ok((setup.linked?.[number] ?? []).join('\n'));
  }
  if (path.includes('/issues?state=open')) return listReply(setup);
  return idReply(setup, number);
}

function fake(setup: Setup): Fake {
  const calls: (readonly string[])[] = [];
  const pauses: number[] = [];
  const posts: string[] = [];
  const replies = [...(setup.postReplies ?? [])];
  const gh = (args: readonly string[]): Reply => {
    calls.push(args);
    const path = args.find((arg) => arg.startsWith('repos/')) ?? '';
    const number = Number(PATH_PATTERN.exec(path)?.[1] ?? 0);
    if (!args.includes('POST')) return readReply(setup, path, number);
    posts.push(`${path} ${args.find((arg) => arg.startsWith('issue_id=')) ?? ''}`);
    return replies.shift() ?? ok(String(number));
  };
  return { ports: { gh, pause: (seconds) => pauses.push(seconds) }, calls, pauses, posts };
}

const TWO_LINKS: Setup = {
  issues: [
    { number: 1, body: '**Depends on:** #2' },
    { number: 5, body: '**Depends on:** #2' },
    { number: 7, body: 'No dependencies here.' },
  ],
};

describe('dependencies migration', () => {
  it('[DM-01] reads every issue on a Depends on line up to the next bold label, and ignores the words in prose', () => {
    const body = [
      'This issue now **depends on #1771** for its conversion.',
      '**Depends on:** #2835 (cache inputs) · #2934 (cli tests) · #1771 · **Blocks:** #945, #941',
      '- Depends on: #12',
    ].join('\n');
    expect(dependsOn(body)).toStrictEqual([2835, 2934, 1771, 12]);
    expect(dependsOn('')).toStrictEqual([]);
  });

  it('[DM-02] plans one link for each blocker that GitHub does not hold yet, and none to the issue itself', () => {
    const issues = [
      { number: 1, body: '**Depends on:** #2, #3, #1' },
      { number: 4, body: 'No dependencies here.' },
      { number: 5, body: '**Depends on:** #2' },
    ];
    const existing = new Map([[1, new Set([3])]]);
    const plan = planLinks(issues, (issue) => existing.get(issue) ?? new Set());
    expect(plan).toStrictEqual({
      issuesWithLines: 2,
      existing: 1,
      links: [
        { issue: 1, blocker: 2 },
        { issue: 5, blocker: 2 },
      ],
    });
  });

  it('[DM-03] takes --dry-run and --repo, and shows usage for any other argument', () => {
    expect(parseOptions([])).toStrictEqual({ dryRun: false, repository: 'better-effect/effect' });
    expect(parseOptions(['--dry-run', '--repo', 'org/repo'])).toStrictEqual({
      dryRun: true,
      repository: 'org/repo',
    });
    expect(parseOptions(['--repo'])).toBeUndefined();
    expect(run(['--force'])).toStrictEqual({ code: EXIT_USAGE, lines: [USAGE] });
  });

  it('[DM-04] a dry run reports the planned links and sends no write to GitHub', () => {
    const tracker = fake(TWO_LINKS);
    const outcome = run(['--dry-run'], tracker.ports);
    expect(outcome.code).toBe(EXIT_PASS);
    expect(outcome.lines).toStrictEqual([
      `${LINE_PREFIX} open issues 3, with a Depends on line 2`,
      `${LINE_PREFIX} links already on GitHub 0, links to add 2`,
      '  #1 blocked by #2',
      '  #5 blocked by #2',
    ]);
    expect(tracker.posts).toStrictEqual([]);
    expect(tracker.pauses).toStrictEqual([]);
  });

  it('[DM-05] a dry run shows at most the first links of a long plan and counts all of them', () => {
    const many = Array.from({ length: SHOWN_LINKS + 5 }, (_, index) => ({
      number: index + 1,
      body: '**Depends on:** #900',
    }));
    const outcome = run(['--dry-run'], fake({ issues: many }).ports);
    expect(outcome.lines).toHaveLength(2 + SHOWN_LINKS);
    expect(outcome.lines[1]).toBe(
      `${LINE_PREFIX} links already on GitHub 0, links to add ${String(SHOWN_LINKS + 5)}`,
    );
  });

  it('[DM-06] a live run posts each missing link once, waits one second after each, and edits no issue body', () => {
    const tracker = fake({ ...TWO_LINKS, linked: { 5: [2] } });
    const outcome = run([], tracker.ports);
    expect(outcome.code).toBe(EXIT_PASS);
    expect(outcome.lines).toContain(`${LINE_PREFIX} created 1, failed 0`);
    expect(tracker.posts).toStrictEqual([
      'repos/better-effect/effect/issues/1/dependencies/blocked_by issue_id=200',
    ]);
    expect(tracker.pauses).toStrictEqual([1]);
    const writes = tracker.calls.filter((args) => args.includes('-X') || args.includes('edit'));
    expect(writes).toHaveLength(1);
    expect(tracker.calls.flat().some((arg) => arg.includes('body='))).toBe(false);
  });

  it('[DM-07] a live run reads the id of a blocker once and uses it for every issue that it blocks', () => {
    const tracker = fake(TWO_LINKS);
    const outcome = run(['--repo', 'org/repo'], tracker.ports);
    expect(outcome.code).toBe(EXIT_PASS);
    expect(tracker.posts).toStrictEqual([
      'repos/org/repo/issues/1/dependencies/blocked_by issue_id=200',
      'repos/org/repo/issues/5/dependencies/blocked_by issue_id=200',
    ]);
    const lookups = tracker.calls.filter((args) => args.includes('repos/org/repo/issues/2'));
    expect(lookups).toHaveLength(1);
    expect(tracker.pauses).toStrictEqual([1, 1]);
  });

  it('[DM-08] a live run pauses 60 seconds on a rate limit and posts the same link again', () => {
    const tracker = fake({
      ...TWO_LINKS,
      issues: [{ number: 1, body: '**Depends on:** #2' }],
      postReplies: [err(new Error('API rate limit exceeded')), ok('1')],
    });
    const outcome = run([], tracker.ports);
    expect(outcome.code).toBe(EXIT_PASS);
    expect(outcome.lines).toContain(`${LINE_PREFIX} created 1, failed 0`);
    expect(tracker.posts).toHaveLength(2);
    expect(tracker.pauses).toStrictEqual([60, 1]);
  });

  it('[DM-09] a live run stops after three posts of a link that keeps hitting the rate limit, and fails', () => {
    const limited = err(new Error('API rate limit exceeded'));
    const tracker = fake({
      issues: [{ number: 1, body: '**Depends on:** #2' }],
      postReplies: [limited, limited, limited, limited],
    });
    const outcome = run([], tracker.ports);
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(tracker.posts).toHaveLength(3);
    expect(tracker.pauses.every((seconds) => seconds === 60)).toBe(true);
    expect(outcome.lines).toContain(`${LINE_PREFIX} created 0, failed 1`);
    expect(outcome.lines.some((line) => line.includes('#1 blocked by #2'))).toBe(true);
  });

  it('[DM-10] a live run does not post again after another error, reports it, and goes on with the next link', () => {
    const tracker = fake({ ...TWO_LINKS, postReplies: [err(new Error('HTTP 422'))] });
    const outcome = run([], tracker.ports);
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(tracker.posts).toHaveLength(2);
    expect(tracker.pauses).toStrictEqual([1]);
    expect(outcome.lines).toContain(`${LINE_PREFIX} created 1, failed 1`);
    expect(outcome.lines).toContain('  #1 blocked by #2: HTTP 422');
  });

  it('[DM-11] a live run reports a blocker whose id GitHub does not give, and posts nothing for it', () => {
    const tracker = fake({ ...TWO_LINKS, idFails: true });
    const outcome = run([], tracker.ports);
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(tracker.posts).toStrictEqual([]);
    expect(outcome.lines).toContain(`${LINE_PREFIX} created 0, failed 2`);
  });

  it('[DM-12] a run with every link on GitHub already posts nothing and passes', () => {
    const tracker = fake({ ...TWO_LINKS, linked: { 1: [2], 5: [2] } });
    const outcome = run([], tracker.ports);
    expect(outcome.code).toBe(EXIT_PASS);
    expect(outcome.lines).toContain(`${LINE_PREFIX} links already on GitHub 2, links to add 0`);
    expect(tracker.posts).toStrictEqual([]);
  });

  it('[DM-13] a run that cannot list the open issues fails with the reason and changes nothing', () => {
    const tracker = fake({ listFails: true });
    const outcome = run([], tracker.ports);
    expect(outcome.code).toBe(EXIT_FAILURE);
    expect(outcome.lines).toStrictEqual([`${LINE_PREFIX} HTTP 502`]);
    expect(tracker.posts).toStrictEqual([]);
  });
});
