import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import { GitError, StateError } from '@better-effect/zf-model';
import type { GeneratorConfig } from '@better-effect/zf-model';
import type { ChangedPath } from '@better-effect/zf-ports';
import { SAMPLE_ISSUE } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BASE = 'b'.repeat(40);
const AFTER = 'c'.repeat(40);
const CHANGE = { base: BASE, message: 'Edit the scope' };
const REPORT = 'packages/kernel/etc/kernel.api.md';
const SOURCE = ' M packages/kernel/src/scope.ts';
const WRITE = 'pnpm nx run kernel:api-report-write';
const LINT = '.oxlintrc.json';
const GENERATORS: readonly GeneratorConfig[] = [
  {
    when: '^packages/([a-z-]+)/src/',
    writes: 'packages/$1/etc/$1.api.md',
    command: ['pnpm', 'nx', 'run', '$1:api-report-write'],
  },
  { when: '^packages/kernel/', writes: LINT, command: ['pnpm', 'run', 'gen:lint'] },
];
const [REPORT_ONLY] = GENERATORS;
const ONE = REPORT_ONLY === undefined ? [] : [REPORT_ONLY];

const PAGE_FOLDER = 'packages/kernel/docs/';
const PAGE = `${PAGE_FOLDER}scope.md`;
const NEW_PAGE = `${PAGE_FOLDER}new.md`;
const PAGES: readonly GeneratorConfig[] = [
  { when: '^packages/([a-z-]+)/src/', writes: 'packages/$1/docs/', command: WRITE.split(' ') },
];

const SOURCE_PATH = 'packages/kernel/src/scope.ts';
const NAMES = ['gate', 'generator', 'linguist-generated'];
const DECLARED_VALUES: Readonly<Record<string, string>> = {
  gate: 'api-report',
  generator: 'api-report-write',
  'linguist-generated': 'true',
};

interface Script {
  readonly status: readonly string[];
  readonly writes?: readonly string[];
  readonly output?: ExecRule['output'];
  readonly gateFails?: boolean;
  readonly generators?: readonly GeneratorConfig[];
  readonly exists?: readonly string[];
  readonly index?: readonly ChangedPath[];
  readonly ownCommit?: boolean;
  readonly failIndex?: boolean;
  readonly failRestore?: boolean;
  readonly failStatus?: boolean;
  readonly removed?: string[];
  readonly state?: 'red' | 'green';
  readonly planned?: readonly string[];
  readonly redFiles?: readonly string[];
  readonly declared?: readonly string[];
  readonly missing?: readonly string[];
  readonly asked?: unknown[];
  readonly failAttributes?: boolean;
  readonly entries?: string;
  readonly entriesAfter?: string;
  readonly failEntries?: boolean;
  readonly appears?: readonly string[];
  readonly dropsStatus?: boolean;
  readonly failRemoveAt?: number;
  readonly diff?: string;
  readonly command?: string;
  readonly error?: ExecRule['error'];
}

function gitFault(): GitError {
  return new GitError({ message: 'boom', args: [], stderr: '' });
}

function ruleOf(script: Script): ExecRule {
  return {
    match: (script.command ?? WRITE).split(' '),
    ...(script.output === undefined ? {} : { output: script.output }),
    ...(script.error === undefined ? {} : { error: script.error }),
  };
}

function seedOf(script: Script): FinishSeed {
  const failingGate: readonly ExecRule[] = [
    {
      match: ['pnpm', 'nx', 'run-many'],
      output: { code: 1, stdout: 'Failed tasks:\n\n- tools:vocabulary' },
    },
  ];
  return {
    state: script.state ?? 'green',
    orderPatch: {
      workflow: { name: 'Features', expedited: false },
      ...(script.planned === undefined ? {} : { plannedFiles: script.planned }),
      ...(script.redFiles === undefined ? {} : { redFiles: script.redFiles }),
    },
    git: {
      head: BASE,
      status: script.status,
      ...(script.diff === undefined ? {} : { diff: script.diff }),
    },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input' },
    localGates: {
      green: ['clean-tree', 'has-commits', ...(script.gateFails === true ? ['vocabulary'] : [])],
    },
    rules: [
      ruleOf(script),
      ...(script.gateFails === true ? failingGate : []),
      { match: ['node'] },
      { match: ['pnpm'] },
    ],
  };
}

interface Moment {
  readonly ran: () => boolean;
  readonly committed: () => boolean;
}

