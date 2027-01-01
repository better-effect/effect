import { symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { selectedScope } from '../src/check/fix-selected-scope.ts';
import { cleanupProjects, makeProject, projectInfo, realPorts } from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

afterAll(cleanupProjects);

async function loopIn(dir: string): Promise<void> {
  await symlink('second', join(dir, 'first'));
  await symlink('first', join(dir, 'second'));
}

describe('check --fix scope with a path the file system cannot read', () => {
  it('[ACL-34] a file argument that is a symlink loop is refused with its error code', async () => {
    const dir = await makeProject({ 'src/a.ts': 'export const a = 1;\n' });
    await loopIn(dir);

    const scope = await valueOfOp(selectedScope(await projectInfo(dir), realPorts, ['first']));

    expect(scope).toStrictEqual({
      kind: 'failure',
      error: 'check --fix: first cannot be read (ELOOP); nothing was written',
    });
  });

  it('[ACL-35] a file argument whose name is too long is refused, not an internal error', async () => {
    const dir = await makeProject({});
    const name = 'x'.repeat(5000);

    const scope = await valueOfOp(selectedScope(await projectInfo(dir), realPorts, [name]));

    expect(scope).toStrictEqual({
      kind: 'failure',
      error: `check --fix: ${name} cannot be read (ENAMETOOLONG); nothing was written`,
    });
  });

  it('[ACL-42] a readable file argument and a missing one keep their earlier answers', async () => {
    const dir = await makeProject({ 'src/a.ts': 'export const a = 1;\n' });
    const project = await projectInfo(dir);

    expect(await valueOfOp(selectedScope(project, realPorts, ['src/a.ts']))).toStrictEqual({
      kind: 'ok',
      value: ['src/a.ts'],
    });
    expect(await valueOfOp(selectedScope(project, realPorts, ['src/missing.ts']))).toStrictEqual({
      kind: 'failure',
      error: 'check --fix: src/missing.ts does not exist; nothing was written',
    });
  });
});
