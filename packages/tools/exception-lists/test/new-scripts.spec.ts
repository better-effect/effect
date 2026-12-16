import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from '@rstest/core';
import { checkScripts } from '../src/check.ts';
import { CONFIG, CONFIG_ARGS, SCRIPT, cleanRoots, makeTree } from './support/tree.ts';

const NEW_SCRIPT_MESSAGE = 'new scripts go to a tool package, not tools/scripts';

afterEach(cleanRoots);

describe('exception-lists: no new file under tools/scripts', () => {
  it('[NS-02] a new script fails and the message says where it goes', () => {
    const root = makeTree({
      'tools/scripts/known.ts': 'export const one = 1;\n',
      'tools/scripts/new-check.ts': 'export const two = 2;\n',
    });
    expect(checkScripts(root, CONFIG, ['tools/scripts/known.ts'])).toEqual([
      `tools/scripts/new-check.ts: ${NEW_SCRIPT_MESSAGE}`,
    ]);
  });

  it.each([
    'tools/scripts/test/new.spec.ts',
    'tools/scripts/test/support/new.ts',
    'tools/scripts/data.json',
  ])('[NS-03] a new file %s fails, a test or a support file included', (file) => {
    const root = makeTree({ [file]: 'x\n' });
    expect(checkScripts(root, CONFIG, [])).toEqual([`${file}: ${NEW_SCRIPT_MESSAGE}`]);
  });

  it('[NS-04] a known script that is gone fails: the list only shrinks', () => {
    const root = makeTree({ 'tools/scripts/kept.ts': 'export const one = 1;\n' });
    expect(
      checkScripts(root, CONFIG, ['tools/scripts/kept.ts', 'tools/scripts/removed.ts']),
    ).toEqual([
      `tools/scripts/removed.ts: is on the list of known scripts but the file is gone: remove it from ${CONFIG.knownScripts}`,
    ]);
  });

  it('[NS-05] [edge] a tree without tools/scripts has no new script', () => {
    const root = makeTree({ 'packages/demo/src/a.ts': 'export const one = 1;\n' });
    expect(checkScripts(root, CONFIG, [])).toEqual([]);
  });

  it('[NS-07] the command exits 1 and prints the message for a new script', () => {
    const root = makeTree({
      'tools/scripts/new-check.ts': 'export const two = 2;\n',
      [CONFIG.knownLists]: '[]\n',
      [CONFIG.knownScripts]: '[]\n',
    });
    const child = spawnSync(process.execPath, [SCRIPT, ...CONFIG_ARGS], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NODE_NO_WARNINGS: '1' },
    });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain(`tools/scripts/new-check.ts: ${NEW_SCRIPT_MESSAGE}`);
  });
});
