import { afterAll, describe, expect, it } from '@rstest/core';
import { repairLoop } from '../src/repair.ts';
import type { Exec, ExecResult, Ports } from '../src/ports.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

const OUTER = "export const main = op<{ errors: Missing }>('main')(async ({ use }) => {";

const source = (pattern: string, callee: string): string =>
  [
    "import { op } from '@better-effect/core';",
    "class NotFound extends Error { override readonly name = 'NotFound' as const; }",
    "class Missing extends Error { override readonly name = 'Missing' as const; }",
    'export const load = (id: string) =>',
    "  op<{ errors: NotFound }>('load')(async ({ fail }) => fail(new NotFound(id)));",
    OUTER,
    `  const inner = op<{ errors: never }>('inner')(async (${pattern}) => ${callee}(load('x')));`,
    '  return await use(inner);',
    '});',
    '',
  ].join('\n');

const MESSAGE = 'scripted type error';

async function linkedProject(text: string): Promise<string> {
  const dir = await makeProject({ 'src/a.ts': text, 'package.json': '{"type":"module"}' });
  await linkWorkspace(dir, ['core']);
  return dir;
}

function scriptedTsc(text: string): Ports {
  const index = text.indexOf("load('x')));");
  const before = text.slice(0, index).split('\n');
  const at = `${String(before.length)},${String((before.at(-1) ?? '').length + 1)}`;
  const outputs = [`src/a.ts(${at}): error TS2345: ${MESSAGE}\n`, ''];
  let calls = 0;
  const exec: Exec = {
    run: async (): Promise<ExecResult> => {
      const stdout = outputs[Math.min(calls, outputs.length - 1)] ?? '';
      calls += 1;
      return Promise.resolve({ code: stdout === '' ? 0 : 2, stdout, stderr: '' });
    },
  };
  return { ...realPorts, exec };
}

describe('repair over a renamed use (T-1391)', () => {
  it('[T-1391] a call of the renamed member widens the nested op', async () => {
    const text = source('{ use: use2 }', 'use2');
    const dir = await linkedProject(text);
    const result = await promiseOfOp(repairLoop(await projectInfo(dir), scriptedTsc(text)));
    const after = await readFileText(dir, 'src/a.ts');
    expect(after).toMatch(
      /op<\{ errors: ErrorOf<ReturnType<typeof load>> \}>\('inner'\)\(async \(\{ use: use2 \}\)/,
    );
    expect(after).toContain(OUTER);
    expect(result.changedFiles).toStrictEqual(['src/a.ts']);
    expect(result.remaining).toStrictEqual([]);
  });

  it('[T-1391][regression] a name no context parameter binds to use is not read (invalid)', async () => {
    const text = source('{ fail: use2 }', 'use2');
    const dir = await linkedProject(text);
    const result = await promiseOfOp(repairLoop(await projectInfo(dir), scriptedTsc(text)));
    expect(await readFileText(dir, 'src/a.ts')).toBe(text);
    expect(result.changedFiles).toStrictEqual([]);
    expect(result.remaining.length).toBeGreaterThan(0);
  });
});
