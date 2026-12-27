import { op, panic, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import type { GitError, ResultEffect, StateError } from '@better-effect/zf-model';
import {
  SAMPLE_ISSUE,
  SAMPLE_MAIN_CLONE,
  SAMPLE_RUN,
  SAMPLE_RUN_DIR,
  SAMPLE_SHA,
} from '@better-effect/zf-testkit';
import { finishRun } from '../src/finish.ts';
import type { FinishDeps, FinishRequest, FinishResult } from '../src/finish-types.ts';
import { tailKey } from '../src/finish-tail.ts';
import { recoverTails } from '../src/tail-recover.ts';
import {
  finishBench,
  PLAN_BASE_TOOL,
  prepareFiles,
  WORKTREE,
} from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';
import { KEPT_LOG_CHARS } from '../src/wip-end.ts';
import type { ShaPush } from '@better-effect/zf-ports';
import { keptText, publicText } from '../src/public-text.ts';
import { WIP_HURRY_MS, WIP_LIMIT_MS } from '../src/wip-push.ts';

const BRANCH = `wip/${String(SAMPLE_ISSUE)}`;
const TARGET = `issue-${String(SAMPLE_ISSUE)}`;
const HEAD = 'd'.repeat(40);
const OLD = 'c'.repeat(40);
const JOIN = '1'.repeat(40);
const END = '2'.repeat(40);
const FOLDER = `.wip/${SAMPLE_RUN.replaceAll(/[/@]/gu, '-')}`;
const RUNS_ROOT = SAMPLE_RUN_DIR.slice(0, -SAMPLE_RUN.length - 1);
const GATE_LOG = `${SAMPLE_RUN_DIR}/logs/gate-0-preflight.log`;
const LONG = 'a'.repeat(36);
const TOKEN = `ghp_${LONG}`;
const PLACES = { mainClone: '/home/octo/repo', env: { HOME: '/home/octo' } };
const HOSTILE_CHARS = 2_000_000;
const MASK_MS = 5000;
const HOSTILE_TEST_MS = 120_000;
const HUNG_MS = 3_600_000;
const PLAN_TEXT = '# the plan\nBase: 7566a135\n';
const PLAN_BODIES = {
  'bodies/0.md': 'PLAN READY round=1 planner=claude model=claude-sonnet-5-5',
  'bodies/1.md': PLAN_TEXT,
};
const PLAN_EFFECTS: readonly ResultEffect[] = [
  { kind: 'edit-issue-body', bodyFile: 'bodies/1.md' },
  { kind: 'comment', on: 'issue', marker: 'plan-ready', bodyFile: 'bodies/0.md' },
  { kind: 'swap-state-label', from: 'plan', to: 'plan-review', row: 'plan-handoff' },
];

function rangeOf(include: string, ...exclude: readonly string[]): string {
  return `${SAMPLE_MAIN_CLONE}|${include}|${exclude.join(',')}|false`;
}

const STALE = { [rangeOf(HEAD, SAMPLE_SHA, SAMPLE_SHA, SAMPLE_SHA)]: [HEAD] };
const OWN = { [rangeOf(HEAD, SAMPLE_SHA, SAMPLE_SHA)]: [HEAD] };

function gitOf(patch: NonNullable<FinishSeed['git']> = {}): NonNullable<FinishSeed['git']> {
  return { heads: { [WORKTREE]: HEAD }, commitLists: OWN, ...patch };
}

function remoteWith(tip: string): Readonly<Record<string, string>> {
  return {
    [TARGET]: SAMPLE_SHA,
    main: SAMPLE_SHA,
    [BRANCH]: tip,
    [`origin/${BRANCH}`]: SAMPLE_SHA,
  };
}

function planSeed(patch: FinishSeed = {}): FinishSeed {
  return {
    state: 'plan',
    effects: PLAN_EFFECTS,
    result: { outcome: 'handed-off', releaseReason: 'handoff' },
    rules: [
      {
        match: ['node', '--conditions=@better-effect/source', PLAN_BASE_TOOL],
        output: { code: 1, stdout: 'plan-base-check: 1 listed file changed' },
      },
    ],
    git: gitOf(),
    ...patch,
  };
}

const DONE_SEED: FinishSeed = {
  state: 'plan',
  effects: [],
  result: { outcome: 'completed', releaseReason: 'done' },
  git: gitOf({ kept: [END] }),
};

interface Rig {
  readonly bench: FinishBench;
  readonly deps: FinishDeps;
}

async function rigOf(
  seed: FinishSeed,
  patch: Partial<FinishDeps> = { wip: { faults: new Map(), spent: new Map() } },
): Promise<Rig> {
  const bench = finishBench(seed);
  await prepareFiles(bench, seed, PLAN_BODIES);
  return { bench, deps: { ...bench.deps, ...patch } };
}

async function finish(rig: Rig, request: Partial<FinishRequest> = {}): Promise<FinishResult> {
  const ended = await run(
    finishRun(rig.deps, {
      slot: rig.bench.input.slot,
      from: 'result',
      stopping: 'none',
      ...request,
    }),
  );
  return ended.kind === 'ok' ? ended.value : { kind: 'wait', why: ended.kind };
}

function traceOf({ bench }: Rig): string {
  const bodies = bench.tracker.commentsOf(SAMPLE_ISSUE).map((comment) => comment.body);
  return bodies.filter((body) => body.startsWith('TRACE')).join('\n---\n');
}

function wipPushes({ bench }: Rig): readonly string[] {
  return bench.git.shaPushes.flatMap((push) => (push.branch === BRANCH ? [push.sha] : []));
}

function keptAsks({ bench }: Rig): readonly unknown[] {
  return bench.git.calls.filter((call) => call.method === 'keptCommit').map((call) => call.args[0]);
}

function endAsk(rig: Rig): string {
  return JSON.stringify(keptAsks(rig).at(-1) ?? {});
}

describe('work in progress of a run: unit tests generated from this BDD description: Given a run with a commit in its worktree and the key wipPush on, When a turn ends, Then the head goes to wip/<issue> before a gate runs and also when no gate runs or a gate refuses (WIPR-01, WIPR-02), a branch that the head does not descend from is joined with a merge that keeps the tree of the run (WIPR-03), a branch that moved is read again (WIPR-04), a head with no new commit is not pushed (WIPR-05); When the run ends, Then one commit holds the trace, the result and the gate output and the TRACE names the branch and the sha (WIPR-06), a plan run with no hand-off leaves its draft (WIPR-07), a failed push stops nothing and the trace names it (WIPR-08, WIPR-09), the pushes change no label and open no PR (WIPR-10), the detached tail and the recovery after a crash keep one commit (WIPR-11, WIPR-12), the kept text has no token and no home path (WIPR-13), also for a token after a JSON escape (WIPR-15), after a colour code (WIPR-16) and across the cut of a long log (WIPR-17), the reason of a failed push is masked too (WIPR-18), a push that landed with no tracking ref counts as pushed (WIPR-19); When another run holds the claim, Then the work still goes to the branch and nothing else is pushed (WIPR-20); When the remote hangs, Then all pushes of one finish share one time limit, also on a stop, and the next finish has its own (WIPR-21, WIPR-22); When a text is long and hostile, Then the mask takes a time that grows with its length only and throws nothing (WIPR-23, WIPR-24); When a file is over its cap, Then it is cut at a space or a quote before the mask (WIPR-25); When a file cannot be masked, Then it is left out, the trace names it and the run goes on (WIPR-26, WIPR-27); and with the key off there is no call for the branch and the TRACE is whole (WIPR-14)', () => {
  it('[WIPR-01] a turn that ends before any gate runs pushes the head of the run (valid)', async () => {
    const rig = await rigOf({ ...DONE_SEED, resultText: 'not json' });
    expect(await finish(rig)).toMatchObject({ kind: 'follow-up' });
    expect(wipPushes(rig)).toStrictEqual([HEAD]);
    expect(keptAsks(rig)).toStrictEqual([]);
    expect(rig.bench.log.events).toContainEqual(
      expect.objectContaining({
        event: 'wip-pushed',
        detail: { runId: SAMPLE_RUN, branch: BRANCH, sha: HEAD },
      }),
    );
  });

  it('[WIPR-02] a turn whose gate refuses has pushed the head, and only to the wip branch (valid)', async () => {
    const rig = await rigOf(planSeed());
    expect(await finish(rig)).toMatchObject({ kind: 'follow-up' });
    expect(rig.bench.followUps).toHaveLength(1);
    expect(rig.bench.git.shaPushes).toStrictEqual([{ sha: HEAD, branch: BRANCH }]);
  });

  it('[WIPR-03] a branch with other work is joined by a merge with the tree of the run, and the merge is pushed (valid)', async () => {
    const lists = { ...STALE, [rangeOf(OLD, HEAD)]: [OLD], [rangeOf(HEAD, OLD)]: [HEAD] };
    const git = gitOf({ remote: remoteWith(OLD), commitLists: lists, kept: [JOIN] });
    const rig = await rigOf({ ...DONE_SEED, git, resultText: 'not json' });
    await finish(rig);
    expect(keptAsks(rig)).toStrictEqual([
      {
        tree: HEAD,
        parents: [OLD, HEAD],
        files: [],
        message: `chore(wip): join the work of run ${SAMPLE_RUN}`,
      },
    ]);
    expect(wipPushes(rig)).toStrictEqual([JOIN]);
  });

  it('[WIPR-04] a branch that moved between the read and the push is read again, and a head that the branch holds is not pushed (exceptional)', async () => {
    const rig = await rigOf({ ...DONE_SEED, resultText: 'not json' });
    rig.bench.git.failNext('pushSha', '', 'remote-moved');
    await finish(rig);
    expect(wipPushes(rig)).toStrictEqual([HEAD]);
    const lists = { ...STALE, [rangeOf(OLD, HEAD)]: [OLD] };
    const git = gitOf({ remote: remoteWith(OLD), commitLists: lists });
    const held = await rigOf({ ...DONE_SEED, git, resultText: 'not json' });
    await finish(held);
    expect(wipPushes(held)).toStrictEqual([]);
  });

  it('[WIPR-05] a head with no commit of its own starts no network call for the branch (invalid)', async () => {
    const git = gitOf({ commitLists: {} });
    const rig = await rigOf({ ...DONE_SEED, git, resultText: 'not json' });
    await finish(rig);
    expect(rig.bench.git.calls.filter((call) => call.args.includes(BRANCH))).toStrictEqual([]);
    expect(wipPushes(rig)).toStrictEqual([]);
  });

  it('[WIPR-06] the end commit holds the trace, the result and the gate output, and the TRACE has its first line, the branch and the sha (valid)', async () => {
    const texts = {
      [`${SAMPLE_RUN_DIR}/logs/gate-0-preflight.log`]: 'the gate output',
      [`${SAMPLE_RUN_DIR}/logs/other.log`]: 'not a gate',
    };
    const rig = await rigOf({ ...DONE_SEED, texts });
    expect(await finish(rig)).toMatchObject({ kind: 'finished' });
    expect(wipPushes(rig)).toStrictEqual([HEAD, END]);
    expect(keptAsks(rig)).toMatchObject([
      {
        tree: HEAD,
        parents: [HEAD],
        files: [
          { path: `${FOLDER}/trace.md` },
          { path: `${FOLDER}/result.json` },
          { path: `${FOLDER}/logs/gate-0-preflight.log`, text: 'the gate output' },
        ],
        message: `chore(wip): keep the data of run ${SAMPLE_RUN}`,
      },
    ]);
    expect(endAsk(rig)).toContain('self-check: clean');
    expect(endAsk(rig)).toContain('releaseReason');
    const [first, ...rest] = traceOf(rig).split('\n');
    expect(first).toContain(`run=${SAMPLE_RUN}`);
    expect(rest).toStrictEqual([`wip: branch=${BRANCH} sha=${END} folder=${FOLDER}`]);
  });

  it('[WIPR-07] a plan run that ends with no hand-off keeps its draft, and one that hands off keeps none (valid, invalid)', async () => {
    const failed = await rigOf(planSeed());
    await finish(failed);
    await finish(failed, { from: 'release', outcome: 'failed', cause: 'gate-refused' });
    expect(endAsk(failed)).toContain(
      JSON.stringify({ path: `${FOLDER}/plan-draft.md`, text: PLAN_TEXT }),
    );
    expect(traceOf(failed)).not.toContain('# the plan');
    const handed = await rigOf(planSeed({ rules: [] }));
    expect(await finish(handed)).toMatchObject({ kind: 'finished' });
    expect(endAsk(handed)).toContain('trace.md');
    expect(endAsk(handed)).not.toContain('plan-draft.md');
  });

  it('[WIPR-08] pushes that fail leave the run as it is, and the whole trace names the failure (exceptional)', async () => {
    const rig = await rigOf(DONE_SEED);
    const git = {
      ...rig.deps.git,
      remoteHead: (branch: string) => {
        if (branch === BRANCH) rig.bench.git.failNext('remoteHead', '', 'no network');
        return rig.deps.git.remoteHead(branch);
      },
    };
    const end = await finish({ ...rig, deps: { ...rig.deps, git } });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'completed' } });
    expect(wipPushes(rig)).toStrictEqual([]);
    expect(traceOf(rig)).toContain('self-check: clean');
    expect(traceOf(rig)).toContain('wip push failed: no network');
    expect(rig.bench.log.events.map((event) => event.event)).toContain('wip-push-failed');
  });

  it('[WIPR-09] a work push that fails before an end commit that lands is named in the short trace and in the commit (exceptional)', async () => {
    const rig = await rigOf(DONE_SEED);
    const git = {
      ...rig.deps.git,
      head: (cwd: string) => {
        rig.bench.git.failNext('head', '', 'no head');
        return rig.deps.git.head(cwd);
      },
    };
    await finish({ ...rig, deps: { ...rig.deps, git } });
    expect(traceOf(rig)).toContain(`sha=${END}`);
    expect(traceOf(rig)).toContain('wip push failed: no head');
    expect(endAsk(rig)).toContain('wip push failed: no head');
    expect(endAsk(rig)).toContain('"parents":["origin/main"]');
  });

  it('[WIPR-10] the pushes leave the labels and the PRs of the item as they are (invalid)', async () => {
    const rig = await rigOf(planSeed());
    const before = rig.bench.tracker.labelsOf(SAMPLE_ISSUE);
    await finish(rig);
    expect(rig.bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(before);
    const writes = ['createPull', 'addLabel', 'removeLabel', 'markReady', 'postComment'];
    expect(rig.bench.tracker.calls.filter((call) => writes.includes(call.method))).toStrictEqual(
      [],
    );
  });

  it('[WIPR-11] the detached tail makes the commit, and a usage that comes later keeps the short trace (valid)', async () => {
    const rig = await rigOf(DONE_SEED, {
      wip: { faults: new Map(), spent: new Map() },
      detachTail: true,
    });
    await finish(rig);
    expect(wipPushes(rig)).toStrictEqual([HEAD]);
    const tail = rig.bench.later.find((entry) => entry.key === tailKey(SAMPLE_RUN));
    expect((await run(tail?.work ?? idle())).kind).toBe('ok');
    expect(wipPushes(rig)).toStrictEqual([HEAD, END]);
    expect(traceOf(rig).split('\n')).toHaveLength(2);
  });

  it('[WIPR-12] a tail that a crash left behind makes the commit once and posts the short trace (exceptional)', async () => {
    const rig = await rigOf(DONE_SEED, {
      wip: { faults: new Map(), spent: new Map() },
      detachTail: true,
    });
    await run(rig.bench.files.runs.write(SAMPLE_RUN_DIR, 'run-id', `${SAMPLE_RUN}\n`));
    await finish(rig);
    const works: Op<void, StateError>[] = [];
    const ask = {
      roots: [RUNS_ROOT],
      live: () => new Set<string>(),
      has: () => false,
      start: (_: string, work: Op<void, StateError>) => {
        works.push(work);
      },
    };
    rig.bench.tracker.failNext('postComment', 'outage');
    await run(recoverTails(rig.deps, ask));
    for (const work of works.splice(0)) await run(work);
    await run(rig.bench.files.runs.rename(SAMPLE_RUN_DIR, 'tail-done.json', 'tail.json'));
    await run(recoverTails(rig.deps, ask));
    for (const work of works.splice(0)) await run(work);
    expect(keptAsks(rig)).toHaveLength(1);
    expect(traceOf(rig)).toContain(`wip: branch=${BRANCH} sha=${END}`);
  });

  it('[WIPR-13] the kept text has no token, no home path and no path of the clone (invalid)', () => {
    expect(publicText(PLACES, `/home/octo/repo/a /home/octo/b ${TOKEN}`)).toBe(
      '<clone>/a ~/b [token]',
    );
    expect(publicText({ ...PLACES, env: {} }, '/home/octo/b')).toBe('/home/octo/b');
  });

  it('[WIPR-14] with the key off the branch is never named to git and the TRACE is whole (invalid)', async () => {
    const rig = await rigOf(DONE_SEED, {});
    await finish(rig);
    expect(rig.bench.git.calls.filter((call) => call.args.includes(BRANCH))).toStrictEqual([]);
    expect(keptAsks(rig)).toStrictEqual([]);
    expect(rig.bench.git.shaPushes).toStrictEqual([]);
    expect(traceOf(rig)).toContain('self-check: clean');
    expect(traceOf(rig)).not.toContain('wip');
  });

  it('[WIPR-15] a token after an escape of the JSON text of the result is masked in the end commit (invalid)', async () => {
    const summary = `token:\n${TOKEN}\t${TOKEN} KEY_${TOKEN}`;
    const rig = await rigOf({ ...DONE_SEED, result: { ...DONE_SEED.result, summary } });
    await finish(rig);
    expect(endAsk(rig)).toContain('[token]');
    expect(endAsk(rig)).not.toContain('ghp_');
    const kinds = [TOKEN, `github_pat_${LONG}`, `sk-ant-${LONG}`, `eyJ${LONG}.${LONG}.${LONG}`];
    for (const kind of kinds) {
      expect(publicText(PLACES, JSON.stringify(`a\n${kind}`))).toBe(String.raw`"a\n[token]"`);
    }
    const plain = `task-${LONG} height_of_${LONG}`;
    expect(publicText(PLACES, plain)).toBe(plain);
  });

  it('[WIPR-16] a token after a colour code of a gate log is masked in the end commit (invalid)', async () => {
    const texts = { [GATE_LOG]: `\u001B[32m${TOKEN}\u001B[0m` };
    const rig = await rigOf({ ...DONE_SEED, texts });
    await finish(rig);
    expect(endAsk(rig)).toContain('[32m[token]');
    expect(endAsk(rig)).not.toContain('ghp_');
  });

  it('[WIPR-17] a token across the cut of a long gate log leaves no part of it (invalid)', async () => {
    const texts = { [GATE_LOG]: `${TOKEN}${' '.repeat(KEPT_LOG_CHARS - 20)}` };
    const rig = await rigOf({ ...DONE_SEED, texts });
    await finish(rig);
    expect(endAsk(rig)).toContain('gate-0-preflight.log');
    expect(endAsk(rig)).not.toContain('aaaa');
  });

  it('[WIPR-18] the reason of a failed push has no token and no path of the clone in the public trace, also across its cut (exceptional)', async () => {
    const rig = await rigOf(DONE_SEED);
    const why = `cannot lock ${SAMPLE_MAIN_CLONE}/.git ${TOKEN} ${'x '.repeat(100)}${TOKEN}`;
    const deps = withRemote(rig, () => {
      rig.bench.git.failNext('remoteHead', '', why);
    });
    await finish({ ...rig, deps });
    expect(traceOf(rig)).toContain('wip push failed: cannot lock <clone>/.git [token]');
    expect(traceOf(rig)).not.toContain('ghp_');
  });

  it('[WIPR-19] a push that landed but could not write the tracking ref counts as pushed (exceptional)', async () => {
    const rig = await rigOf(DONE_SEED);
    const git = {
      ...rig.deps.git,
      pushSha: (input: ShaPush) => {
        rig.bench.git.failNext('pushSha', '', 'push-tracking-failed');
        return rig.deps.git.pushSha(input);
      },
    };
    await finish({ ...rig, deps: { ...rig.deps, git } });
    expect(traceOf(rig)).toContain(`sha=${END}`);
    expect(traceOf(rig)).not.toContain('wip push failed');
    const events = rig.bench.log.events.map((event) => event.event);
    expect(events).toContain('wip-pushed');
    expect(events).not.toContain('wip-push-failed');
  });

  it('[WIPR-20] a run that lost its claim still appends its work and its data to the wip branch, and pushes nothing else (exceptional)', async () => {
    const rig = await rigOf({ ...DONE_SEED, noClaim: true });
    const before = rig.bench.tracker.labelsOf(SAMPLE_ISSUE);
    const end = await finish(rig);
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'ownership-lost' } });
    expect(rig.bench.git.shaPushes).toStrictEqual([
      { sha: HEAD, branch: BRANCH },
      { sha: END, branch: BRANCH },
    ]);
    expect(rig.bench.tracker.labelsOf(SAMPLE_ISSUE)).toStrictEqual(before);
  });

  it('[WIPR-21] a remote that hangs costs one time limit for all pushes of a finish, and the next finish has a new one (exceptional)', async () => {
    const rig = await rigOf(DONE_SEED);
    expect(await hungMs(rig, {})).toBe(WIP_LIMIT_MS);
    expect(traceOf(rig)).toContain('wip push failed: the time limit of the wip pushes is used up');
    const twice = await rigOf({ ...DONE_SEED, resultText: 'not json' });
    expect(await hungMs(twice, {})).toBe(WIP_LIMIT_MS);
    expect(await hungMs(twice, {})).toBe(WIP_LIMIT_MS);
  });

  it('[WIPR-22] on a stop now a remote that hangs costs the short limit once (exceptional)', async () => {
    const rig = await rigOf({ ...DONE_SEED, stoppedFlag: true });
    const request = { from: 'release', outcome: 'stopped' } as const;
    expect(await hungMs(rig, request)).toBe(WIP_HURRY_MS);
  });

  it(
    '[WIPR-23] the mask of 2 MB of base64url JSON, of repeated token starts and of many tokens stays fast (exceptional)',
    () => {
      const rows = Array.from({ length: 30_000 }, (_, id) => ({ id, name: `file-${String(id)}` }));
      const list = JSON.stringify(rows.map((row) => ({ ...row, path: 'src/a.ts' })));
      const encoded = Buffer.from(list).toString('base64url');
      expect(encoded.length).toBeGreaterThan(HOSTILE_CHARS);
      expect(maskMs(encoded)).toBeLessThan(MASK_MS);
      for (const start of ['eyJ', 'ghp_', 'sk-', 'sk-ant-', 'github_pat_', `${TOKEN} `]) {
        const text = start.repeat(Math.ceil(HOSTILE_CHARS / start.length));
        expect(maskMs(text)).toBeLessThan(MASK_MS);
      }
    },
    HOSTILE_TEST_MS,
  );

  it(
    '[WIPR-24] one unbroken token of 8 MB is masked whole and throws nothing (exceptional)',
    () => {
      for (const start of ['ghp_', 'github_pat_', 'sk-', 'sk-ant-', 'eyJ']) {
        const text = `a ${start}${'b'.repeat(8_000_000)} c`;
        expect(publicText(PLACES, text)).toBe('a [token] c');
      }
    },
    HOSTILE_TEST_MS,
  );

  it('[WIPR-25] a text over its cap is cut at the first space or quote of its last part, and one with neither is not kept (valid, invalid)', async () => {
    expect(await kept(`${TOKEN} the end`, 20)).toBe(' the end');
    expect(await kept(`"/home/octo/repo/a","b"`, 10)).toBe('","b"');
    expect(await kept(TOKEN, 20)).toBe('[not kept: no place to cut]\n');
    expect(await kept('whole text', 10)).toBe('whole text');
  });

  it('[WIPR-26] a gate log whose mask throws is left out, the short trace names it and the run ends as it would (exceptional)', async () => {
    const other = `${SAMPLE_RUN_DIR}/logs/gate-1-lint.log`;
    const rig = await rigOf({ ...DONE_SEED, texts: { [GATE_LOG]: 'bad', [other]: 'good' } });
    const end = await finish({ ...rig, deps: failingMask(rig, 'gate-0-preflight.log') });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'completed' } });
    const line = 'wip file not kept: logs/gate-0-preflight.log (the mask failed)';
    expect(traceOf(rig).split('\n').slice(1)).toStrictEqual([
      `wip: branch=${BRANCH} sha=${END} folder=${FOLDER}`,
      line,
    ]);
    expect(endAsk(rig)).toContain(line);
    expect(endAsk(rig)).not.toContain(`${FOLDER}/logs/gate-0-preflight.log`);
    expect(endAsk(rig)).toContain(`${FOLDER}/logs/gate-1-lint.log`);
  });

  it('[WIPR-27] when no text can be masked the run ends as it would and the trace stays whole on the item (exceptional)', async () => {
    const rig = await rigOf(DONE_SEED);
    const env = {
      get HOME(): string {
        return panic(new RangeError('no mask'));
      },
    };
    const end = await finish({ ...rig, deps: { ...rig.deps, env } });
    expect(end).toMatchObject({ kind: 'finished', summary: { outcome: 'completed' } });
    expect(keptAsks(rig)).toMatchObject([{ files: [] }]);
    expect(traceOf(rig)).toContain('self-check: clean');
    expect(traceOf(rig)).toContain('wip file not kept: trace.md (the mask failed)');
  });
});

