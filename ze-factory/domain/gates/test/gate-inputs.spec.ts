import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import type { GateReuseConfig } from '@better-effect/zf-model';
import type { GitPort } from '@better-effect/zf-ports';
import { SAMPLE_MAIN_CLONE } from '@better-effect/zf-testkit';
import type { FakeGit } from '@better-effect/zf-testkit';
import { entriesOf, everyEntrySeen, inputsDigest } from '../src/gate-inputs.ts';
import { memoryPassStore } from '../src/gate-pass-memory.ts';
import type { GatePassStore } from '../src/gate-pass-memory.ts';
import { MAIN_SHA, RUNNER, WORKTREE, gate, gateNamesOf, whyOf } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const REUSE: GateReuseConfig = {
  key: 'inputs',
  ignores: {
    'clean-room': ['^docs/'],
    vocabulary: ['^ze-factory/', '\\.api\\.md$'],
    'lint-types-affected': ['\\.api\\.md$'],
    'api-report': ['^ze-factory/'],
  },
};
const LOCAL = [
  'clean-tree',
  'has-commits',
  'clean-room',
  'vocabulary',
  'lint-types',
  'api-report',
] as const;
const ALL = ['clean-room', 'vocabulary', 'lint-types-repository', 'lint-types', 'api-report'];
const HEADS = ['1', '2', '3', '4'].map((digit) => digit.repeat(40));
const KERNEL = 'packages/kernel/src/op.ts';
const REPORT = 'packages/kernel/etc/kernel.api.md';
const FACTORY = 'ze-factory/domain/gates/src/gates.ts';

type Tree = Readonly<Record<string, string>>;
const TREE: Tree = { [KERNEL]: 'a', [REPORT]: 'a', [FACTORY]: 'a' };

function listed(tree: Tree): string {
  return Object.entries(tree)
    .map(([file, blob]) => `100644 ${blob.repeat(40)} 0\t${file}\0`)
    .join('');
}

interface Round extends Setup {
  readonly tree?: Tree;
  readonly at?: number;
  readonly reuse?: GateReuseConfig;
}

async function round(passes: GatePassStore, more: Round = {}) {
  const { tree = TREE, at = 0, reuse = REUSE, ...rest } = more;
  return gate({
    runner: RUNNER,
    passes,
    reuse,
    ...rest,
    input: { localGates: LOCAL, ...rest.input },
    git: {
      heads: { [WORKTREE]: HEADS[at] ?? '', [SAMPLE_MAIN_CLONE]: MAIN_SHA },
      diff: `${KERNEL}\n`,
      entries: listed(tree),
      mergeBases: { [`${WORKTREE}|origin/main`]: MAIN_SHA },
      ...rest.git,
    },
  });
}

async function ranAfter(first: Round, second: Round): Promise<readonly string[]> {
  const passes = memoryPassStore();
  await round(passes, first);
  return gateNamesOf((await round(passes, { at: 1, ...second })).s);
}

function failed(target: string) {
  return { code: 1, stdout: `NX   Running target failed\nFailed tasks:\n\n- ${target}` };
}

