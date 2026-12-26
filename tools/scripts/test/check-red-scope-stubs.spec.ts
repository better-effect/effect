import { rmSync } from 'node:fs';
import { afterEach, describe, expect, it } from '@rstest/core';
import { addedLines } from '../red-scope-stubs.ts';
import { commit, expectEnding, makeRepo, tempDirs } from './support/pr-frozen.ts';
import { listedFiles, runRedScope } from './support/red-scope.ts';

const KERNEL_IMPORT = "import { notImplemented } from '@better-effect/kernel';\n";

const CORE_OP = 'packages/core/src/op.ts';

const TOOL_OP = 'tools/scripts/op.ts';

const CORE_BOX = 'packages/core/src/box.ts';

const CORE_OUTER = 'packages/core/src/outer.ts';

const CORE_TYPES = 'packages/core/src/types.d.ts';

const CORE_ARROW = 'packages/core/src/arrow.ts';

const CORE_TEST = 'packages/core/test/x.ts';

const CORE_SOURCE_TEST = 'packages/core/src/test/x.ts';

const CORE_JSON = 'packages/core/src/data.json';

const LOGIC_OP = 'export function op(a: number): number { return a + 1; }\n';

const ARROW_OP = 'export const op = (a: number): number => a + 1;\n';

const STUB_OP = `${KERNEL_IMPORT}export function op(): number {\n  return notImplemented();\n}\n`;

const LOGIC_MESSAGE = 'holds logic in a RED stub.';

const IMPORT_MESSAGE = 'uses notImplemented but does not import it.';

const NOT_CHECKED_MESSAGE = 'red-scope: the stub shape is not checked';

const STUB_GUIDE_LINE = 'Guide: ai-sdlc/repository/knowledge/stubs.md';

const CORE_CTX = 'packages/core/src/ctx.ts';

const CTX_HEAD =
  'export function run(ctx: Ctx, a: number): Ctx {\n  const bodyCtx = {\n    ...ctx,\n';

const CTX_TAIL = '  };\n  return bodyCtx;\n}\n';

function ctxSource(extra: string, imports: string): string {
  return `${imports}${CTX_HEAD}${extra}${CTX_TAIL}`;
}

