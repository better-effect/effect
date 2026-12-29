import { describe, expect, it } from '@rstest/core';
import { err, ok } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { GitError } from '@better-effect/zf-model';
import type { GeneratorConfig } from '@better-effect/zf-model';
import { attributesProblem, stagedAttributesProblem } from '../src/proposal-attributes.ts';
import { removeProblem } from '../src/proposal-edit.ts';
import { patchProblem } from '../src/proposal.ts';
import { finishBench, prepareFiles, runFinish, WORKTREE } from '../src/testkit/finish-bench.ts';
import type { FinishBench, FinishSeed } from '../src/testkit/finish-bench.ts';

const BASE = 'b'.repeat(40);
const AFTER = 'c'.repeat(40);
const CHANGE = { base: BASE, message: 'Mark the generated file' };
const FILE = '.gitattributes';
const OUTPUT = 'gen/out.md';
const MADE = 'etc/a.md linguist-generated=true generator=nx:a gate=check:a';
const IMAGE = '*.png binary';
const PLAIN = `${OUTPUT} linguist-generated=true generator=nx:out gate=spec:test/out.spec.ts`;
const EVIL = '*.ts filter=evil';
const MAIN = `# generated files\n${IMAGE}\n${MADE}\n`;
const GOOD = `${MAIN}${PLAIN}\n`;
const GENERATORS: readonly GeneratorConfig[] = [
  { when: '^src/', writes: OUTPUT, command: ['pnpm', 'run', 'gen'] },
];

interface Case {
  readonly planned?: boolean;
  readonly files?: readonly string[];
  readonly after?: string;
  readonly removed?: boolean;
  readonly generated?: string;
  readonly fail?: 'showFile' | 'diffCached' | 'stagedHead';
}

function diffOf(...body: readonly string[]): string {
  const count = (mark: string): string =>
    String(body.filter((line) => line.startsWith(mark) || line.startsWith(' ')).length);
  return [
    `diff --git a/${FILE} b/${FILE}`,
    'index 1111111..2222222 100644',
    `--- a/${FILE}`,
    `+++ b/${FILE}`,
    `@@ -1,${count('-')} +1,${count('+')} @@`,
    ...body,
    '',
  ].join('\n');
}

function wholeDiff(after: string): string {
  const signed = (text: string, mark: string): readonly string[] =>
    text.split('\n').map((line) => `${mark}${line}`);
  return diffOf(...signed(MAIN, '-'), ...signed(after, '+'));
}

async function finished(c: Case = {}): Promise<FinishBench> {
  const { after = GOOD, fail, files = ['src/a.ts', FILE] } = c;
  const found = files.map((path) => ({ path, regular: true }));
  const seed: FinishSeed = {
    state: 'green',
    orderPatch: {
      workflow: { name: 'Features', expedited: false },
      ...(c.planned === false ? {} : { attributesPlanned: true }),
    },
    git: {
      head: BASE,
      status: files.map((file) => ` M ${file}`),
      changedPaths: { [WORKTREE]: found },
      stagedPaths: found,
    },
    effects: [],
    noReleaseReason: true,
    result: { outcome: 'needs-input', change: CHANGE },
    rules: [{ match: ['node'] }, { match: ['pnpm'] }],
    texts: c.removed === true ? {} : { [`${WORKTREE}/${FILE}`]: after },
  };
  const made = finishBench(seed);
  await prepareFiles(made, {
    ...seed,
    resultText: JSON.stringify({ ...made.input.result, change: CHANGE }),
  });
  const moved = (): boolean => called(made, 'commitStaged');
  const ran = (): boolean => made.exec.calls.some((call) => call.args.includes('gen'));
  const { exists, git } = made.deps;
  const read = (method: Case['fail'], text: () => string): Op<string, GitError> =>
    fail === method
      ? async () => Promise.resolve(err(new GitError({ message: 'boom', args: [], stderr: '' })))
      : async () => Promise.resolve(ok(text()));
  const bench: FinishBench = {
    ...made,
    deps: {
      ...made.deps,
      ...(c.generated === undefined ? {} : { generators: GENERATORS }),
      exists: (file) =>
        file === `${WORKTREE}/${OUTPUT}` ? async () => Promise.resolve(ok(true)) : exists(file),
      git: {
        ...git,
        status: (cwd) => (moved() ? async () => Promise.resolve(ok([])) : git.status(cwd)),
        head: () => async () => Promise.resolve(ok(moved() ? AFTER : BASE)),
        showFile: (ref, path) =>
          path === FILE
            ? read(called(made, 'stagePaths') ? 'stagedHead' : 'showFile', () => MAIN)
            : git.showFile(ref, path),
        diffCached: () =>
          read('diffCached', () => wholeDiff(ran() ? (c.generated ?? after) : after)),
      },
    },
  };
  await runFinish(bench);
  return bench;
}