function statusAfter(script: Script, moment: Moment): readonly string[] {
  if (moment.committed()) return [];
  if (!moment.ran()) return script.status;
  const kept = script.dropsStatus === true ? [] : script.status;
  return [...kept, ...(script.writes ?? [])];
}

function entriesAt(script: Script, moment: Moment): string {
  return (moment.ran() ? script.entriesAfter : undefined) ?? script.entries ?? '';
}

function attributesText(
  paths: readonly string[],
  names: readonly string[],
  declared: readonly string[],
  missing: readonly string[],
): string {
  return paths
    .flatMap((path) =>
      names.map((name) => {
        const given = declared.includes(path) && !missing.includes(name);
        const value = given ? (DECLARED_VALUES[name] ?? 'set') : 'unspecified';
        return `${path}\0${name}\0${value}\0`;
      }),
    )
    .join('');
}

function gitOf(script: Script, git: FinishBench['deps']['git'], moment: Moment) {
  const port: FinishBench['deps']['git'] = {
    ...git,
    status: () => async () =>
      Promise.resolve(
        script.failStatus === true && moment.ran()
          ? err(gitFault())
          : ok(statusAfter(script, moment)),
      ),
    restoreUnstaged: (cwd, paths) =>
      script.failRestore === true
        ? async () => Promise.resolve(err(gitFault()))
        : git.restoreUnstaged(cwd, paths),
    stagedPaths: () => async () =>
      Promise.resolve(
        script.failIndex === true ? err(gitFault()) : ok(moment.ran() ? (script.index ?? []) : []),
      ),
    head: () => async () =>
      Promise.resolve(
        ok(moment.committed() || (script.ownCommit === true && moment.ran()) ? AFTER : BASE),
      ),
    indexEntries: () => async () =>
      Promise.resolve(
        script.failEntries === true ? err(gitFault()) : ok(entriesAt(script, moment)),
      ),
    checkAttributes: (cwd, paths, source, names) => {
      if (names === undefined) return git.checkAttributes(cwd, paths, source);
      script.asked?.push([cwd, paths, source, names.toSorted()]);
      const declared = source === 'origin/main' ? (script.declared ?? []) : [];
      return async () =>
        Promise.resolve(
          script.failAttributes === true
            ? err(gitFault())
            : ok(attributesText(paths, names, declared, script.missing ?? [])),
        );
    },
  };
  return port;
}

function filesOf(
  script: Script,
  files: FinishBench['deps']['files'],
): FinishBench['deps']['files'] {
  let removals = 0;
  return {
    ...files,
    remove: (file) => {
      script.removed?.push(file);
      removals += 1;
      if (removals !== script.failRemoveAt) return files.remove(file);
      return async () =>
        Promise.resolve(err(new StateError({ message: 'boom', file, problems: [] })));
    },
  };
}

function presentAt(script: Script, moment: Moment, file: string): boolean {
  const names = [...(script.exists ?? [REPORT]), ...(moment.ran() ? (script.appears ?? []) : [])];
  return names.some((name) => file === `${WORKTREE}/${name}`);
}

async function finished(script: Script): Promise<FinishBench> {
  const seed = seedOf(script);
  const base = finishBench(seed);
  await prepareFiles(base, {
    ...seed,
    resultText: JSON.stringify({ ...base.input.result, change: CHANGE }),
  });
  const moment: Moment = {
    ran: () => commandsOf(base).includes(script.command ?? WRITE),
    committed: () => base.git.calls.some((call) => call.method === 'commitStaged'),
  };
  const bench: FinishBench = {
    ...base,
    deps: {
      ...base.deps,
      ...(script.generators === undefined ? {} : { generators: script.generators }),
      files: filesOf(script, base.deps.files),
      exists: (file) => async () => Promise.resolve(ok(presentAt(script, moment, file))),
      git: gitOf(script, base.deps.git, moment),
    },
  };
  await runFinish(bench);
  return bench;
}

function followUpText(bench: FinishBench): string {
  return bench.followUps.flatMap((each) => each.lines).join(' ');
}

function entryOf(path: string): string {
  return `100644 ${BASE} 0\t${path}\0`;
}

function absolute(...paths: readonly string[]): readonly string[] {
  return paths.map((path) => `${WORKTREE}/${path}`);
}

function commandsOf(bench: Pick<FinishBench, 'exec'>): readonly string[] {
  return bench.exec.calls.map((call) => [call.command, ...call.args].join(' '));
}

function stagedOf(bench: FinishBench): readonly unknown[] {
  return bench.git.calls.filter((call) => call.method === 'stagePaths').map((call) => call.args[1]);
}