function logicLines(output: string): readonly string[] {
  return output.split('\n').filter((line) => line.includes(LOGIC_MESSAGE));
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-red-scope reports logic that a RED commit adds to a function body', () => {
  it('[RSS-01] a function with logic in packages/*/src is reported with its file, line, header and fix (invalid)', () => {
    const repo = makeRepo({ red: { [CORE_OP]: LOGIC_OP } });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${CORE_OP}:1 ${LOGIC_MESSAGE}`);
    expect(result.output).toContain('Fix: replace the body with the stub. GREEN writes the logic.');
    expect(result.output).toContain(
      '  export function op(a: number): number { return notImplemented(); }',
    );
    expect(result.output).toContain(STUB_GUIDE_LINE);
  });

  it('[RSS-02] a function with logic in tools/scripts is reported the same way (invalid)', () => {
    const repo = makeRepo({ red: { [TOOL_OP]: LOGIC_OP } });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${TOOL_OP}:1 ${LOGIC_MESSAGE}`);
    expect(result.output).toContain(STUB_GUIDE_LINE);
  });

  it('[RSS-03] [regression] a stub body with the kernel import passes (valid)', () => {
    const repo = makeRepo({ red: { [CORE_OP]: STUB_OP } });
    const result = runRedScope(repo, [repo.redSha]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LOGIC_MESSAGE);
    expect(result.output).not.toContain(IMPORT_MESSAGE);
  });

  it('[RSS-04] [regression] a constant typed with the final signature and set to notImplemented passes (valid)', () => {
    const repo = makeRepo({
      red: {
        [CORE_OP]: `${KERNEL_IMPORT}export const load: (id: string) => Promise<string> = notImplemented;\n`,
      },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LOGIC_MESSAGE);
  });

  it('[RSS-05] [regression] a RED commit that changes only the header of a function, on its own line, passes (valid)', () => {
    const base = 'export function op(a: number): number {\n  return a + 1;\n}\n';
    const changed = 'export function op(a: number): number | string {\n  return a + 1;\n}\n';
    const repo = makeRepo({ base: { [CORE_OP]: base }, red: { [CORE_OP]: changed } });
    const result = runRedScope(repo, [repo.redSha]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LOGIC_MESSAGE);
  });

  it('[RSS-06] a stub body without the kernel import is reported with the import fix (invalid)', () => {
    const repo = makeRepo({
      red: { [CORE_OP]: 'export function op(): number {\n  return notImplemented();\n}\n' },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${CORE_OP} ${IMPORT_MESSAGE}`);
    expect(result.output).toContain(
      "Fix: add the import at the top of the file.\n  import { notImplemented } from '@better-effect/kernel';",
    );
    expect(result.output).toContain(STUB_GUIDE_LINE);
  });

  it('[RSS-07] [regression] an arrow with an expression body, a constructor, an accessor and a method with logic are each reported (invalid)', () => {
    const box = [
      'export class Box {',
      '  readonly value: number;',
      '  constructor(value: number) {',
      '    this.value = value + 1;',
      '  }',
      '  get size(): number {',
      '    return 2;',
      '  }',
      '  inc(): number {',
      '    return this.value;',
      '  }',
      '}',
      '',
    ].join('\n');
    const repo = makeRepo({
      red: { [CORE_OP]: LOGIC_OP, [CORE_BOX]: box, [CORE_ARROW]: ARROW_OP },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${CORE_BOX}:3 ${LOGIC_MESSAGE}`);
    expect(result.output).toContain(`red-scope: ${CORE_OP}:1 ${LOGIC_MESSAGE}`);
    expect(result.output).toContain(`red-scope: ${CORE_BOX}:6 ${LOGIC_MESSAGE}`);
    expect(result.output).toContain(`red-scope: ${CORE_BOX}:9 ${LOGIC_MESSAGE}`);
    expect(result.output).toContain(`red-scope: ${CORE_ARROW}:1 ${LOGIC_MESSAGE}`);
    expect(logicLines(result.output)).toHaveLength(5);
  });

  it('[RSS-08] a nested arrow with logic is reported once, and its enclosing stub is not (edge)', () => {
    const base = `${KERNEL_IMPORT}export function outer(): () => number {\n  return notImplemented();\n}\n`;
    const changed = `${KERNEL_IMPORT}export function outer(): () => number {\n  const inner = (): number => 1 + 1;\n  return notImplemented();\n}\n`;
    const repo = makeRepo({ base: { [CORE_OUTER]: base }, red: { [CORE_OUTER]: changed } });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${CORE_OUTER}:3 ${LOGIC_MESSAGE}`);
    expect(logicLines(result.output)).toHaveLength(1);
    expect(result.output).not.toContain(`${CORE_OUTER}:2 ${LOGIC_MESSAGE}`);
  });

  it('[RSS-09] a RED repair after GREEN commits is not stub-checked, and one line says so (valid, edge)', () => {
    const repo = makeRepo();
    commit(repo.cwd, 'test(tools): x red', { [CORE_OP]: STUB_OP });
    commit(repo.cwd, 'feat(tools): implement', { [CORE_OP]: LOGIC_OP });
    const sha = commit(repo.cwd, 'test(tools): x repair red', { 'pkg/test/a.spec.ts': 'repair\n' });
    const result = runRedScope(repo, [sha]);
    expectEnding(result, 0, NOT_CHECKED_MESSAGE);
    expect(result.output).not.toContain(LOGIC_MESSAGE);
    expect(listedFiles(result)).toEqual([]);
  });

  it('[RSS-10] [regression] a declaration file and a file outside the stub scope are not parsed for the stub shape (edge)', () => {
    const repo = makeRepo({
      base: { [CORE_JSON]: '{}\n' },
      red: {
        [CORE_TYPES]: LOGIC_OP,
        [CORE_TEST]: LOGIC_OP,
        [CORE_SOURCE_TEST]: LOGIC_OP,
        [CORE_JSON]: `{}\n${LOGIC_OP}`,
      },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LOGIC_MESSAGE);
  });

  it('[RSS-11] addedLines gives the line numbers of each hunk, and none for a hunk with no added lines (valid, edge)', () => {
    expect(addedLines('@@ -3,0 +4,2 @@\n')).toEqual([4, 5]);
    expect(addedLines('@@ -1 +1 @@\n')).toEqual([1]);
    expect(addedLines('@@ -7 +7,0 @@\n')).toEqual([]);
  });

  it('[RSS-12] [regression] a one-line function whose return type changes passes, and one with an expression body passes too (valid, edge)', () => {
    const base = [
      'export const op = (a: number): number => a + 1;',
      'export function two(a: number): number { return a + 2; }',
      '',
    ].join('\n');
    const changed = [
      'export const op = (a: number): number | string => a + 1;',
      'export function two(a: number): number | string { return a + 2; }',
      '',
    ].join('\n');
    const repo = makeRepo({ base: { [CORE_OP]: base }, red: { [CORE_OP]: changed } });
    const result = runRedScope(repo, [repo.redSha]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LOGIC_MESSAGE);
  });

  it('[RSS-13] an added property set to notImplemented inside a function with logic passes (valid)', () => {
    const repo = makeRepo({
      base: { [CORE_CTX]: ctxSource('', KERNEL_IMPORT) },
      red: { [CORE_CTX]: ctxSource('    yield: notImplemented,\n', KERNEL_IMPORT) },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expect(result.status).toBe(0);
    expect(result.output).not.toContain(LOGIC_MESSAGE);
    expect(result.output).not.toContain(IMPORT_MESSAGE);
  });

  it('[RSS-14] [regression] an added property whose value is an arrow or a call is reported (invalid)', () => {
    const arrow = makeRepo({
      base: { [CORE_CTX]: ctxSource('', KERNEL_IMPORT) },
      red: { [CORE_CTX]: ctxSource('    yield: () => 2,\n', KERNEL_IMPORT) },
    });
    const arrowResult = runRedScope(arrow, [arrow.redSha]);
    expectEnding(arrowResult, 1, `red-scope: ${CORE_CTX}:5 ${LOGIC_MESSAGE}`);

    const call = makeRepo({
      base: { [CORE_CTX]: ctxSource('', KERNEL_IMPORT) },
      red: { [CORE_CTX]: ctxSource('    yield: notImplemented(),\n', KERNEL_IMPORT) },
    });
    const callResult = runRedScope(call, [call.redSha]);
    expectEnding(callResult, 1, `red-scope: ${CORE_CTX}:2 ${LOGIC_MESSAGE}`);
  });

  it('[RSS-15] [regression] a stub property and a line of logic in the same function report the function once (edge)', () => {
    const red = `${KERNEL_IMPORT}${CTX_HEAD}    yield: notImplemented,\n  };\n  return { ...bodyCtx, a };\n}\n`;
    const repo = makeRepo({
      base: { [CORE_CTX]: ctxSource('', KERNEL_IMPORT) },
      red: { [CORE_CTX]: red },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${CORE_CTX}:2 ${LOGIC_MESSAGE}`);
    expect(logicLines(result.output)).toHaveLength(1);
  });

  it('[RSS-16] a stub property without the kernel import is reported as a missing import only (invalid)', () => {
    const repo = makeRepo({
      base: { [CORE_CTX]: ctxSource('', '') },
      red: { [CORE_CTX]: ctxSource('    yield: notImplemented,\n', '') },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${CORE_CTX} ${IMPORT_MESSAGE}`);
    expect(result.output).not.toContain(LOGIC_MESSAGE);
  });

  it('[RSS-17] a stub property that shares its line with an arrow property reports the arrow once (invalid, edge)', () => {
    const repo = makeRepo({
      base: { [CORE_CTX]: ctxSource('', KERNEL_IMPORT) },
      red: { [CORE_CTX]: ctxSource('    yield: notImplemented, next: () => 2,\n', KERNEL_IMPORT) },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${CORE_CTX}:5 ${LOGIC_MESSAGE}`);
    expect(logicLines(result.output)).toHaveLength(1);
  });

  it('[RSS-18] [regression] a stub property with a computed key that calls a function is reported (invalid)', () => {
    const repo = makeRepo({
      base: { [CORE_CTX]: ctxSource('', KERNEL_IMPORT) },
      red: { [CORE_CTX]: ctxSource('    [getKey()]: notImplemented,\n', KERNEL_IMPORT) },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${CORE_CTX}:2 ${LOGIC_MESSAGE}`);
    expect(logicLines(result.output)).toHaveLength(1);
  });

  it('[RSS-19] [regression] a stub property is reported when the file declares its own notImplemented (invalid, edge)', () => {
    const declaration = 'const notImplemented = (): number => 2;\n';
    const repo = makeRepo({
      base: { [CORE_CTX]: ctxSource('', `${KERNEL_IMPORT}${declaration}`) },
      red: {
        [CORE_CTX]: ctxSource('    yield: notImplemented,\n', `${KERNEL_IMPORT}${declaration}`),
      },
    });
    const result = runRedScope(repo, [repo.redSha]);
    expectEnding(result, 1, `red-scope: ${CORE_CTX}:3 ${LOGIC_MESSAGE}`);
    expect(logicLines(result.output)).toHaveLength(1);
  });
});
