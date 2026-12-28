import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/kernel';
import type { ExecError } from '@better-effect/zf-model';
import type { Exec, ExecInput, ExecOutput } from '@better-effect/zf-ports';
import type { ExecRule } from '@better-effect/zf-testkit';
import { everyOne } from '../src/gate-lanes.ts';
import { NO_TASKS_BEFORE } from '../src/gate-lint-parts.ts';
import { RED_REPOSITORY_COMMAND } from '../src/gate-ci-names.ts';
import { LINT_TYPES_AFFECTED_COMMAND, LINT_TYPES_REPOSITORY_COMMAND } from '../src/gate-parse.ts';
import { runGates } from '../src/gates.ts';
import type { GateDeps, GateResult } from '../src/gates.ts';
import { setup } from './support/gate-bench.ts';
import type { Setup } from './support/gate-bench.ts';

const PARTS: NonNullable<GateDeps['lintParts']> = { beside: true, alone: ['^apps/'] };
const GREEN = { localGates: ['clean-tree', 'has-commits', 'lint-types'] };
const RED = {
  state: 'red',
  localGates: ['clean-tree', 'has-commits', 'vocabulary', 'red-lint-types', 'red-repository'],
} as const;
const CHANGED = { diff: 'packages/a/src/a.ts\n' };
const WEBSITE = { diff: 'packages/a/src/a.ts\napps/site/src/b.ts\n' };
const REPOSITORY = ['pnpm', 'nx', 'run-many', '-t', 'format-check,changed-lint'];
const AFFECTED = ['pnpm', 'nx', 'affected', '-t', 'lint,typecheck'];
const TURNS = 50;

async function turns(): Promise<void> {
  for (let turn = 0; turn < TURNS; turn += 1) await Promise.resolve();
}

function failing(match: readonly string[], task: string, lines: readonly string[]): ExecRule {
  const stdout = [
    `> nx run ${task}`,
    ...lines,
    ' NX   Running targets for 2 projects failed',
    'Failed tasks:',
    `- ${task}`,
  ].join('\n');
  return { match: [...match], output: { code: 1, stdout } };
}

function targetOf(input: ExecInput): string {
  return input.args[input.args.indexOf('-t') + 1] ?? '';
}

async function gated(over: Setup, slow: string = 'none') {
  const made = setup({ git: CHANGED, input: GREEN, lintParts: PARTS, ...over });
  const open = new Set<string>();
  const seen: string[][] = [];
  const exec: Exec = (input) =>
    op<{ errors: ExecError }>('watched-exec')(async (ctx): Promise<ExecOutput> => {
      const target = targetOf(input);
      open.add(target);
      seen.push([...open].toSorted((one, two) => one.localeCompare(two)));
      try {
        await turns();
        if (target === slow) await turns();
        return await ctx.use(made.deps.exec(input));
      } finally {
        open.delete(target);
      }
    });
  const done = await run(runGates({ ...made.deps, exec }, made.input));
  const result: GateResult = done.kind === 'ok' ? done.value : { kind: 'failed', cause: done.kind };
  return { made, result, seen, commands: made.exec.calls };
}

function whatsOf(result: GateResult): readonly string[] {
  return result.kind === 'follow-up' ? result.findings.map((found) => found.what) : [];
}

