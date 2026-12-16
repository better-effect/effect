import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { check, checkScripts } from '../src/check.ts';
import { KNOWN_SCRIPTS_FILE } from '../src/model.ts';
import { REPO_ROOT, cleanRoots, makeTree } from './support/tree.ts';

const SCRIPT = path.join(REPO_ROOT, 'packages/tools/exception-lists/src/main.ts');
const NEW_SCRIPT_MESSAGE = 'new scripts go to packages/tools/<name>, not tools/scripts';

afterEach(cleanRoots);

describe('exception-lists: no new file under tools/scripts', () => {
  it('[NS-01] main passes: the files under tools/scripts are the known files', () => {
    expect(checkScripts(REPO_ROOT)).toEqual([]);
    expect(check(REPO_ROOT)).toEqual([]);
  });

  it('[NS-02] a new script fails and the message says where it goes', () => {
    const root = makeTree({
      'tools/scripts/known.ts': 'export const one = 1;\n',
      'tools/scripts/new-check.ts': 'export const two = 2;\n',
    });
    expect(checkScripts(root, ['tools/scripts/known.ts'])).toEqual([
      `tools/scripts/new-check.ts: ${NEW_SCRIPT_MESSAGE}`,
    ]);
  });

  it.each([
    'tools/scripts/test/new.spec.ts',
    'tools/scripts/test/support/new.ts',
    'tools/scripts/data.json',
  ])('[NS-03] a new file %s fails, a test or a support file included', (file) => {
    const root = makeTree({ [file]: 'x\n' });
    expect(checkScripts(root, [])).toEqual([`${file}: ${NEW_SCRIPT_MESSAGE}`]);
  });

  it('[NS-04] a known script that is gone fails: the list only shrinks', () => {
    const root = makeTree({ 'tools/scripts/kept.ts': 'export const one = 1;\n' });
    expect(checkScripts(root, ['tools/scripts/kept.ts', 'tools/scripts/removed.ts'])).toEqual([
      `tools/scripts/removed.ts: is on the list of known scripts but the file is gone: remove it from ${KNOWN_SCRIPTS_FILE}`,
    ]);
  });

  it('[NS-05] [edge] a tree without tools/scripts has no new script', () => {
    const root = makeTree({ 'packages/demo/src/a.ts': 'export const one = 1;\n' });
    expect(checkScripts(root, [])).toEqual([]);
  });

  it('[NS-06] [regression] the list is sorted, has no entry twice and names only files under tools/scripts', () => {
    const parsed: unknown = JSON.parse(
      readFileSync(path.join(REPO_ROOT, KNOWN_SCRIPTS_FILE), 'utf8'),
    );
    const list = Array.isArray(parsed) ? parsed.map(String) : [];
    expect(list.length).toBeGreaterThan(0);
    expect(list).toEqual([...list].toSorted());
    expect(new Set(list).size).toBe(list.length);
    expect(list.every((file) => file.startsWith('tools/scripts/'))).toBe(true);
  });

  it('[NS-07] the command exits 1 and prints the message for a new script', () => {
    const root = makeTree({
      'tools/scripts/new-check.ts': 'export const two = 2;\n',
      [KNOWN_SCRIPTS_FILE]: '[]\n',
    });
    const child = spawnSync(process.execPath, [SCRIPT], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, NODE_NO_WARNINGS: '1' },
    });
    expect(child.status).toBe(1);
    expect(child.stderr).toContain(`tools/scripts/new-check.ts: ${NEW_SCRIPT_MESSAGE}`);
  });
});