describe('gate passes by content: unit tests generated from this BDD description: Given a runner that keys a pass with the files that the gate reads, When a later round holds another commit, Then the round of the same commit reuses every pass (GIN-01), a change reruns only the gates that read it (GIN-02), a generated report keeps the clean room of an ignored file, the vocabulary and the affected lint (GIN-03), a new commit with the same files runs only the gates that read the commits (GIN-04), another runner, base, install or clean room run misses (GIN-05), a forged file is never read (GIN-06), a failed gate is no pass and runs once more, and not again after that, while its files are the same (GIN-07, GIN-08, GIN-16), a hidden edit, an unread index, an unmerged file or an empty list of files turns the reuse by content off (GIN-09, GIN-10), files that move while a gate runs keep no pass (GIN-11), the keys head and off give the old behaviour and no reuse (GIN-12), an affected lint over the limit keeps no pass (GIN-13), the digest follows the kept files only (GIN-14), and a rename changes the key whatever a diff says (GIN-15)', () => {
  it('[GIN-01] the hand-off round of a green run, with the same commit, reuses every pass and starts no command (valid)', async () => {
    const passes = memoryPassStore();
    expect(gateNamesOf((await round(passes)).s)).toStrictEqual(ALL);
    const second = await round(passes);
    expect(second.result.kind).toBe('pass');
    expect(gateNamesOf(second.s)).toStrictEqual([]);
    expect(
      second.s.log.events
        .filter((event) => event.event === 'gate-pass-reused')
        .map((event) => event.detail?.['gate']),
    ).toStrictEqual(['clean-room', 'vocabulary', 'lint-types', 'api-report']);
  });

  it('[GIN-02] a change of one package reruns only the gates that read it (valid)', async () => {
    expect(await ranAfter({}, { tree: { ...TREE, [FACTORY]: 'b' } })).toStrictEqual([
      'clean-room',
      'lint-types-repository',
      'lint-types',
    ]);
    expect(await ranAfter({}, { tree: { ...TREE, [KERNEL]: 'b' } })).toStrictEqual(ALL);
  });

  it('[GIN-03] a commit with a generated report only keeps the vocabulary and the affected lint, names the part in the event, and reruns the gates that read the report (valid)', async () => {
    const passes = memoryPassStore();
    await round(passes);
    const { result, s } = await round(passes, { at: 1, tree: { ...TREE, [REPORT]: 'b' } });
    expect(gateNamesOf(s)).toStrictEqual(['clean-room', 'lint-types-repository', 'api-report']);
    expect(result.kind === 'pass' ? result.notes.join(' ') : '').toContain(
      'lint-types-affected: passed earlier at',
    );
    expect(
      s.log.events.find((event) => event.detail?.['part'] !== undefined)?.detail,
    ).toMatchObject({ gate: 'lint-types', part: 'lint-types-affected', head: HEADS[0] });
  });

  it('[GIN-04] a new commit with the same files runs only the part that reads the commits (valid)', async () => {
    expect(await ranAfter({}, {})).toStrictEqual(['lint-types-repository']);
  });

  it('[GIN-05] a pass of another runner fingerprint, base or install is refused, and the clean room counts for its run only (invalid)', async () => {
    const other = 'e'.repeat(40);
    expect(await ranAfter({}, { runner: 'runner-tree-2' })).toStrictEqual(ALL);
    expect(await ranAfter({}, { modules: 'layout: other' })).toStrictEqual(ALL);
    expect(
      await ranAfter({}, { git: { mergeBases: { [`${WORKTREE}|origin/main`]: other } } }),
    ).toStrictEqual(ALL);
    expect(await ranAfter({}, { input: { runID: 'run-2' } })).toStrictEqual([
      'clean-room',
      'lint-types-repository',
    ]);
  });

  it('[GIN-06] a forged pass in the worktree or the run folder is never read: every gate runs (invalid)', async () => {
    const forged = JSON.stringify({ passes: [{ gate: 'vocabulary', runner: RUNNER }] });
    const { s } = await round(memoryPassStore(), {
      files: {
        [`${WORKTREE}/gate-passes.json`]: forged,
        [`${WORKTREE}/.nx/gate-passes.json`]: forged,
      },
    });
    expect(gateNamesOf(s)).toStrictEqual(ALL);
  });

  it('[GIN-07] a failed gate stores no pass; the first commit that changes no file of that gate runs it once more, and each later one gets the same failure with no run (invalid)', async () => {
    const passes = memoryPassStore();
    const rules = [
      { match: ['pnpm', 'nx', 'run-many', '-t', 'vocabulary'], output: failed('tools:vocabulary') },
    ];
    expect((await round(passes, { rules })).result).toMatchObject({ gate: 'vocabulary' });
    const second = await round(passes, { rules, at: 1, tree: { ...TREE, [FACTORY]: '1' } });
    expect(second.result).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
    expect(whyOf(second.result)).not.toContain('The same result after a failed gate');
    expect(gateNamesOf(second.s)).toStrictEqual(['clean-room', 'vocabulary']);
    for (const at of [2, 3]) {
      const again = await round(passes, { at, tree: { ...TREE, [FACTORY]: String(at) } });
      expect(again.result).toMatchObject({ kind: 'follow-up', gate: 'vocabulary' });
      expect(whyOf(again.result).match(/The same result after a failed gate/gu)).toHaveLength(1);
      expect(gateNamesOf(again.s)).toStrictEqual(['clean-room']);
    }
  });

  it('[GIN-16] a gate that failed by chance passes in its one more run on a commit that changes no file of it (valid)', async () => {
    const passes = memoryPassStore();
    const rules = [
      { match: ['pnpm', 'nx', 'run-many', '-t', 'vocabulary'], output: failed('tools:vocabulary') },
    ];
    await round(passes, { rules });
    const again = await round(passes, { at: 1, tree: { ...TREE, [FACTORY]: 'b' } });
    expect(again.result.kind).toBe('pass');
    expect(gateNamesOf(again.s)).toContain('vocabulary');
  });

  it('[GIN-08] a commit that changes a file of the failed gate runs it again (valid)', async () => {
    const passes = memoryPassStore();
    const rules = [
      { match: ['pnpm', 'nx', 'run-many', '-t', 'vocabulary'], output: failed('tools:vocabulary') },
    ];
    await round(passes, { rules });
    const fixed = await round(passes, { at: 1, tree: { ...TREE, [KERNEL]: 'b' } });
    expect(fixed.result.kind).toBe('pass');
    expect(gateNamesOf(fixed.s)).toStrictEqual(ALL);
  });

  it('[GIN-09] a file that the index hides, by assume-unchanged or skip-worktree, turns the reuse by content off (invalid)', async () => {
    for (const tag of ['h', 'S']) {
      const hidden = { git: { tags: `H ${REPORT}\0${tag} ${KERNEL}\0` } };
      expect(await ranAfter(hidden, hidden)).toStrictEqual(ALL);
    }
  });

  it('[GIN-10] an index that cannot be read, an unmerged entry and an empty index turn the reuse by content off, and the gates run (exceptional)', async () => {
    const unread = (method: 'indexEntries' | 'indexTags'): Round => ({
      tweak: (git: FakeGit): GitPort => {
        git.failNext(method, 'fatal: index file corrupt');
        return git;
      },
      input: { localGates: ['vocabulary'] },
    });
    for (const method of ['indexEntries', 'indexTags'] as const) {
      const passes = memoryPassStore();
      const first = await round(passes, unread(method));
      expect(first.result.kind).toBe('pass');
      expect(gateNamesOf(first.s)).toStrictEqual(['vocabulary']);
      expect(gateNamesOf((await round(passes, { at: 1, ...unread(method) })).s)).toStrictEqual([
        'vocabulary',
      ]);
    }
    const unmerged = { git: { entries: `100644 ${'a'.repeat(40)} 2\t${KERNEL}\0` } };
    expect(await ranAfter(unmerged, unmerged)).toStrictEqual(ALL);
    const none = { git: { entries: '' } };
    expect(await ranAfter(none, none)).toStrictEqual(ALL);
  });

  it('[GIN-11] files that change while the gate runs keep no pass of that gate (exceptional)', async () => {
    const passes = memoryPassStore();
    let reads = 0;
    const input = { localGates: ['vocabulary'] };
    await round(passes, {
      input,
      tweak: (git): GitPort => ({
        ...git,
        indexEntries: () => async () => {
          reads += 1;
          return Promise.resolve(ok(listed({ ...TREE, [KERNEL]: reads === 1 ? 'a' : 'b' })));
        },
      }),
    });
    expect(reads).toBe(2);
    expect(gateNamesOf((await round(passes, { at: 1, input })).s)).toStrictEqual(['vocabulary']);
  });

  it('[GIN-12] the key head reuses a pass for the same commit only, and the key off reuses none (valid)', async () => {
    const head = { reuse: { ...REUSE, key: 'head' } } as const;
    expect(await ranAfter(head, head)).toStrictEqual(ALL);
    expect(await ranAfter(head, { ...head, at: 0 })).toStrictEqual([]);
    const off = { reuse: { ...REUSE, key: 'off' } } as const;
    expect(await ranAfter(off, { ...off, at: 0 })).toStrictEqual(ALL);
  });

  it('[GIN-13] an affected lint over its time limit keeps no pass, so the next commit runs it again (exceptional)', async () => {
    const late: Round = {
      rules: [{ match: ['pnpm', 'nx', 'affected', '-t', 'lint,typecheck'], error: 'timeout' }],
    };
    expect(await ranAfter(late, {})).toStrictEqual(['lint-types-repository', 'lint-types']);
  });

  it('[GIN-14] the digest changes with the content, the mode and the name of a kept file, and not with an ignored one (valid, invalid)', () => {
    const digest = (text: string): string | undefined =>
      inputsDigest(entriesOf(text) ?? [], ['^docs/']);
    const base = digest(listed({ 'a.ts': 'a', 'docs/b.md': 'a' }));
    expect(base).toMatch(/^[0-9a-f]{64}$/u);
    expect(digest(listed({ 'a.ts': 'a', 'docs/b.md': 'b' }))).toBe(base);
    expect(digest(listed({ 'a.ts': 'a' }))).toBe(base);
    expect(digest(listed({ 'a.ts': 'b' }))).not.toBe(base);
    expect(digest(listed({ 'c.ts': 'a' }))).not.toBe(base);
    expect(digest(listed({ 'a.ts': 'a' }).replace('100644', '100755'))).not.toBe(base);
    expect(digest(listed({ 'docs/b.md': 'a' }))).toBeUndefined();
    expect(entriesOf('no entry')).toBeUndefined();
    expect(everyEntrySeen(`H a.ts\0`)).toBe(true);
    expect(everyEntrySeen(`H a.ts\0h b.ts\0`)).toBe(false);
  });

  it('[GIN-15] the key of a pass comes from the index alone and never from a list of changed files, so a renamed file misses in both spellings of a diff (invalid)', async () => {
    const passes = memoryPassStore();
    const { s } = await round(passes);
    expect(s.git.calls.map((call) => call.method)).not.toContain('changedFiles');
    const { [KERNEL]: blob = 'a', ...rest } = TREE;
    const renamed = { ...rest, 'packages/kernel/src/moved.ts': blob };
    expect(gateNamesOf((await round(passes, { at: 1, tree: renamed })).s)).toStrictEqual(ALL);
  });
});
