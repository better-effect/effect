import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run as runOp } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { main } from '../../../packages/tools/clean-room/src/index.ts';
import { parseJson } from '@better-effect/tools-io/script-io';
import { valueOf } from '@better-effect/tools-test-support/api-map-results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';

interface Output {
  readonly code: number;
  readonly text: string;
}

interface Layout {
  readonly tmp: string;
  readonly ours: string;
  readonly upstream: string;
  readonly allow: string;
}

const ALLOW_FILE = path.join(import.meta.dirname, '..', 'clean-room-allow.json');
const SIZE_FILE = path.resolve(import.meta.dirname, '../../..', '.jscpd.json');
const BLOCK = [
  'export function planRetryWindow(attempts: number, base: number): number[] {',
  '  const windows: number[] = [];',
  '  let current = base;',
  '  for (let index = 0; index < attempts; index += 1) {',
  '    windows.push(current);',
  '    current = Math.min(current * 2, 60_000);',
  '  }',
  '  return windows;',
  '}',
  '',
].join('\n');
const tempDirs: string[] = [];
const capture = useConsoleCapture();

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function makeLayout(): Layout {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'clean-room-')));
  tempDirs.push(tmp);
  mkdirSync(path.join(tmp, 'ours'), { recursive: true });
  mkdirSync(path.join(tmp, 'upstream'), { recursive: true });
  return {
    tmp,
    ours: path.join(tmp, 'ours'),
    upstream: path.join(tmp, 'upstream'),
    allow: path.join(tmp, 'allow.json'),
  };
}

function clearOutput(): void {
  capture.lines.splice(0);
}

function outputText(): string {
  return capture.lines.join('\n');
}

async function run(layout: Layout, extra: readonly string[] = []): Promise<Output> {
  clearOutput();
  const code = valueOf(
    await runOp(
      main(
        [
          '--upstream',
          layout.upstream,
          '--root',
          layout.ours,
          '--allow',
          layout.allow,
          '--size',
          SIZE_FILE,
          ...extra,
        ],
        layout.tmp,
      ),
    ),
  );
  return { code, text: outputText() };
}

function writeAllow(layout: Layout, content: unknown): void {
  writeFileSync(layout.allow, typeof content === 'string' ? content : JSON.stringify(content));
}

function entry(ours: string, upstream: string, reason: string): unknown {
  return { clones: [{ ours, upstream, reason }] };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('clean-room-check', () => {
  it('[CRJ-07] the shipped allow file has no entry', async () => {
    const parsed = valueOf(await parseJson(readFileSync(ALLOW_FILE, 'utf8'), ALLOW_FILE));
    expect(parsed).toEqual({ clones: [] });
  });

  it('[CRJ-08] an allow entry with no issue, a wrong field or a wrong file shape exits 2', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', BLOCK);
    write(layout.upstream, 'u.ts', BLOCK);
    const bad: readonly unknown[] = [
      entry('ours/a.ts', 'u.ts', 'public shape'),
      { clones: [{ ours: 5, upstream: 'u.ts', reason: 'x; #1' }] },
      { clones: [{ ours: 'ours/a.ts', upstream: 'u.ts' }] },
      { lines: [{ text: 'x', reason: 'old shape; #1' }] },
      '{ not json',
    ];
    for (const content of bad) {
      writeAllow(layout, content);
      const result = await run(layout);
      expect(result.code, JSON.stringify(content)).toBe(2);
      const lines = result.text.split('\n').filter((line) => line !== '');
      expect(lines, JSON.stringify(content)).toHaveLength(1);
      expect(lines[0], JSON.stringify(content)).toContain('invalid allow file');
    }
  });

  it('[CRJ-09][regression] a missing upstream folder is a warning and passes', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', BLOCK);
    rmSync(layout.upstream, { recursive: true, force: true });
    const result = await run(layout);
    expect(result.code).toBe(0);
    expect(result.text).toContain('upstream not found');
  });

  it('[CRJ-13][regression] an allow file that is a folder exits 2 with one invalid allow file line', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', BLOCK);
    write(layout.upstream, 'u.ts', BLOCK);
    mkdirSync(layout.allow);
    const result = await run(layout);
    const lines = result.text.split('\n').filter((line) => line !== '');
    expect(result.code).toBe(2);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('invalid allow file');
  });

  it('[CRJ-14] the upstream, the allow file, the size file and at least one root are required', async () => {
    const layout = makeLayout();
    const complete = ['--upstream', layout.upstream, '--allow', layout.allow, '--size', SIZE_FILE];
    const cases: readonly (readonly [readonly string[], string])[] = [
      [complete, 'missing roots'],
      [[...complete.slice(2), '--root', layout.ours], 'missing option: --upstream'],
      [
        [...complete.slice(0, 2), ...complete.slice(4), '--root', layout.ours],
        'missing option: --allow',
      ],
      [[...complete.slice(0, 4), '--root', layout.ours], 'missing option: --size'],
    ];
    for (const [args, message] of cases) {
      clearOutput();
      expect(valueOf(await runOp(main(args, layout.tmp)))).toBe(2);
      expect(outputText()).toContain(message);
    }
  });
});
