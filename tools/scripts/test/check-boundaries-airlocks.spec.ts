import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import {
  exportGraph,
  readJsonFile,
} from '../../../packages/tools/check-boundaries/src/airlocks/boundaries-io.ts';
import { messageOf, valueOf } from './support/api-map-results.ts';

const GRAPH_PREFIX = 'be-graph-';

const tempDirs: string[] = [];

function tempRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'boundaries-door-'));
  tempDirs.push(root);
  return root;
}

function fileWith(content: string): string {
  const file = path.join(tempRoot(), 'input.json');
  writeFileSync(file, content);
  return file;
}

const graphEntries = (): readonly string[] =>
  readdirSync(tmpdir()).filter((name) => name.startsWith(GRAPH_PREFIX));

const missingCwd = (): string => path.join(tempRoot(), 'absent');

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-boundaries door', () => {
  it('[BIO-01] readJsonFile returns the parsed value of a JSON file', async () => {
    const result = await readJsonFile(fileWith('{"rules":[]}'));
    expect(valueOf(result)).toEqual({ rules: [] });
  });

  it('[BIO-02] a missing file is a failure that names the reason', async () => {
    const result = await readJsonFile(path.join(tempRoot(), 'absent.json'));
    expect(messageOf(result)).toContain('ENOENT');
  });

  it('[BIO-03] a half-written JSON file is a failure that names JSON', async () => {
    const result = await readJsonFile(fileWith('{"rules":'));
    expect(messageOf(result)).toContain('JSON');
  });

  it('[BIO-04] a folder is a failure that names the reason', async () => {
    const result = await readJsonFile(tempRoot());
    expect(messageOf(result)).toContain('EISDIR');
  });

  it('[BIO-05] exportGraph in a folder that does not exist is a failure', async () => {
    const result = await exportGraph(missingCwd());
    expect(messageOf(result)).toContain('ENOENT');
  });

  it('[BIO-06] [regression] a failed graph export leaves no temporary entry behind', async () => {
    const before = graphEntries();
    await exportGraph(missingCwd());
    expect(graphEntries().filter((name) => !before.includes(name))).toEqual([]);
  });
});