function restoredOf(bench: FinishBench): readonly unknown[] {
  return bench.git.calls
    .filter((call) => call.method === 'restoreUnstaged')
    .map((call) => call.args[1]);
}

function commitsOf(bench: FinishBench): number {
  return bench.git.calls.filter((call) => call.method === 'commitStaged').length;
}

describe('generated files of a change', () => {
  it('[PGN-01] a changed source gets its new report in the same commit, only the listed output is staged, and the generator waits in the heavy queue as an upkeep job (valid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${REPORT}`, '?? packages/kernel/temp/kernel.api.md'],
      generators: ONE,
    });
    expect(commandsOf(bench).filter((words) => words === WRITE)).toHaveLength(1);
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts'], [REPORT]]);
    expect(bench.queued.map((job) => job.kind)).toStrictEqual(['upkeep']);
    expect(commitsOf(bench)).toBe(1);
    expect(bench.log.events.find((event) => event.event === 'generated')?.detail).toStrictEqual({
      files: [REPORT],
    });
  });

  it('[PGN-02] a report that is still right stages nothing more (valid)', async () => {
    const bench = await finished({ status: [SOURCE], generators: ONE });
    expect(commandsOf(bench)).toContain(WRITE);
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts']]);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-03] a change that no generator reads runs no generator (invalid)', async () => {
    const bench = await finished({ status: [' M docs/a.md'], generators: ONE });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-04] a package with no report file runs no generator (invalid)', async () => {
    const bench = await finished({ status: [SOURCE], generators: ONE, exists: [] });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-05] with no generators in the config the commit is as before (valid)', async () => {
    const bench = await finished({ status: [SOURCE] });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-06] a generator that fails is logged with its first lines, and the change is committed (exceptional)', async () => {
    const bench = await finished({
      status: [SOURCE],
      generators: ONE,
      output: { code: 1, stderr: 'scope.ts(3,1): error TS2322' },
    });
    expect(commitsOf(bench)).toBe(1);
    expect(
      bench.log.events.find((event) => event.event === 'generate-failed')?.detail,
    ).toStrictEqual({ command: WRITE, why: 'scope.ts(3,1): error TS2322' });
  });

  it('[PGN-07] a worktree that cannot be read after the generator ends the run with no commit (exceptional)', async () => {
    const bench = await finished({ status: [SOURCE], generators: ONE, failStatus: true });
    expect(commitsOf(bench)).toBe(0);
  });

  it('[PGN-08] the half written output of a generator that failed or ran too long is brought back and not staged, and the next follow-up names the command and its text (invalid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${REPORT}`],
      generators: ONE,
      output: { code: 1, stderr: 'scope.ts(3,1): error TS2322' },
    });
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts']]);
    expect(restoredOf(bench)).toStrictEqual([[REPORT]]);
    expect(commitsOf(bench)).toBe(1);
    const said = bench.followUps.flatMap((each) => each.lines).join(' ');
    expect(said).toContain(WRITE);
    expect(said).toContain('error TS2322');
    expect(bench.log.events.some((event) => event.event === 'generated')).toBe(false);
  });

  it('[PGN-09] with one failed and one good generator only the output of the good one is staged (valid, invalid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${REPORT}`, ` M ${LINT}`],
      generators: GENERATORS,
      exists: [REPORT, LINT],
      output: { code: 1 },
    });
    expect(restoredOf(bench)).toStrictEqual([[REPORT]]);
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts'], [LINT]]);
  });

  it('[PGN-10] an output that cannot be brought back ends the run with no commit (exceptional)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${REPORT}`],
      generators: ONE,
      output: { code: 1 },
      failRestore: true,
    });
    expect(commitsOf(bench)).toBe(0);
  });

  it('[PGN-11] an index with the edited file and the output is committed, and an extra file, a link in the place of an edited file or a commit of the generator stops the run with no commit (valid, invalid)', async () => {
    const source = { path: 'packages/kernel/src/scope.ts', regular: true };
    const report = { path: REPORT, regular: true };
    const base = { status: [SOURCE], writes: [` M ${REPORT}`], generators: ONE };
    expect(commitsOf(await finished({ ...base, index: [report, source] }))).toBe(1);
    const extra = await finished({ ...base, index: [source, { path: '.env', regular: true }] });
    const linked = await finished({ ...base, index: [{ ...source, regular: false }, report] });
    const moved = await finished({ ...base, index: [source, report], ownCommit: true });
    for (const bench of [extra, linked, moved]) {
      expect(commitsOf(bench)).toBe(0);
      expect(bench.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body).toContain(
        'worktree-changed-outside-director',
      );
    }
    expect(extra.log.events.find((event) => event.event === 'index-changed')?.detail).toStrictEqual(
      { files: ['.env'], count: 1, moved: false },
    );
  });

  it('[PGN-12] an index that cannot be read ends the run with no commit (exceptional)', async () => {
    const bench = await finished({ status: [SOURCE], generators: ONE, failIndex: true });
    expect(commitsOf(bench)).toBe(0);
  });

  it('[PGN-13] a gate that fails after a failed generator lists the generator as a finding of the follow-up, because the follow-up file holds the findings only (invalid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      generators: ONE,
      output: { code: 1, stderr: 'boom' },
      gateFails: true,
    });
    const findings = bench.followUps[0]?.gate?.findings ?? [];
    expect(bench.followUps[0]?.gate?.name).toBe('vocabulary');
    expect(findings.at(-1)?.what).toContain(WRITE);
    expect(findings).toHaveLength(2);
  });
  it('[PGN-14] [regression] a generator that writes a folder gets each changed and each new file of that folder staged and committed, and a file outside it is not an output (valid)', async () => {
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${PAGE}`, `?? ${NEW_PAGE}`, ' M packages/kernel/docs-old/a.md'],
      generators: PAGES,
      exists: [PAGE_FOLDER, PAGE],
      entries: entryOf(PAGE),
      index: [
        { path: 'packages/kernel/src/scope.ts', regular: true },
        { path: PAGE, regular: true },
        { path: NEW_PAGE, regular: true },
      ],
    });
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts'], [PAGE, NEW_PAGE]]);
    expect(commitsOf(bench)).toBe(1);
    expect(bench.log.events.find((event) => event.event === 'generated')?.detail).toStrictEqual({
      files: [PAGE, NEW_PAGE],
    });
  });

  it('[PGN-15] a folder that does not exist runs no generator (invalid)', async () => {
    const bench = await finished({ status: [SOURCE], generators: PAGES, exists: [] });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-16] [regression] a generator of a folder that fails brings the changed files back, removes the new ones, and the change is committed (exceptional)', async () => {
    const removed: string[] = [];
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${PAGE}`, `?? ${NEW_PAGE}`],
      removed,
      generators: PAGES,
      exists: [PAGE_FOLDER, PAGE],
      entries: entryOf(PAGE),
      output: { code: 1 },
    });
    expect(restoredOf(bench)).toStrictEqual([[PAGE]]);
    expect(removed).toStrictEqual([`${WORKTREE}/${NEW_PAGE}`]);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-17] a generator with two outputs runs one time when only one of them exists, both are staged and committed, and a third file that it wrote is not (valid, invalid)', async () => {
    const guide = 'docs/guide.md';
    const summary = 'docs/guide.txt';
    const bench = await finished({
      status: [SOURCE],
      writes: [` M ${guide}`, `?? ${summary}`, ' M docs/other.md'],
      generators: [
        { when: '^packages/kernel/src/', writes: [guide, summary], command: WRITE.split(' ') },
      ],
      exists: [guide],
      index: [
        { path: 'packages/kernel/src/scope.ts', regular: true },
        { path: guide, regular: true },
        { path: summary, regular: true },
      ],
    });
    expect(commandsOf(bench).filter((words) => words === WRITE)).toHaveLength(1);
    expect(stagedOf(bench)).toStrictEqual([['packages/kernel/src/scope.ts'], [guide, summary]]);
    expect(commitsOf(bench)).toBe(1);
  });
});

