import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';
import {
  EXIT_FAILURE,
  EXIT_PASS,
  EXIT_USAGE,
  MEASURE_PREFIX,
  parseOptions,
  planBaseCheck,
  USAGE,
} from '../src/index.ts';
import type { Outcome } from '../src/index.ts';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function git(cwd: string, args: readonly string[]): string {
  const who = ['-c', 'user.name=plan', '-c', 'user.email=plan@example.invalid'];
  return execFileSync(
    'git',
    [...who, '-c', 'commit.gpgsign=false', '-c', 'maintenance.auto=false', ...args],
    {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
    },
  ).trim();
}

function folder(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'plan-base-drift-'));
  roots.push(root);
  git(root, ['init', '-q', '-b', 'main']);
  return root;
}

function commit(root: string, files: Readonly<Record<string, string | null>>): string {
  for (const [file, text] of Object.entries(files)) {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    if (text === null) rmSync(target);
    else writeFileSync(target, text);
  }
  git(root, ['add', '-A']);
  git(root, ['commit', '-q', '--allow-empty', '-m', 'feat: change (#7)']);
  git(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  return git(root, ['rev-parse', 'HEAD']);
}

async function check(root: string, text: string, more: readonly string[] = []): Promise<Outcome> {
  const args = ['--guide', 'g', '--file', 'plan.md', '--cwd', root, ...more];
  return assertOk(
    await run(planBaseCheck(args, () => op('source')(async () => Promise.resolve(text)))),
  );
}

const LINES = ['one', 'two', 'three', 'four', 'five'];
const text = (lines: readonly string[]): string => `${lines.join('\n')}\n`;

describe('planBaseCheck on a moved main', () => {
  it('[PBC-01] a moved line passes with its new number, and an unmoved line with a note (valid)', async () => {
    const root = folder();
    const base = commit(root, { 'src/a.ts': text(LINES), 'src/b.ts': text(LINES) });
    commit(root, {
      'src/a.ts': text(['zero', ...LINES]),
      'src/b.ts': text([...LINES, 'six']),
    });
    const plan = `Base: ${base}\n## How\n### src/a.ts:3\n### src/b.ts\nSee \`src/b.ts:2\`.\n`;
    expect(await check(root, plan)).toStrictEqual({
      code: EXIT_PASS,
      lines: [
        `plan-base-check: no listed file changed on main in a way that the plan must follow since the plan base ${base.slice(0, 8)}.`,
        'note: src/a.ts:3 is now src/a.ts:4 (same text).',
        'note: src/b.ts changed, and each line that the plan names is the same.',
      ],
    });
  });

  it('[PBC-02] other text at a named line, a deleted file and a line past the end of the file fail (invalid)', async () => {
    const root = folder();
    const files = { 'src/a.ts': text(LINES), 'src/b.ts': 'b\n', 'src/c.ts': text(LINES) };
    const base = commit(root, files);
    commit(root, {
      'src/a.ts': text(['one', '2', ...LINES.slice(2)]),
      'src/b.ts': null,
      'src/c.ts': text(['zero', ...LINES]),
    });
    const plan = `Base: ${base}\n## How\n### src/a.ts:2\n### src/b.ts\n### src/c.ts:40\n`;
    const { code, lines } = await check(root, plan);
    expect(code).toBe(EXIT_FAILURE);
    expect(lines.filter((line) => line.startsWith('  '))).toStrictEqual([
      '  src/a.ts (changed in #7, other text at line 2)',
      '  src/b.ts (changed in #7, gone from main)',
      '  src/c.ts (changed in #7)',
    ]);
  });

  it('[PBC-03] a generated file and a cited file pass with a note, and a cited line with other text fails (valid, invalid)', async () => {
    const root = folder();
    const base = commit(root, {
      '.gitattributes': 'made.json linguist-generated=true generator=x\n',
      'made.json': '1\n',
      'src/a.ts': 'a\n',
      'src/b.ts': 'b\n',
    });
    commit(root, { 'made.json': '2\n', 'src/b.ts': 'c\n' });
    const head = `Base: ${base}\n## How\n### src/a.ts\n### made.json\n`;
    const passed = await check(root, `${head}Like \`src/b.ts\`.\n`);
    expect(passed.code).toBe(EXIT_PASS);
    expect(passed.lines.slice(1)).toStrictEqual([
      'note: src/b.ts changed, and the plan only cites it.',
      'note: made.json changed, and it is generated.',
    ]);
    expect((await check(root, `${head}Like \`src/b.ts:1\`.\n`)).code).toBe(EXIT_FAILURE);
  });

  it('[PBC-04] the measures follow the verdict, keep the exit code and run for a request with no Base (valid)', async () => {
    const root = folder();
    const base = commit(root, {
      'src/a.ts': 'export const alpha = 1;\n',
      'src/b.ts': "import { alpha } from './a.ts';\nexport const beta = alpha;\n",
      'workspace.json': '{"targetDefaults":{"lint":{}}}\n',
      'log.md': '| DL-2 | decided (replaces DL-1) | row |\n',
      'tools/project.json': '{"name":"tools","targets":{"lint":{}}}\n',
      'test/a.spec.ts': "it('[USED-01] a', () => {});\n",
    });
    const plan = [
      `Base: ${base}`,
      '## Acceptance criteria',
      '1. Given a, then b.',
      '## How',
      '### src/a.ts',
      "As DL-1 says, `tools:gone` and `src/lost.ts` and it('[USED-01] b', () => {});",
    ].join('\n');
    const site = ['--measures', 'note', '--workspace', 'workspace.json', '--decisions', 'log.md'];
    const measured = await check(root, plan, site);
    expect(measured.code).toBe(EXIT_PASS);
    expect(measured.lines.slice(1)).toStrictEqual([
      `${MEASURE_PREFIX} 5 points to look at. A point refuses nothing: check it, then correct the plan or leave it.`,
      '- criterion 1 has no When',
      '- the path src/lost.ts is not on main',
      '- the project tools has no target gone',
      '- the test id [USED-01] is in use in test/a.spec.ts',
      '- DL-1 is replaced by DL-2, which the plan does not name',
      'plan-readers: src/a.ts has 1 reader that the plan does not list.',
      '  src/b.ts (imports ./a.ts)',
    ]);
    const bare = await check(root, plan, ['--measures', 'note']);
    expect(bare.lines[1]).toContain('3 points');
    const request = await check(root, 'Change `src/lost.ts`.', ['--measures', 'note']);
    expect(request.code).toBe(EXIT_FAILURE);
    expect(request.lines).toContain('- the path src/lost.ts is not on main');
    expect((await check(root, plan, ['--measures', 'off'])).lines).toHaveLength(1);
  });

  it('[PBC-3079-1] --repo with --file is a usage error, also with an empty value (invalid)', async () => {
    const root = folder();
    for (const repository of ['owner/name', '']) {
      expect(await check(root, 'x', ['--repo', repository])).toStrictEqual({
        code: EXIT_USAGE,
        lines: [USAGE],
      });
    }
  });

  it('[PBC-3079-2] [regression] --repo with --issue names the repository, and no --repo gives the default one (valid)', () => {
    expect(
      parseOptions(['--guide', 'g', '--issue', '5', '--repo', 'owner/name'])?.input,
    ).toStrictEqual({
      kind: 'issue',
      number: 5,
      repository: 'owner/name',
    });
    expect(parseOptions(['--guide', 'g', '--issue', '5'])?.input).toStrictEqual({
      kind: 'issue',
      number: 5,
      repository: 'better-effect/effect',
    });
  });

  it('[PBC-3079-3] a listed file with non-ASCII letters in its path counts as changed @DL-476 (invalid)', async () => {
    const root = folder();
    const base = commit(root, { 'src/maß.ts': 'before\n' });
    commit(root, { 'src/maß.ts': 'after\n' });
    const plan = `Base: ${base}\n## How\n### src/maß.ts\n`;
    expect(await check(root, plan)).toStrictEqual({
      code: EXIT_FAILURE,
      lines: [
        `plan-base-check: 1 listed file changed on main since the plan base ${base.slice(0, 8)}.`,
        'Fix: read each file on origin/main, update its block in the plan, then set "Base:" to the new sha.',
        '  src/maß.ts (changed in #7)',
        'Guide: g',
      ],
    });
  });

  it('[PBC-05] a wrong mode is a usage error, and a folder with no main gives one line of measures (exceptional)', async () => {
    const root = folder();
    expect(await check(root, 'x', ['--measures', 'all'])).toStrictEqual({
      code: EXIT_USAGE,
      lines: [USAGE],
    });
    const none = await check(root, 'x', ['--measures', 'note']);
    expect(none.code).toBe(EXIT_FAILURE);
    expect(none.lines.slice(1)).toStrictEqual([
      `${MEASURE_PREFIX} not run: origin/main cannot be read.`,
    ]);
  });
});
