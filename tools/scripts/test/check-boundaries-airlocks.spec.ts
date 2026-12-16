import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { delimiter } from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { exportGraph } from '../../../packages/tools/check-boundaries/src/airlocks/boundaries-io.ts';
import { messageOf } from '@better-effect/tools-test-support/api-map-results';

const GRAPH_PREFIX = 'be-graph-';

const tempDirs: string[] = [];
const originalPath = process.env['PATH'];
const FAKE_PNPM = [
  '#!/bin/sh',
  'for arg in "$@"; do',
  '  case "$arg" in --file=*) printf "{}" > "${arg#--file=}";; esac',
  'done',
].join('\n');

function withFakePnpm(): void {
  const bin = path.join(tempRoot(), 'bin');
  mkdirSync(bin);
  const script = path.join(bin, 'pnpm');
  writeFileSync(script, FAKE_PNPM);
  chmodSync(script, 0o755);
  process.env['PATH'] = `${bin}${delimiter}${originalPath ?? ''}`;
}

function tempRoot(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'boundaries-door-'));
  tempDirs.push(root);
  return root;
}

const graphEntries = (): readonly string[] =>
  readdirSync(tmpdir()).filter((name) => name.startsWith(GRAPH_PREFIX));

const missingCwd = (): string => path.join(tempRoot(), 'absent');

afterEach(() => {
  if (originalPath === undefined) delete process.env['PATH'];
  else process.env['PATH'] = originalPath;
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('check-boundaries door', () => {
  it('[BIO-05] exportGraph in a folder that does not exist is a failure', async () => {
    const result = await exportGraph(missingCwd());
    expect(messageOf(result)).toContain('ENOENT');
  });

  it('[BIO-06] [regression] a failed graph export leaves no temporary entry behind', async () => {
    const before = graphEntries();
    await exportGraph(missingCwd());
    expect(graphEntries().filter((name) => !before.includes(name))).toEqual([]);
  });

  it('[BIO-07] a graph export that succeeds returns the parsed graph and leaves no temporary entry behind', async () => {
    withFakePnpm();
    const before = graphEntries();
    const result = await exportGraph(tempRoot());
    expect(result).toStrictEqual({ kind: 'ok', value: {} });
    expect(graphEntries().filter((name) => !before.includes(name))).toEqual([]);
  });
});
