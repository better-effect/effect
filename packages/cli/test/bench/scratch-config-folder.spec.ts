import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { measureWorkersBundle } from '../../src/bench/workers.ts';
import type { Ports } from '../../src/ports.ts';
import { valueOfOp } from '../support/op-value.ts';
import { cleanupProjects, makeProject, realPorts } from '../support/project.ts';

const NAMES = ['wrangler.json', 'wrangler.jsonc', 'wrangler.toml'];

async function probe(path: string): Promise<{ kind: string; calls: number }> {
  let calls = 0;
  const ports: Ports = {
    ...realPorts,
    exec: {
      ...realPorts.exec,
      run: async () => {
        calls += 1;
        return Promise.resolve({ code: 1, stdout: '', stderr: 'not found' });
      },
    },
  };
  const bundle = await valueOfOp(measureWorkersBundle({ path, gitSha: 'aaa1111' }, ports));
  return { kind: bundle.kind, calls };
}

afterAll(cleanupProjects);

describe('scratch: a folder with the name of a wrangler config', () => {
  it('is no config, empty or not, alone or all three', async () => {
    for (const names of [...NAMES.map((name) => [name]), NAMES]) {
      for (const child of [undefined, 'keep.txt']) {
        const path = await makeProject({});
        for (const name of names) {
          await mkdir(join(path, name));
          if (child !== undefined) await realPorts.fs.writeText(join(path, name, child), '');
        }
        expect(await probe(path), `${names.join()} ${String(child)}`).toStrictEqual({
          kind: 'absent',
          calls: 0,
        });
      }
    }
  });

  it('leaves a regular file, also an empty one, and a file after a folder as configs', async () => {
    const found = { kind: 'skipped', calls: 1 };
    for (const name of NAMES) {
      expect(await probe(await makeProject({ [name]: '{}' })), name).toStrictEqual(found);
      expect(await probe(await makeProject({ [name]: '' })), name).toStrictEqual(found);
    }
    const mixed = await makeProject({ 'wrangler.toml': '' });
    await mkdir(join(mixed, 'wrangler.json'));
    expect(await probe(mixed)).toStrictEqual(found);
  });
});
