import { describe, expect, it } from '@rstest/core';
import { portablePathsOf } from '../src/upgrade/portable-paths.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

const PROJECT = '/work/app';

async function scrubbed(value: unknown): Promise<string> {
  const portable = await valueOfOp(portablePathsOf(PROJECT, fakeWorld().ports));
  return portable.scrubJSON(JSON.stringify(value));
}

describe('portable scrubJSON', () => {
  it('[PS-01] makes an absolute project path inside a JSON string value relative', async () => {
    const parsed: unknown = JSON.parse(await scrubbed({ file: `${PROJECT}/src/a.ts` }));
    expect(parsed).toStrictEqual({ file: 'src/a.ts' });
  });

  it('[PS-02] rewrites an absolute path used as a JSON key', async () => {
    const parsed: unknown = JSON.parse(await scrubbed({ [`${PROJECT}/x`]: 1 }));
    expect(parsed).toStrictEqual({ x: 1 });
  });

  it('[PS-03] leaves a JSON text without an absolute path unchanged', async () => {
    const value = { name: 'app', list: ['a', 'b'], count: 3, nested: { ok: true, none: null } };
    expect(await scrubbed(value)).toBe(JSON.stringify(value));
  });

  it('[PS-04] keeps the text valid JSON when it rewrites several paths', async () => {
    const text = await scrubbed({
      a: [`${PROJECT}/one.ts`, `${PROJECT}/two.ts`],
      b: { [`${PROJECT}/k`]: PROJECT },
    });
    expect(JSON.parse(text)).toStrictEqual({ a: ['one.ts', 'two.ts'], b: { k: '.' } });
  });

  it('[PS-05] keeps the text valid JSON when a path ends a string that holds quotes', async () => {
    const text = await scrubbed({ note: `moved to "${PROJECT}"` });
    expect(JSON.parse(text)).toStrictEqual({ note: 'moved to "."' });
  });

  it('[PS-06] keeps a sibling directory whose name starts like the project out of the project', async () => {
    const parsed: unknown = JSON.parse(await scrubbed({ file: `${PROJECT}-other/src/a.ts` }));
    expect(parsed).toStrictEqual({ file: '../app-other/src/a.ts' });
  });

  it('[PS-07] makes a Windows path in escaped JSON relative and keeps the text valid', async () => {
    const windows = 'C:\\Users\\jane\\proj';
    const portable = await valueOfOp(portablePathsOf(windows, fakeWorld().ports));
    const text = portable.scrubJSON(
      JSON.stringify({ file: `${windows}\\src\\a.ts`, [`${windows}\\x`]: 1 }),
    );
    expect(text).not.toContain('jane');
    expect(JSON.parse(text)).toStrictEqual({ file: 'src\\a.ts', x: 1 });
  });

  it('[PS-08] turns the before-worktree directory into <before> and keeps the project path relative', async () => {
    const portable = await valueOfOp(
      portablePathsOf(PROJECT, fakeWorld().ports, {
        root: '/tmp/be-before-1',
        path: '/tmp/be-before-1/lambda',
      }),
    );
    const text = portable.scrubJSON(
      JSON.stringify({ a: '/tmp/be-before-1/lambda/dist/a.js', b: `${PROJECT}/src/a.ts` }),
    );
    expect(JSON.parse(text)).toStrictEqual({ a: '<before>/dist/a.js', b: 'src/a.ts' });
  });

  it('[PS-09] makes a path that follows an escaped newline relative', async () => {
    const text = await scrubbed({ message: `error\n${PROJECT}/src/a.ts` });
    expect(text).toBe('{"message":"error\\nsrc/a.ts"}');
  });

  it('[PS-10] keeps an escaped newline that follows a path', async () => {
    const text = await scrubbed({ message: `cannot read ${PROJECT}\nnext` });
    expect(text).toBe('{"message":"cannot read .\\nnext"}');
  });
});
