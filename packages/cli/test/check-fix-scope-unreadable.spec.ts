import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { resolveScope } from '../src/check/fix-agent-scope.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';
import { promiseOfOp } from '../src/airlocks/op-promise.ts';

afterAll(cleanupProjects);

async function loopIn(dir: string): Promise<void> {
  await symlink('second', join(dir, 'first'));
  await symlink('first', join(dir, 'second'));
}

describe('check --fix scope with a path the file system cannot read', () => {
  it('[ACL-34] a file argument that is a symlink loop is refused with its error code', async () => {
    const dir = await makeProject({ 'src/a.ts': 'export const a = 1;\n' });
    await loopIn(dir);

    const scope = await promiseOfOp(resolveScope(await projectInfo(dir), realPorts, ['first']));

    expect(scope).toStrictEqual({
      ok: false,
      line: 'check --fix: first cannot be read (ELOOP); nothing was written',
    });
  });

  it('[ACL-35] a file argument whose name is too long is refused, not an internal error', async () => {
    const dir = await makeProject({});
    const name = 'x'.repeat(5000);

    const scope = await promiseOfOp(resolveScope(await projectInfo(dir), realPorts, [name]));

    expect(scope).toStrictEqual({
      ok: false,
      line: `check --fix: ${name} cannot be read (ENAMETOOLONG); nothing was written`,
    });
  });

  it('[ACL-42] a readable file argument and a missing one keep their earlier answers [regression]', async () => {
    const dir = await makeProject({ 'src/a.ts': 'export const a = 1;\n' });
    const project = await projectInfo(dir);

    expect(await promiseOfOp(resolveScope(project, realPorts, ['src/a.ts']))).toStrictEqual({
      ok: true,
      scope: ['src/a.ts'],
    });
    expect(await promiseOfOp(resolveScope(project, realPorts, ['src/missing.ts']))).toStrictEqual({
      ok: false,
      line: 'check --fix: src/missing.ts does not exist; nothing was written',
    });
  });
});