async function kept(text: string, max: number): Promise<string | undefined> {
  const done = await run(keptText(PLACES, text, max));
  return done.kind === 'ok' ? done.value : undefined;
}

function maskMs(text: string): number {
  const from = performance.now();
  publicText(PLACES, text);
  return performance.now() - from;
}

function failingMask(rig: Rig, file: string): FinishDeps {
  const armed = { now: false };
  const env = {
    get HOME(): string {
      if (!armed.now) return '/home/octo';
      armed.now = false;
      return panic(new RangeError('no mask'));
    },
  };
  const readSafe: FinishDeps['files']['readSafe'] = (dir, name, max) => {
    armed.now = name === file;
    return rig.deps.files.readSafe(dir, name, max);
  };
  return { ...rig.deps, env, files: { ...rig.deps.files, readSafe } };
}

function withRemote(rig: Rig, before: () => void): FinishDeps {
  const remoteHead = (branch: string) => {
    if (branch === BRANCH) before();
    return rig.deps.git.remoteHead(branch);
  };
  return { ...rig.deps, git: { ...rig.deps.git, remoteHead } };
}

async function hungMs(rig: Rig, request: Partial<FinishRequest>): Promise<number> {
  const { clock } = rig.bench;
  const remoteHead = (branch: string) =>
    op<{ errors: GitError }>('hung-remote-head')(async (ctx) => {
      if (branch === BRANCH) await ctx.sleep(HUNG_MS);
      return ctx.use(rig.deps.git.remoteHead(branch));
    });
  const deps = { ...rig.deps, git: { ...rig.deps.git, remoteHead } };
  const from = clock.now();
  const ask = { slot: rig.bench.input.slot, from: 'result', stopping: 'none', ...request } as const;
  const ended = { done: false };
  const work = run(finishRun(deps, ask), {}, { clock }).finally(() => {
    ended.done = true;
  });
  while (!ended.done) await clock.advance(Math.max(0, (clock.pending()[0] ?? from) - clock.now()));
  expect((await work).kind).toBe('ok');
  return clock.now() - from;
}

function idle(): Op<void, StateError> {
  return async () => Promise.resolve({ kind: 'ok', value: undefined });
}
