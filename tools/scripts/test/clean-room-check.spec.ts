import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { run as runOp } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { main } from '../../../packages/tools/clean-room/src/index.ts';
import { valueOf } from '@better-effect/tools-test-support/results';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';

interface Output {
  readonly code: number;
  readonly text: string;
}

interface Layout {
  readonly tmp: string;
  readonly ours: string;
  readonly upstream: string;
}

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
        ['--upstream', layout.upstream, '--root', layout.ours, '--size', SIZE_FILE, ...extra],
        layout.tmp,
      ),
    ),
  );
  return { code, text: outputText() };
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('clean-room-check', () => {
  it('[CRJ-09][regression] a missing upstream folder is a warning and passes', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', BLOCK);
    rmSync(layout.upstream, { recursive: true, force: true });
    const result = await run(layout);
    expect(result.code).toBe(0);
    expect(result.text).toContain('upstream not found');
  });

  it('[CRJ-14] the upstream, the size file and at least one root are required', async () => {
    const layout = makeLayout();
    const complete = ['--upstream', layout.upstream, '--size', SIZE_FILE];
    const cases: readonly (readonly [readonly string[], string])[] = [
      [complete, 'missing roots'],
      [[...complete.slice(2), '--root', layout.ours], 'missing option: --upstream'],
      [[...complete.slice(0, 2), '--root', layout.ours], 'missing option: --size'],
    ];
    for (const [args, message] of cases) {
      clearOutput();
      expect(valueOf(await runOp(main(args, layout.tmp)))).toBe(2);
      expect(outputText()).toContain(message);
    }
  });

  it('[CRJ-15][regression] the removed --allow flag is rejected as an unknown option', async () => {
    const result = await run(makeLayout(), ['--allow', 'allow.json']);
    expect(result.code).toBe(2);
    expect(result.text).toContain('unknown option: --allow');
  });

  it('[CRJ-16][regression] a block copied from upstream is reported with only the required options', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', BLOCK);
    write(layout.upstream, 'b.ts', BLOCK);
    const result = await run(layout);
    expect(result.code).toBe(1);
    expect(result.text).toContain('copies upstream');
    expect(result.text).toMatch(/clean-room: [1-9]\d* shared lines/);
  });
});
