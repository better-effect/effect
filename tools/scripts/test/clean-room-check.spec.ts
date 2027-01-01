import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { EXIT_CODES, checkCleanRoom } from '../../../packages/tools/clean-room/src/index.ts';
import { runToolMain } from '@better-effect/tools-test-support/tool-run';
import { useConsoleCapture } from '@better-effect/tools-test-support/console-capture';

interface Output {
  readonly code: number | undefined;
  readonly text: string;
}

interface Layout {
  readonly tmp: string;
  readonly ours: string;
  readonly upstream: string;
}

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..');
const SIZE_FILE = path.join(REPO_ROOT, '.jscpd.json');
const PACKAGE_MAIN = path.join(REPO_ROOT, 'packages/tools/clean-room/src/main.ts');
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
const PROSE = [
  'A retry window grows after each failed call and stops at the longest wait,',
  'so a slow service gets time to recover before the next caller asks again.',
  'Give the window a random part when many callers start at the same moment,',
  'because equal waits send every caller back to the service at one time.',
  '',
].join('\n');
const SAMPLE = `## Examples\n\n\`\`\`ts\n${BLOCK}\`\`\`\n`;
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

function pageOf(name: string): string {
  return `# ${name}\n\nKeeps a value.\n\n\`\`\`dts\nexport declare const ${name}: string;\n\`\`\`\n\n## Examples\n\nNo examples yet.\n`;
}

async function ended(args: readonly string[], cwd: string): Promise<Output> {
  clearOutput();
  const { code, failure } = await runToolMain(checkCleanRoom, EXIT_CODES, args, cwd);
  return { code, text: [...capture.lines, failure].join('\n') };
}

async function run(layout: Layout, extra: readonly string[] = []): Promise<Output> {
  return await ended(
    ['--upstream', layout.upstream, '--root', layout.ours, '--size', SIZE_FILE, ...extra],
    layout.tmp,
  );
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('clean-room-check', () => {
  it('[CRJ-09] a missing upstream folder is a warning and passes', async () => {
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
      const result = await ended(args, layout.tmp);
      expect(result.code).toBe(2);
      expect(result.text).toContain(message);
    }
  });

  it('[CRJ-15] the removed --allow flag is rejected as an unknown option', async () => {
    const result = await run(makeLayout(), ['--allow', 'allow.json']);
    expect(result.code).toBe(2);
    expect(result.text).toContain("Unknown option '--allow'");
  });

  it('[CRJ-16] a block copied from upstream is reported with only the required options', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', BLOCK);
    write(layout.upstream, 'b.ts', BLOCK);
    const result = await run(layout);
    expect(result.code).toBe(1);
    expect(result.text).toContain('copies upstream');
    expect(result.text).toMatch(/clean-room: [1-9]\d* shared lines/);
  });

  it('[CRJ-17] the entry process exits with 2 on a usage error', () => {
    const layout = makeLayout();
    const result = spawnSync(
      process.execPath,
      [PACKAGE_MAIN, '--upstream', layout.upstream, '--size', SIZE_FILE],
      { cwd: layout.tmp, encoding: 'utf8' },
    );
    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toMatch(/^CleanRoomUsageError: missing roots: /u);
  });

  it('[CRJ-18] a --size with no value is a usage error', async () => {
    const layout = makeLayout();
    const result = await ended(['--upstream', layout.upstream, layout.ours, '--size'], layout.tmp);
    expect(result.code).toBe(2);
    expect(result.text).toContain("CleanRoomUsageError: Option '--size");
  });

  it('[CRJ-19] the forms of parseArgs', async () => {
    const layout = makeLayout();
    rmSync(layout.upstream, { recursive: true, force: true });
    const upstream = ['--upstream', layout.upstream];
    const complete = [...upstream, `--size=${SIZE_FILE}`];
    const cases: readonly (readonly [readonly string[], number, string])[] = [
      [[...complete, '--', layout.ours], 0, 'upstream not found'],
      [[...complete, layout.ours, '-x'], 2, "CleanRoomUsageError: Unknown option '-x'"],
      [[...upstream, layout.ours, '--size', '--skip'], 2, "CleanRoomUsageError: Option '--size"],
    ];
    for (const [args, code, message] of cases) {
      const result = await ended(args, layout.tmp);
      expect(result.code).toBe(code);
      expect(result.text).toContain(message);
    }
  });

  it('[CRJ-20] a root that does not exist ends with 2 as a CleanRoomError, not as a usage error', async () => {
    const layout = makeLayout();
    const result = await run(layout, ['--root', 'nowhere']);
    expect(result).toStrictEqual({ code: 2, text: 'CleanRoomError: path not found: nowhere' });
  });

  it('[CRJ-21] a prose block copied from an upstream markdown page is reported', async () => {
    const layout = makeLayout();
    write(layout.ours, 'docs/memo.md', PROSE);
    write(layout.upstream, 'docs/cache.md', PROSE);
    const result = await run(layout);
    expect(result.code).toBe(1);
    expect(result.text).toMatch(/docs\/memo\.md:1 copies upstream .*docs\/cache\.md:1, 4 lines/u);
  });

  it('[CRJ-22] a ts sample in a page that copies an upstream source file is reported', async () => {
    const layout = makeLayout();
    write(layout.ours, 'docs/memo.md', SAMPLE);
    write(layout.upstream, 'src/cache.ts', BLOCK);
    const result = await run(layout);
    expect(result.code).toBe(1);
    expect(result.text).toMatch(/docs\/memo\.md:4 copies upstream .*src\/cache\.ts:1, 9 lines/u);
  });

  it('[CRJ-23] [regression] pages that share only the fixed headings and the placeholder pass', async () => {
    const layout = makeLayout();
    write(layout.ours, 'docs/memo.md', pageOf('memo'));
    write(layout.upstream, 'docs/cell.md', pageOf('cell'));
    const result = await run(layout);
    expect(result.code).toBe(0);
    expect(result.text).toContain('clean-room: 0 shared lines');
  });

  it('[CRJ-24] copied prose with Windows line ends is reported', async () => {
    const layout = makeLayout();
    write(layout.ours, 'docs/memo.md', PROSE.replaceAll('\n', '\r\n'));
    write(layout.upstream, 'docs/cache.md', PROSE);
    const result = await run(layout);
    expect(result.code).toBe(1);
    expect(result.text).toContain('clean-room: 4 shared lines');
  });
});
