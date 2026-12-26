import { afterEach, describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import { valueOf } from '@better-effect/tools-test-support/results';
import { EXIT_FAILURE, EXIT_PASS, EXIT_USAGE, planBaseCheck, planRefresh } from '../src/index.ts';
import type { Refresh } from '../src/index.ts';
import { commit, folder, git, removeFolders, text, write } from './support/repository.ts';

afterEach(() => {
  removeFolders();
});

const LINES = ['one', 'two', 'three', 'four', 'five'];
const DOWN = text(['zero', ...LINES]);
const PATCH = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n';

async function refreshed(root: string, plan: string, applies?: boolean): Promise<Refresh> {
  const proof = applies === undefined ? undefined : { patch: PATCH, applies };
  return valueOf(await run(planRefresh({ cwd: root, text: plan, proof })));
}

function started(): { readonly root: string; readonly base: string } {
  const root = folder();
  return { root, base: commit(root, { 'src/a.ts': text(LINES), 'src/b.ts': text(LINES) }) };
}

function bodyOf(refresh: Refresh): string {
  return refresh.case === 'mechanical' ? refresh.body : `no body: ${refresh.case}`;
}

function detailsOf(refresh: Refresh): readonly string[] {
  return refresh.case === 'real' ? refresh.details : [refresh.case];
}

describe('the refresh of a plan on a moved main: unit tests generated from this BDD description: Given a plan with a Base and a main that moved, When the tool refreshes the plan, Then a main with no change of a named file is no drift (PBR-01), a moved line gets the new Base and its new number and the rest of the text stays (PBR-02), a second refresh keeps the commit of the measurements (PBR-03), a changed file is real drift with its name (PBR-04), a proof patch that applies carries a changed file and a broken one is real drift (PBR-05), a value that the tool cannot write is real drift (PBR-06), a plan that cannot be compared is unread (PBR-07), and the command prints one line of JSON and refuses a half proof (PBR-08)', () => {
  it('[PBR-01] a main that did not move, or that changed no named file, is no drift (valid)', async () => {
    const { root, base } = started();
    const plan = `Base: ${base}\n## How\n### src/a.ts\n`;
    expect(await refreshed(root, plan)).toStrictEqual({ case: 'none', base, main: base });
    const main = commit(root, { 'src/c.ts': 'c\n' });
    expect(await refreshed(root, plan)).toStrictEqual({ case: 'none', base, main });
  });

  it('[PBR-02] a moved line gets the new Base and the new number, and other text stays (valid)', async () => {
    const { root, base } = started();
    const main = commit(root, { 'src/a.ts': DOWN });
    const plan = `**Base:** \`${base.slice(0, 10)}\`\r\n## How\r\n### src/a.ts:3\r\nSee \`src/a.ts:2-4\` and x/src/a.ts:3.\r\n\`\`\`\r\nlog 3\r\n\`\`\`\r\n`;
    const short = base.slice(0, 10);
    const note = `The runner moved this plan from ${short} to ${main}. It wrote the \`Base:\` line and each moved line number. The measurements of the plan ran on ${short}, or on the commit that they name.`;
    const got = await refreshed(root, plan);
    expect(bodyOf(got)).toBe(
      `**Base:** \`${main}\`\r\n\r\n${note}\r\n\r\n## How\r\n### src/a.ts:4\r\nSee \`src/a.ts:3-5\` and x/src/a.ts:3.\r\n\`\`\`\r\nlog 3\r\n\`\`\`\r\n`,
    );
  });

  it('[PBR-03] a second refresh keeps the commit that the measurements ran on, and a new Base of a planner replaces it (exceptional)', async () => {
    const { root, base } = started();
    const second = commit(root, { 'src/a.ts': DOWN });
    const once = bodyOf(await refreshed(root, `Base: ${base}\n## How\n### src/a.ts:3\n`));
    const third = commit(root, { 'src/a.ts': `zero\n${DOWN}` });
    const twice = bodyOf(await refreshed(root, once));
    expect(twice.split('\n')[0]).toBe(`Base: ${third}`);
    expect(twice).toContain(`The runner moved this plan from ${base} to ${third}.`);
    expect(twice.split('The runner moved this plan')).toHaveLength(2);
    expect(twice).toContain('### src/a.ts:5\n');
    const planned = once.replace(`Base: ${second}`, `Base: ${third}`);
    const last = commit(root, { 'src/a.ts': `zero\nzero\n${DOWN}` });
    expect(bodyOf(await refreshed(root, planned))).toContain(
      `The runner moved this plan from ${third} to ${last}.`,
    );
  });

  it('[PBR-04] other text at a named line, a file with no named line and a deleted file are real drift (invalid)', async () => {
    const { root, base } = started();
    commit(root, { 'src/a.ts': text(['one', '2', ...LINES.slice(2)]), 'src/b.ts': null });
    const plan = `Base: ${base}\n## How\n### src/a.ts:2\n### src/b.ts\n`;
    expect(await refreshed(root, plan)).toMatchObject({
      case: 'real',
      files: ['src/a.ts', 'src/b.ts'],
      details: [
        'src/a.ts (changed in #7, other text at line 2)',
        'src/b.ts (changed in #7, gone from main)',
      ],
    });
  });

  it('[PBR-05] a proof patch that applies carries a changed file of the patch, a broken one does not (valid, invalid)', async () => {
    const { root, base } = started();
    commit(root, { 'src/a.ts': DOWN });
    const plan = `Base: ${base}\n## How\n### src/a.ts\n`;
    expect((await refreshed(root, plan)).case).toBe('real');
    const carried = await refreshed(root, plan, true);
    expect(carried).toMatchObject({
      case: 'mechanical',
      notes: ['note: src/a.ts changed, and the proof patch still applies.'],
    });
    const named = `${plan}See \`src/a.ts:3\`.\n`;
    expect((await refreshed(root, named)).case).toBe('mechanical');
    expect(detailsOf(await refreshed(root, named, false))).toStrictEqual([
      'src/a.ts (the proof patch of the plan no longer applies)',
    ]);
    expect((await refreshed(root, `${plan}See \`src/a.ts:40\`.\n`, true)).case).toBe('real');
    expect(detailsOf(await refreshed(root, `Base: ${base}\n### src/b.ts\n`, false))).toStrictEqual([
      'src/a.ts (the proof patch of the plan no longer applies)',
    ]);
    commit(root, { 'src/a.ts': text(LINES), 'src/b.ts': DOWN });
    expect((await refreshed(root, `${plan}### src/b.ts\n`, true)).case).toBe('real');
  });

  it('[PBR-06] a measured value, a loose line number, a quoted line and a line of another commit are real drift (invalid)', async () => {
    const { root, base } = started();
    commit(root, { 'src/a.ts': DOWN });
    const head = `Base: ${base}\n## How\n### src/a.ts:3\n`;
    const measured =
      'src/a.ts (the plan holds a measured value of it that no tool can measure again)';
    const loose = 'src/a.ts (the plan names a line number of it in a form that no tool can move)';
    const quoted =
      'src/a.ts (the plan names a moved line of it in a quoted block or on another commit)';
    const cases: readonly (readonly [string, string])[] = [
      ['## 📏 Measurements\n### Runs\n| `a.ts` | 4 findings |\n', measured],
      ['Change lines 3 and 4.\n', loose],
      ['See `src/a.ts:3`, `4`.\n', loose],
      ['```\nsrc/a.ts:3 error\n```\n', quoted],
      ['It was at `src/a.ts:3` on the branch.\n', quoted],
    ];
    for (const [more, why] of cases) {
      expect(detailsOf(await refreshed(root, `${head}${more}`))).toStrictEqual([why]);
    }
    const safe = '### src/b.ts\nChange lines 3 and 4.\n## Measurements\n`b.ts`: 4 findings.\n';
    expect((await refreshed(root, `${head}${safe}`)).case).toBe('mechanical');
  });

  it('[PBR-07] a plan with no Base, a Base that is not on main and a clone with no main are unread (exceptional)', async () => {
    const { root, base } = started();
    expect(await refreshed(root, 'no plan\n')).toStrictEqual({
      case: 'unread',
      why: 'the plan has no "Base:" line',
    });
    const lost = 'a'.repeat(40);
    expect((await refreshed(root, `Base: ${lost}\n`)).case).toBe('unread');
    git(root, ['update-ref', '-d', 'refs/remotes/origin/main']);
    expect(await refreshed(root, `Base: ${base}\n`)).toStrictEqual({
      case: 'unread',
      why: 'there is no origin/main ref',
    });
  });

  it('[PBR-08] the command prints one line of JSON with exit 0, a half proof is a usage error and a lost patch fails (valid, invalid)', async () => {
    const { root, base } = started();
    const patch = write(root, 'proof.patch', PATCH);
    commit(root, { 'src/a.ts': DOWN });
    const source = () =>
      op('source')(async () => Promise.resolve(`Base: ${base}\n## How\n### src/a.ts\n`));
    const args = [
      '--guide',
      'g',
      '--file',
      'p',
      '--cwd',
      root,
      '--refresh',
      'on',
      '--proof',
      patch,
    ];
    const ran = async (more: readonly string[]) =>
      valueOf(await run(planBaseCheck([...args, ...more], source)));
    const { code, lines } = await ran(['--proof-state', 'applies']);
    expect(code).toBe(EXIT_PASS);
    expect(lines).toHaveLength(1);
    const parsed = parseJson(lines[0] ?? '');
    expect(parsed.kind === 'ok' && isRecord(parsed.value) ? parsed.value['case'] : '').toBe(
      'mechanical',
    );
    expect((await ran([])).code).toBe(EXIT_USAGE);
    expect((await ran(['--proof', `${patch}-lost`, '--proof-state', 'applies'])).code).toBe(
      EXIT_FAILURE,
    );
  });
});