const BUNDLE = 'tools/gates/effect-deny.mjs';
const BUNDLE_WRITE = 'pnpm nx run cli:effect-deny-bundle';
const BUNDLES: readonly GeneratorConfig[] = [
  {
    when: '^packages/(?:(?:cli|core|kernel)/src/|cli/project\\.json$)',
    writes: BUNDLE,
    command: BUNDLE_WRITE.split(' '),
  },
];
const FIRST_REPORT = {
  status: [SOURCE],
  writes: [`?? ${REPORT}`],
  generators: ONE,
  exists: [],
  planned: [REPORT],
};
const FIRST_PAGES = {
  status: [SOURCE],
  generators: PAGES,
  exists: [],
  appears: [PAGE_FOLDER],
};
const DOC_PAGES_ARGS = ['nx', 'run', 'tools:doc-pages', '--output-style=static', '--', '--package'];
const CONFIGURED_PAGES: readonly GeneratorConfig[] = [
  {
    when: '^packages/([a-z-]+)/src/',
    writes: 'packages/$1/docs/',
    command: ['pnpm', ...DOC_PAGES_ARGS, '$1'],
  },
];

describe('the first generation of a file that the plan lists', () => {
  it('[PGN-18] a listed report that does not exist is written one time and committed with the source (valid)', async () => {
    const bench = await finished(FIRST_REPORT);
    expect(commandsOf(bench).filter((words) => words === WRITE)).toStrictEqual([WRITE]);
    expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH], [REPORT]]);
    expect(commitsOf(bench)).toBe(1);
    expect(bench.log.events.find((event) => event.event === 'generated')?.detail).toStrictEqual({
      files: [REPORT],
    });
  });

  it('[PGN-19] each listed page of a folder that does not exist is written and committed with the source (valid)', async () => {
    const args = [...DOC_PAGES_ARGS, 'kernel'];
    const bench = await finished({
      ...FIRST_PAGES,
      generators: CONFIGURED_PAGES,
      command: ['pnpm', ...args].join(' '),
      planned: [PAGE, NEW_PAGE],
      writes: [`?? ${PAGE}`, `?? ${NEW_PAGE}`],
    });
    const ran = bench.exec.calls.filter((call) => call.args.includes('tools:doc-pages'));
    expect(ran.map((call) => ({ command: call.command, args: call.args }))).toStrictEqual([
      { command: 'pnpm', args },
    ]);
    expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH], [PAGE, NEW_PAGE]]);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-20] [regression] a similar file name, a similar folder and a source that no entry matches run no command (invalid)', async () => {
    const suffix = await finished({ ...FIRST_REPORT, planned: [`${REPORT}.bak`] });
    const folder = await finished({ ...FIRST_PAGES, planned: ['packages/kernel/docs-old/a.md'] });
    const source = await finished({ ...FIRST_REPORT, status: [' M docs/a.md'] });
    for (const bench of [suffix, folder, source]) {
      expect(commandsOf(bench)).not.toContain(WRITE);
      expect(commitsOf(bench)).toBe(1);
    }
  });

  it('[PGN-21] [regression] an output that exists is written again in red and in green without a plan entry (valid)', async () => {
    for (const state of ['red', 'green'] as const) {
      const bench = await finished({
        state,
        status: [' M packages/core/src/a.ts'],
        planned: ['packages/core/src/a.ts'],
        generators: BUNDLES,
        command: BUNDLE_WRITE,
        exists: [BUNDLE],
        writes: [` M ${BUNDLE}`],
      });
      expect(commandsOf(bench).filter((words) => words === BUNDLE_WRITE)).toStrictEqual([
        BUNDLE_WRITE,
      ]);
      expect(stagedOf(bench)).toStrictEqual([['packages/core/src/a.ts'], [BUNDLE]]);
      expect(commitsOf(bench)).toBe(1);
    }
  });

  it('[PGN-22] a first run that fails has its output removed, the source is committed and the follow-up names the command and its text (exceptional)', async () => {
    const removed: string[] = [];
    const bench = await finished({
      ...FIRST_REPORT,
      removed,
      output: { code: 1, stderr: 'scope.ts(3,1): error TS2322' },
    });
    expect(removed).toStrictEqual(absolute(REPORT));
    expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH]]);
    expect(commitsOf(bench)).toBe(1);
    expect(followUpText(bench)).toContain(WRITE);
    expect(followUpText(bench)).toContain('error TS2322');
  });

  it('[PGN-23] a first run that writes a file beside the listed one has both removed, and the follow-up names that file (invalid)', async () => {
    const removed: string[] = [];
    const bench = await finished({
      ...FIRST_REPORT,
      removed,
      writes: [`?? ${REPORT}`, '?? notes.md'],
    });
    expect(removed.toSorted()).toStrictEqual(absolute('notes.md', REPORT).toSorted());
    expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH]]);
    expect(commitsOf(bench)).toBe(1);
    expect(followUpText(bench)).toContain(WRITE);
    expect(followUpText(bench)).toContain('notes.md');
  });

  it('[PGN-24] a first run that changes the index, or leaves a link in the place of the file, commits nothing (invalid)', async () => {
    const staged = await finished({
      ...FIRST_REPORT,
      entries: entryOf(SOURCE_PATH),
      entriesAfter: `${entryOf(SOURCE_PATH)}${entryOf('.npmrc')}`,
    });
    expect(commandsOf(staged)).toContain(WRITE);
    expect(stagedOf(staged)).toStrictEqual([[SOURCE_PATH]]);
    expect(commitsOf(staged)).toBe(0);
    expect(followUpText(staged)).toContain(WRITE);
    expect(followUpText(staged)).toMatch(/index/iu);
    const linked = await finished({
      ...FIRST_REPORT,
      index: [
        { path: SOURCE_PATH, regular: true },
        { path: REPORT, regular: false },
      ],
    });
    expect(commandsOf(linked)).toContain(WRITE);
    expect(commitsOf(linked)).toBe(0);
    expect(linked.tracker.commentsOf(SAMPLE_ISSUE).at(-1)?.body).toContain(
      'worktree-changed-outside-director',
    );
  });

  it('[PGN-25] a first run that runs too long has its partial output removed and the source committed (exceptional)', async () => {
    const removed: string[] = [];
    const bench = await finished({ ...FIRST_REPORT, removed, error: 'timeout' });
    expect(removed).toStrictEqual(absolute(REPORT));
    expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH]]);
    expect(commitsOf(bench)).toBe(1);
    expect(followUpText(bench)).toContain(WRITE);
    expect(followUpText(bench)).toContain('timeout');
  });

  it('[PGN-26] a listed bundle that does not exist is built by its target and committed with the source (valid)', async () => {
    const source = 'packages/cli/src/exit-codes.ts';
    const bench = await finished({
      status: [` M ${source}`],
      writes: [`?? ${BUNDLE}`],
      planned: [BUNDLE],
      generators: BUNDLES,
      command: BUNDLE_WRITE,
      exists: [],
    });
    expect(commandsOf(bench).filter((words) => words === BUNDLE_WRITE)).toStrictEqual([
      BUNDLE_WRITE,
    ]);
    expect(stagedOf(bench)).toStrictEqual([[source], [BUNDLE]]);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-27] a first run that loses an earlier status line or writes an unsafe path commits nothing and names the reason (invalid)', async () => {
    const lost = await finished({ ...FIRST_REPORT, dropsStatus: true });
    const unsafe = await finished({ ...FIRST_REPORT, writes: [`?? ${REPORT}`, '?? .env'] });
    for (const bench of [lost, unsafe]) {
      expect(commandsOf(bench)).toContain(WRITE);
      expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH]]);
      expect(commitsOf(bench)).toBe(0);
      expect(followUpText(bench)).toContain(WRITE);
    }
    expect(followUpText(lost)).toContain(SOURCE_PATH);
    expect(followUpText(unsafe)).toContain('.env');
  });

  it('[PGN-28] [regression] an entry with two outputs of which none exists and one is not listed runs no command (invalid)', async () => {
    const writes = ['docs/guide.md', 'docs/guide.txt'];
    const bench = await finished({
      status: [SOURCE],
      planned: ['docs/guide.md'],
      generators: [{ when: '^packages/kernel/src/', writes, command: WRITE.split(' ') }],
      exists: [],
    });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-29] [regression] a listed output of a script command, or a path that climbs with two dots, runs nothing (invalid)', async () => {
    const script = 'pnpm run gen:api';
    const climbing = 'packages/kernel/../escape.md';
    const cases = [
      { writes: REPORT, command: script },
      { writes: climbing, command: WRITE },
    ];
    for (const { writes, command } of cases) {
      const bench = await finished({
        status: [SOURCE],
        planned: [writes],
        generators: [{ when: '^packages/kernel/src/', writes, command: command.split(' ') }],
        command,
        exists: [],
      });
      expect(commandsOf(bench)).not.toContain(command);
      expect(commitsOf(bench)).toBe(1);
    }
  });

  it('[PGN-30] [regression] a red order runs nothing for a listed file that main does not declare and the red block does not name (invalid)', async () => {
    const report = { ...FIRST_REPORT, state: 'red' as const };
    const cases: readonly Script[] = [
      report,
      { ...report, redFiles: ['packages/kernel/etc/other.api.md'] },
      ...NAMES.map((name) => ({ ...report, declared: [REPORT], missing: [name] })),
      {
        ...FIRST_PAGES,
        state: 'red',
        planned: [PAGE, NEW_PAGE],
        declared: [PAGE],
        writes: [`?? ${PAGE}`, `?? ${NEW_PAGE}`],
      },
    ];
    for (const each of cases) {
      const bench = await finished(each);
      expect(commandsOf(bench)).not.toContain(WRITE);
      expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH]]);
      expect(commitsOf(bench)).toBe(1);
    }
  });

  it('[PGN-31] a removal that fails after another one succeeded ends the step with no commit (exceptional)', async () => {
    const removed: string[] = [];
    const bench = await finished({
      ...FIRST_PAGES,
      planned: [PAGE, NEW_PAGE],
      writes: [`?? ${PAGE}`, `?? ${NEW_PAGE}`],
      output: { code: 1 },
      removed,
      failRemoveAt: 2,
    });
    expect(removed).toStrictEqual(absolute(PAGE, NEW_PAGE));
    expect(commitsOf(bench)).toBe(0);
  });

  it('[PGN-32] a first run that leaves out a listed page has the written page removed, and the follow-up names the missing one (invalid)', async () => {
    const removed: string[] = [];
    const bench = await finished({
      ...FIRST_PAGES,
      planned: [PAGE, NEW_PAGE],
      writes: [`?? ${PAGE}`],
      removed,
    });
    expect(removed).toStrictEqual(absolute(PAGE));
    expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH]]);
    expect(commitsOf(bench)).toBe(1);
    expect(followUpText(bench)).toContain(WRITE);
    expect(followUpText(bench)).toContain(NEW_PAGE);
  });

  it('[PGN-33] a red order writes a listed report that .gitattributes of origin/main declares, after it asked main for the three names (valid)', async () => {
    const asked: unknown[] = [];
    const bench = await finished({ ...FIRST_REPORT, state: 'red', declared: [REPORT], asked });
    expect(asked).toStrictEqual([[WORKTREE, [REPORT], 'origin/main', NAMES]]);
    expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH], [REPORT]]);
    expect(commitsOf(bench)).toBe(1);
    const rest: unknown[] = [];
    const mixed = await finished({
      ...FIRST_PAGES,
      state: 'red',
      planned: [PAGE, NEW_PAGE],
      redFiles: [PAGE],
      declared: [NEW_PAGE],
      writes: [`?? ${PAGE}`, `?? ${NEW_PAGE}`],
      asked: rest,
    });
    expect(rest).toStrictEqual([[WORKTREE, [NEW_PAGE], 'origin/main', NAMES]]);
    expect(stagedOf(mixed)).toStrictEqual([[SOURCE_PATH], [PAGE, NEW_PAGE]]);
    expect(commitsOf(mixed)).toBe(1);
  });

  it('[PGN-34] a red order writes a listed report that the red block names, with no question to git (valid)', async () => {
    const asked: unknown[] = [];
    const bench = await finished({ ...FIRST_REPORT, state: 'red', redFiles: [REPORT], asked });
    expect(asked).toStrictEqual([]);
    expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH], [REPORT]]);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-35] attributes of main that cannot be read in a red order run no command and make no commit (exceptional)', async () => {
    const bench = await finished({ ...FIRST_REPORT, state: 'red', failAttributes: true });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(0);
  });

  it('[PGN-36] [regression] a removed source with an absent report that the order does not list runs no command (invalid)', async () => {
    const bench = await finished({
      ...FIRST_REPORT,
      status: [` D ${SOURCE_PATH}`],
      planned: ['docs/a.md'],
    });
    expect(commandsOf(bench)).not.toContain(WRITE);
    expect(commitsOf(bench)).toBe(1);
  });

  it('[PGN-37] a folder that the first try left empty is checked against the plan again on a change with no edits (invalid)', async () => {
    const script = {
      ...FIRST_PAGES,
      planned: [PAGE],
      writes: [`?? ${PAGE}`, `?? ${NEW_PAGE}`],
    };
    const firstRemoved: string[] = [];
    const first = await finished({ ...script, removed: firstRemoved });
    const againRemoved: string[] = [];
    const again = await finished({
      ...script,
      status: [],
      diff: SOURCE_PATH,
      exists: [PAGE_FOLDER],
      removed: againRemoved,
    });
    for (const [bench, removed] of [
      [first, firstRemoved],
      [again, againRemoved],
    ] as const) {
      expect(commandsOf(bench)).toContain(WRITE);
      expect(removed).toStrictEqual(absolute(PAGE, NEW_PAGE));
      expect(followUpText(bench)).toContain(WRITE);
      expect(followUpText(bench)).toContain(NEW_PAGE);
    }
    expect(stagedOf(first)).toStrictEqual([[SOURCE_PATH]]);
    expect(commitsOf(first)).toBe(1);
    expect(stagedOf(again)).toStrictEqual([]);
    expect(commitsOf(again)).toBe(0);
  });

  it('[PGN-38] a red retry checks the permission again, and runs nothing once main no longer declares the page (invalid)', async () => {
    const script = {
      ...FIRST_PAGES,
      state: 'red' as const,
      planned: [PAGE],
      writes: [`?? ${PAGE}`, `?? ${NEW_PAGE}`],
    };
    const retried = { ...script, status: [], diff: SOURCE_PATH, exists: [PAGE_FOLDER] };
    const firstRemoved: string[] = [];
    const first = await finished({ ...script, declared: [PAGE], removed: firstRemoved });
    const againRemoved: string[] = [];
    const again = await finished({ ...retried, declared: [PAGE], removed: againRemoved });
    for (const [bench, removed] of [
      [first, firstRemoved],
      [again, againRemoved],
    ] as const) {
      expect(commandsOf(bench)).toContain(WRITE);
      expect(removed).toStrictEqual(absolute(PAGE, NEW_PAGE));
      expect(followUpText(bench)).toContain(WRITE);
      expect(followUpText(bench)).toContain(NEW_PAGE);
    }
    expect(stagedOf(first)).toStrictEqual([[SOURCE_PATH]]);
    expect(commitsOf(first)).toBe(1);
    expect(stagedOf(again)).toStrictEqual([]);
    expect(commitsOf(again)).toBe(0);
    const unchanged = await finished(retried);
    expect(commandsOf(unchanged)).not.toContain(WRITE);
    expect(stagedOf(unchanged)).toStrictEqual([]);
    expect(commitsOf(unchanged)).toBe(0);
    const undeclared = await finished({ ...script, exists: [PAGE_FOLDER] });
    expect(commandsOf(undeclared)).not.toContain(WRITE);
    expect(stagedOf(undeclared)).toStrictEqual([[SOURCE_PATH]]);
    expect(commitsOf(undeclared)).toBe(1);
  });

  it('[PGN-39] an empty folder, a similar sibling folder and an indexed page that is not on disk give no command without a plan entry (invalid)', async () => {
    const sibling = 'packages/kernel/docs-old/a.md';
    const cases = [
      { exists: [PAGE_FOLDER], entries: '' },
      { exists: [PAGE_FOLDER, sibling], entries: entryOf(sibling) },
      { exists: [PAGE_FOLDER], entries: entryOf(PAGE) },
      { exists: [PAGE_FOLDER, PAGE], entries: `120000 ${BASE} 0\t${PAGE}\0` },
    ];
    for (const each of cases) {
      const bench = await finished({
        status: [SOURCE],
        generators: PAGES,
        planned: [SOURCE_PATH],
        ...each,
      });
      expect(commandsOf(bench)).not.toContain(WRITE);
      expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH]]);
      expect(commitsOf(bench)).toBe(1);
    }
  });

  it('[PGN-40] an index that cannot be listed, a record that is not one and a record with no final NUL stop with no command and no commit (exceptional)', async () => {
    const cases: readonly Partial<Script>[] = [
      { failEntries: true },
      { entries: 'not a record\0' },
      { entries: entryOf(PAGE).slice(0, -1) },
    ];
    for (const each of cases) {
      const bench = await finished({
        status: [SOURCE],
        generators: PAGES,
        planned: [PAGE],
        exists: [PAGE_FOLDER, PAGE],
        ...each,
      });
      expect(commandsOf(bench)).not.toContain(WRITE);
      expect(commitsOf(bench)).toBe(0);
    }
  });

  it('[PGN-41] a partial write of two listed pages is removed and named, with a good and a failed command, with and without the folder (exceptional)', async () => {
    const outcomes: readonly { readonly output: ExecRule['output']; readonly told: string }[] = [
      { output: { code: 0 }, told: NEW_PAGE },
      { output: { code: 1, stderr: 'error: no heading' }, told: 'error: no heading' },
    ];
    for (const { output, told } of outcomes) {
      for (const exists of [[], [PAGE_FOLDER]]) {
        const removed: string[] = [];
        const bench = await finished({
          ...FIRST_PAGES,
          exists,
          planned: [PAGE, NEW_PAGE],
          writes: [`?? ${PAGE}`],
          output,
          removed,
        });
        expect(removed).toStrictEqual(absolute(PAGE));
        expect(stagedOf(bench)).toStrictEqual([[SOURCE_PATH]]);
        expect(commitsOf(bench)).toBe(1);
        expect(followUpText(bench)).toContain(WRITE);
        expect(followUpText(bench)).toContain(told);
      }
    }
  });
});