function called(bench: FinishBench, method: string): boolean {
  return bench.git.calls.some((call) => call.method === method);
}

function said(bench: FinishBench): string {
  return bench.followUps.flatMap((each) => each.lines).join(' ');
}

describe('a planned change of .gitattributes', () => {
  it('[PGA-01] a line with only the three attributes is staged with the other files and committed (valid)', async () => {
    const bench = await finished();
    const staged = bench.git.calls.find((call) => call.method === 'stagePaths');
    expect(staged?.args[1]).toStrictEqual(['src/a.ts', FILE]);
    expect(called(bench, 'commitStaged')).toBe(true);
  });

  it('[PGA-02] a line with another attribute, a macro, a quoted pattern or a character that is not visible ASCII is refused by name before the stage (invalid)', async () => {
    for (const bad of [
      'a.bin filter=lfs',
      'a.bin diff=x',
      'a.bin merge=x',
      'a.txt -text',
      'a.png binary',
      `${PLAIN} filter=x`,
      '[attr]made linguist-generated=true',
      '"a b" linguist-generated=true',
      `${PLAIN}\r`,
      'gen/a\u00A0b linguist-generated=true',
    ]) {
      const bench = await finished({ after: `${MAIN}${bad}\n` });
      expect(said(bench)).toContain(`These lines do not fit: ${JSON.stringify(bad)}.`);
      expect(called(bench, 'stagePaths')).toBe(false);
      expect(called(bench, 'commitStaged')).toBe(false);
    }
  });

  it('[PGA-03] a change that the plan does not list is refused with that reason (invalid)', async () => {
    const bench = await finished({ planned: false });
    expect(said(bench)).toContain(`The plan of this issue does not list "${FILE}"`);
    expect(called(bench, 'stagePaths')).toBe(false);
  });

  it('[PGA-04] [regression] each other guarded path stays refused with the flag set (invalid)', async () => {
    for (const bad of [
      '.git/config',
      '.github/workflows/ci.yml',
      '.husky/pre-commit',
      '.gitmodules',
      '.GITATTRIBUTES',
      'src/.gitattributes',
    ]) {
      const bench = await finished({ files: [bad] });
      expect(said(bench)).toContain(
        `The director commits no file with these paths: ${JSON.stringify(bad)}. Restore them.`,
      );
      expect(called(bench, 'commitStaged')).toBe(false);
    }
  });

  it('[PGA-05] a removed file and a failed read of the commit make no stage (exceptional)', async () => {
    const removed = await finished({ removed: true });
    expect(said(removed)).toContain(`The director does not remove "${FILE}"`);
    expect(called(removed, 'stagePaths')).toBe(false);
    const unread = await finished({ fail: 'showFile' });
    expect(said(unread)).toBe('');
    expect(called(unread, 'stagePaths')).toBe(false);
  });

  it('[PGA-06] comments, blank lines and a removed plain line pass, and a line of main with another attribute stays in its place (valid, invalid)', () => {
    expect(attributesProblem(MAIN, `# note\n\n   \n\t\n${MAIN}`)).toBeUndefined();
    expect(attributesProblem(MAIN, `${IMAGE}\n`)).toBeUndefined();
    expect(attributesProblem(MAIN, `${MADE}\n${IMAGE}\n`)).toBeUndefined();
    expect(attributesProblem(MAIN, `${MADE}\n`)).toContain(JSON.stringify(IMAGE));
    const two = 'a -text\nb -text\n';
    for (const after of ['b -text\na -text\n', `${two}a -text\n`]) {
      expect(attributesProblem(two, after)).toContain('changed their order or their count');
    }
  });

  it('[PGA-07] [regression] the ways to remove a file and to send a diff stay closed (invalid)', () => {
    expect(removeProblem([FILE])).toContain('The director removes no file with these paths');
    expect(patchProblem({ ...CHANGE, patch: diffOf(`+${PLAIN}`) })).toBe(
      'Unsafe or repeated patch path.',
    );
  });

  it('[PGA-08] a line that a generator stages after the first check makes no commit and is named (invalid)', async () => {
    const bench = await finished({ generated: `${GOOD}${EVIL}\n` });
    expect(called(bench, 'stagePaths')).toBe(true);
    expect(called(bench, 'commitStaged')).toBe(false);
    expect(said(bench)).toContain('again after the upkeep and the generators');
    expect(said(bench)).toContain(`These lines do not fit: ${JSON.stringify(EVIL)}.`);
  });

  it('[PGA-09] a generator that leaves the file alone does not stop the commit (valid)', async () => {
    const bench = await finished({ generated: GOOD });
    expect(bench.exec.calls.some((call) => call.args.includes('gen'))).toBe(true);
    expect(called(bench, 'commitStaged')).toBe(true);
  });

  it('[PGA-10] a failed read of the staged diff or of the commit makes no commit (exceptional)', async () => {
    for (const fail of ['diffCached', 'stagedHead'] as const) {
      const bench = await finished({ fail });
      expect(called(bench, 'stagePaths')).toBe(true);
      expect(called(bench, 'commitStaged')).toBe(false);
    }
  });

  it('[PGA-11] the staged diff is judged by the same line rule, and a binary diff, a hunk that does not fit and a deletion are refused (valid, invalid, exceptional)', () => {
    const two = `${IMAGE}\n${MADE}\n`;
    const kept = diffOf(` ${IMAGE}`, `+${PLAIN}`, ` ${MADE}`, '\\ No newline at end of file');
    expect(stagedAttributesProblem(two, '')).toBeUndefined();
    expect(stagedAttributesProblem(two, kept)).toBeUndefined();
    const moved = diffOf(`-${IMAGE}`, ` ${MADE}`, `+${IMAGE}`);
    expect(stagedAttributesProblem(two, moved)).toBeUndefined();
    const pair = 'a -text\nb -text\n';
    const swapped = diffOf('-a -text', ' b -text', '+a -text');
    expect(stagedAttributesProblem(pair, swapped)).toContain('changed their order');
    expect(stagedAttributesProblem(MAIN, diffOf(`+${EVIL}`))).toContain(JSON.stringify(EVIL));
    const binary = `diff --git a/${FILE} b/${FILE}\nGIT binary patch\nliteral 3\nabc\n`;
    for (const unread of [binary, diffOf(` ${EVIL}`, `+${PLAIN}`)]) {
      expect(stagedAttributesProblem(MAIN, unread)).toContain('as text lines');
    }
    const gone = diffOf(`-${MADE}`).replace('index ', 'deleted file mode 100644\nindex ');
    expect(stagedAttributesProblem(`${MADE}\n`, gone)).toContain('does not remove');
  });

  it('[PGA-12] a line with another attribute that moves past one outside the hunks is refused, and a new plain line there passes (invalid, valid)', () => {
    const plain = (name: string): readonly string[] =>
      Array.from({ length: 10 }, (_, at) => `${name}/${String(at)}.md linguist-generated=true`);
    const [above, below] = [plain('above'), plain('below')];
    const before = [EVIL, ...above, '*.ts -filter', ...below, ''].join('\n');
    const first = ['@@ -1,4 +1,3 @@', `-${EVIL}`, ...above.slice(0, 3).map((line) => ` ${line}`)];
    const tail = below.slice(-3).map((line) => ` ${line}`);
    const head = `--- a/${FILE}\n+++ b/${FILE}\n`;
    const moved = [...first, '@@ -20,3 +19,4 @@', ...tail, `+${EVIL}`, ''].join('\n');
    const added = ['@@ -20,3 +20,4 @@', ...tail, `+${PLAIN}`, ''].join('\n');
    expect(moved).not.toContain('-filter');
    expect(stagedAttributesProblem(before, `${head}${moved}`)).toContain('changed their order');
    expect(stagedAttributesProblem(before, `${head}${added}`)).toBeUndefined();
  });
});