describe('the parts of a lint gate beside each other: unit tests generated from this BDD description: Given the key lintParts, When a gate that lints and checks types runs, Then the repository part and the affected part of lint-types are open at the same time (GLP-01), the repository part runs no task before its own and waits in the queue under its own name with the time limit of the gate (GLP-02), the findings of both parts come back in one follow-up in the old order, whichever ends first (GLP-03), no key, a change of the website and an unread diff keep the old row and the old commands (GLP-04, GLP-05), a pattern that cannot be read keeps the row (GLP-06), red-lint-types and red-repository share the tree in lanes while vocabulary never does (GLP-07), and never for a change of the website (GLP-08), type errors and lint errors both show when there are more than eight (GLP-09), a stop ends the gate as a stop (GLP-10), the values of the works keep their order and a defect is not lost (GLP-11), a tool fault of one part is no pass when the other part passes, and a finding of the other part wins over it (GLP-12), and a part over the time limit leaves a note and keeps no pass (GLP-13), and an error of red-lint-types comes back with its file, line and message (GLP-14)', () => {
  it('[GLP-01] both parts are open at the same time, also when a round has lanes (valid)', async () => {
    const both = ['format-check,changed-lint', 'lint,typecheck'];
    const plain = await gated({});
    expect(plain.result.kind).toBe('pass');
    expect(plain.seen).toContainEqual(both);
    const lanes = await gated({ lanes: [['lint-types']] });
    expect(lanes.result.kind).toBe('pass');
    expect(lanes.seen).toContainEqual(both);
  });

  it('[GLP-02] the repository part runs without the tasks before it and has its own name in the queue, and the affected part keeps its command and name (valid)', async () => {
    const { commands, made } = await gated({});
    const asked = commands.map((call) => [call.gate, ...call.args]);
    expect(asked).toContainEqual([
      'lint-types-repository',
      ...LINT_TYPES_REPOSITORY_COMMAND.slice(1),
      NO_TASKS_BEFORE,
    ]);
    expect(asked).toContainEqual(['lint-types', ...LINT_TYPES_AFFECTED_COMMAND.slice(1)]);
    expect(commands.map((call) => call.heavy)).toStrictEqual([true, true]);
    const limit = made.deps.times('lint-types').limitMinutes * 60_000;
    expect(commands.map((call) => call.timeout)).toStrictEqual([limit, limit]);
  });

  it('[GLP-03] the findings of both parts come back in one follow-up in the old order, whichever part ends first (invalid)', async () => {
    const rules = [
      failing(REPOSITORY, 'tools:format-check', ['a.ts (4ms)']),
      failing(AFFECTED, 'a:typecheck', ['a.ts(1,1): error TS2322: no']),
    ];
    for (const slow of ['format-check,changed-lint', 'lint,typecheck']) {
      const { result } = await gated({ rules }, slow);
      const whats = whatsOf(result);
      expect(whats).toHaveLength(2);
      expect(whats[0]).toContain('tools:format-check');
      expect(whats[1]).toBe('a.ts:1:1: TS2322: no');
    }
  });

  it('[GLP-04] with no key and with the key off the parts run in a row with the old commands (valid)', async () => {
    for (const over of [{}, { lintParts: { beside: false, alone: [] } }]) {
      const made = setup({ git: CHANGED, input: GREEN, ...over });
      const done = await run(runGates(made.deps, made.input));
      expect(done).toMatchObject({ kind: 'ok', value: { kind: 'pass' } });
      expect(made.exec.calls.map((call) => [call.gate, call.command, ...call.args])).toStrictEqual([
        ['lint-types', ...LINT_TYPES_REPOSITORY_COMMAND],
        ['lint-types', ...LINT_TYPES_AFFECTED_COMMAND],
      ]);
    }
  });

  it('[GLP-05] a change of the website and a diff that cannot be read keep the row, because both parts could make the content types (invalid, exceptional)', async () => {
    const website = await gated({ git: WEBSITE });
    const unread = await gated({
      tweak: (git) => {
        git.failNext('diff', 'fatal: bad revision', 'git diff failed');
        return git;
      },
    });
    for (const { result, seen, commands } of [website, unread]) {
      expect(result.kind).toBe('pass');
      expect(seen.every((open) => open.length === 1)).toBe(true);
      expect(commands.flatMap((call) => call.args)).not.toContain(NO_TASKS_BEFORE);
    }
  });

  it('[GLP-06] a pattern that is no expression keeps the row (exceptional)', async () => {
    const { result, seen } = await gated({ lintParts: { beside: true, alone: ['('] } });
    expect(result.kind).toBe('pass');
    expect(seen.every((open) => open.length === 1)).toBe(true);
  });

  it('[GLP-07] red-lint-types and red-repository run beside each other in two lanes, and vocabulary runs beside none of them (valid)', async () => {
    const lanes = [['red-lint-types'], ['red-repository'], ['vocabulary']];
    const { result, seen, commands } = await gated({ input: RED, lanes });
    expect(result.kind).toBe('pass');
    expect(seen).toContainEqual(['format-check,changed-lint', 'lint,typecheck,build']);
    const withVocabulary = seen.filter((open) => open.includes('vocabulary'));
    expect(withVocabulary).toStrictEqual([['vocabulary']]);
    expect(commands.map((call) => call.args)).toContainEqual([
      ...RED_REPOSITORY_COMMAND.slice(1),
      NO_TASKS_BEFORE,
    ]);
  });

  it('[GLP-08] with a change of the website or with no key the red gates hold the tree one at a time with the old commands (invalid)', async () => {
    const lanes = [['red-lint-types'], ['red-repository']];
    for (const over of [{ git: WEBSITE }, { lintParts: { beside: false, alone: [] } }]) {
      const { result, seen, commands } = await gated({ input: RED, lanes, ...over });
      expect(result.kind).toBe('pass');
      expect(seen.every((open) => open.length === 1)).toBe(true);
      expect(commands.map((call) => call.args)).toContainEqual(RED_REPOSITORY_COMMAND.slice(1));
    }
  });

  it('[GLP-09] type errors and lint errors both show when one kind alone fills the eight lines, and one kind alone keeps all eight (invalid)', async () => {
    const lint = Array.from(
      { length: 12 },
      (_, at) => `a.ts:${String(at + 1)}:1: error eslint(x): no`,
    );
    const types = Array.from(
      { length: 2 },
      (_, at) => `b.ts(${String(at + 1)},1): error TS2322: no`,
    );
    const mixed = whatsOf(
      (await gated({ rules: [failing(AFFECTED, 'a:lint', [...lint, ...types])] })).result,
    );
    expect(mixed.filter((what) => what.includes('TS2322'))).toHaveLength(2);
    expect(mixed.filter((what) => what.includes('eslint(x)'))).toHaveLength(6);
    expect(mixed).toContain('and 6 more errors in the log');
    const alone = whatsOf((await gated({ rules: [failing(AFFECTED, 'a:lint', lint)] })).result);
    expect(alone.filter((what) => what.includes('eslint(x)'))).toHaveLength(8);
  });

  it('[GLP-10] a stop while both parts run ends the gate as a stop and not as a pass (exceptional)', async () => {
    const made = setup({ git: CHANGED, input: GREEN, lintParts: PARTS });
    const stopped = (): boolean => made.exec.calls.length > 0;
    const done = await run(runGates(made.deps, { ...made.input, stopped }));
    expect(done).toMatchObject({
      kind: 'ok',
      value: { kind: 'failed', cause: 'stopped-by-a-person' },
    });
  });

  it('[GLP-11] the values keep the order of the works, no work gives none, and a defect ends the wait (valid, exceptional)', async () => {
    const late = op('late')(async () => {
      await turns();
      return 'late';
    });
    const early = op('early')(async () => Promise.resolve('early'));
    const broken = op('broken')(async (): Promise<string> => Promise.reject(new Error('a defect')));
    expect(await run(everyOne([late, early]))).toMatchObject({ value: ['late', 'early'] });
    expect(await run(everyOne([]))).toMatchObject({ kind: 'ok', value: [] });
    expect((await run(everyOne([early, broken]))).kind).toBe('defect');
  });

  it('[GLP-12] a tool fault of either part is no pass when the other part passes, and a finding of the other part wins over it (invalid, exceptional)', async () => {
    const parts = [REPOSITORY, AFFECTED];
    for (const [at, match] of parts.entries()) {
      const missing: ExecRule = { match: [...match], error: 'not-installed' };
      const { result } = await gated({ rules: [missing] });
      expect(result.kind === 'failed' ? result.cause : '').toContain('gate-tool-fault: lint-types');
      const other = parts[1 - at] ?? [];
      const found = failing(other, 'a:typecheck', ['a.ts(1,1): error TS2322: no']);
      const both = await gated({ rules: [missing, found] });
      expect(whatsOf(both.result)).toStrictEqual(['a.ts:1:1: TS2322: no']);
    }
  });

  it('[GLP-13] a part over the time limit gives a pass with a note for CI, and a finding of the other part still comes back (exceptional)', async () => {
    const late: ExecRule = { match: [...REPOSITORY], error: 'timeout' };
    const { result, made } = await gated({ rules: [late] });
    expect(result.kind === 'pass' ? result.notes.join('; ') : '').toContain('so CI decides');
    const events = made.log.events.filter((event) => event.event === 'gate-over-limit');
    expect(events).toMatchObject([{ detail: { logs: ['lint-types-repository'] } }]);
    const found = failing(AFFECTED, 'a:typecheck', ['a.ts(1,1): error TS2322: no']);
    const both = await gated({ rules: [late, found] });
    expect(whatsOf(both.result)).toStrictEqual(['a.ts:1:1: TS2322: no']);
  });

  it('[GLP-14] an error of red-lint-types comes back with its file, line and message, and a task with no such line with its name (invalid)', async () => {
    const input = {
      state: 'red',
      localGates: ['clean-tree', 'has-commits', 'red-lint-types'],
    } as const;
    const line = 'packages/a/src/a.ts(3,5): error TS2322: Type string is not assignable';
    const typed = await gated({
      input,
      rules: [failing(AFFECTED.slice(0, 4), 'a:typecheck', [line])],
    });
    expect(typed.result).toMatchObject({ kind: 'follow-up', gate: 'red-lint-types' });
    expect(whatsOf(typed.result).join(' ')).toContain('packages/a/src/a.ts:3:5: TS2322');
    const build = await gated({
      input,
      rules: [failing(AFFECTED.slice(0, 4), 'a:build', ['no entry file'])],
    });
    expect(whatsOf(build.result).join(' ')).toContain('failed task a:build');
  });
});
