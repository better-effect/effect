import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from '@rstest/core';
import { DEFAULT_UPSTREAM, main } from '../../../packages/tools/clean-room/src/index.ts';
import { parseJson } from '../airlocks/script-io.ts';
import { valueOf } from './support/api-map-results.ts';
import { useConsoleCapture } from './support/console-capture.ts';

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

const JSCPD_TIMEOUT_MS = 60_000;
const BLOCK_LINES = 9;
const BLOCK_TOKENS = 73;
const ALLOW_FILE = path.join(import.meta.dirname, '..', 'clean-room-allow.json');
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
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
const OURS_ONLY_BLOCK = [
  'export function collectLabels(items: readonly string[], prefix: string): string[] {',
  '  const labels: string[] = [];',
  '  for (const item of items) {',
  '    if (item.startsWith(prefix)) {',
  '      labels.push(item.slice(prefix.length));',
  '    }',
  '  }',
  '  return labels;',
  '}',
  '',
].join('\n');
const UPSTREAM_ONLY_BLOCK = [
  'export function groupByLength(words: readonly string[]): Map<number, string[]> {',
  '  const groups = new Map<number, string[]>();',
  '  for (const word of words) {',
  '    const bucket = groups.get(word.length) ?? [];',
  '    bucket.push(word);',
  '    groups.set(word.length, bucket);',
  '  }',
  '  return groups;',
  '}',
  '',
].join('\n');
const ONE_LINER = 'const controller = new AbortController();';
const SHARED_LINE_OURS = `export function open(): AbortController {\n  ${ONE_LINER}\n  return controller;\n}\n`;
const SHARED_LINE_UPSTREAM = `export function start(): void {\n  ${ONE_LINER}\n  controller.abort();\n}\n`;
const FORTY_NINE_TOKENS = stepsBlock('v0 + 1');
const FIFTY_TOKENS = stepsBlock('+v0 + 1');
const tempDirs: string[] = [];
const capture = useConsoleCapture();

function stepsBlock(result: string): string {
  const steps = Array.from(
    { length: 7 },
    (_, index) => `  const v${String(index)} = ${String(index)};`,
  );
  return ['export function sumSteps(): number {', ...steps, `  return ${result};`, '}', ''].join(
    '\n',
  );
}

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
  const code = await main(
    ['--upstream', layout.upstream, '--root', layout.ours, '--allow', layout.allow, ...extra],
    layout.tmp,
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
  it(
    '[CRJ-01] a block copied from upstream is reported with both locations, lines and tokens',
    async () => {
      const layout = makeLayout();
      write(layout.ours, 'src/x.ts', BLOCK);
      write(layout.upstream, 'packages/effect/src/Y.ts', BLOCK);
      const result = await run(layout);
      const ours = path.join(layout.ours, 'src/x.ts');
      const theirs = path.join(layout.upstream, 'packages/effect/src/Y.ts');
      expect(result.code).toBe(1);
      expect(result.text).toContain(
        `${ours}:1 copies upstream ${theirs}:1, ${String(BLOCK_LINES)} lines, ${String(BLOCK_TOKENS)} tokens`,
      );
      expect(result.text).toContain(`clean-room: ${String(BLOCK_LINES)} shared lines`);
    },
    JSCPD_TIMEOUT_MS,
  );

  it(
    '[CRJ-02][regression] files with no common block pass and print zero shared lines',
    async () => {
      const layout = makeLayout();
      write(layout.ours, 'a.ts', OURS_ONLY_BLOCK);
      write(layout.upstream, 'u.ts', UPSTREAM_ONLY_BLOCK);
      const result = await run(layout);
      expect(result.code).toBe(0);
      expect(result.text).toContain('clean-room: 0 shared lines');
    },
    JSCPD_TIMEOUT_MS,
  );

  it(
    '[CRJ-03] one generic line shared with upstream is not a copied block',
    async () => {
      const layout = makeLayout();
      write(layout.ours, 'a.ts', SHARED_LINE_OURS);
      write(layout.upstream, 'u.ts', SHARED_LINE_UPSTREAM);
      const result = await run(layout);
      expect(result.code).toBe(0);
      expect(result.text).toContain('clean-room: 0 shared lines');
    },
    JSCPD_TIMEOUT_MS,
  );

  it(
    '[CRJ-04] a copied block of 49 tokens passes and one of 50 tokens fails',
    async () => {
      const short = makeLayout();
      write(short.ours, 'a.ts', FORTY_NINE_TOKENS);
      write(short.upstream, 'u.ts', FORTY_NINE_TOKENS);
      expect((await run(short)).code).toBe(0);
      const long = makeLayout();
      write(long.ours, 'a.ts', FIFTY_TOKENS);
      write(long.upstream, 'u.ts', FIFTY_TOKENS);
      const result = await run(long);
      expect(result.code).toBe(1);
      expect(result.text).toContain('50 tokens');
    },
    JSCPD_TIMEOUT_MS,
  );

  it(
    '[CRJ-05][regression] a block shared inside our tree, or inside upstream, is not a finding',
    async () => {
      const layout = makeLayout();
      write(layout.ours, 'a.ts', OURS_ONLY_BLOCK);
      write(layout.ours, 'b.ts', OURS_ONLY_BLOCK);
      write(layout.upstream, 'u.ts', UPSTREAM_ONLY_BLOCK);
      write(layout.upstream, 'v.ts', UPSTREAM_ONLY_BLOCK);
      const result = await run(layout);
      expect(result.code).toBe(0);
      expect(result.text).toContain('clean-room: 0 shared lines');
    },
    JSCPD_TIMEOUT_MS,
  );

  it(
    '[CRJ-06] the same relative path on both sides is named by its full paths',
    async () => {
      const layout = makeLayout();
      write(layout.ours, 'src/same.ts', BLOCK);
      write(layout.upstream, 'src/same.ts', BLOCK);
      const result = await run(layout);
      expect(result.code).toBe(1);
      expect(result.text).toContain(path.join(layout.ours, 'src/same.ts'));
      expect(result.text).toContain(path.join(layout.upstream, 'src/same.ts'));
    },
    JSCPD_TIMEOUT_MS,
  );

  it(
    '[CRJ-07] an allow entry on the exact file pair passes that pair and no other file of ours',
    async () => {
      const layout = makeLayout();
      write(layout.ours, 'a.ts', BLOCK);
      write(layout.upstream, 'u.ts', BLOCK);
      writeAllow(layout, entry('ours/a.ts', 'u.ts', 'public shape; #1'));
      const allowed = await run(layout);
      expect(allowed.code).toBe(0);
      expect(allowed.text).toContain('clean-room: 0 shared lines');
      write(layout.ours, 'b.ts', BLOCK);
      const second = await run(layout);
      expect(second.code).toBe(1);
      expect(second.text).toContain(path.join(layout.ours, 'b.ts'));
    },
    JSCPD_TIMEOUT_MS,
  );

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

  it(
    '[CRJ-10][regression] positional paths limit the scan, and a path that is missing exits 2',
    async () => {
      const layout = makeLayout();
      write(layout.ours, 'a/x.ts', BLOCK);
      write(layout.ours, 'b/y.ts', BLOCK);
      write(layout.upstream, 'u.ts', BLOCK);
      const base = ['--upstream', layout.upstream, '--allow', layout.allow];

      clearOutput();
      const onlyFile = await main([...base, path.join('ours', 'b', 'y.ts')], layout.tmp);
      const fileText = outputText();
      expect(onlyFile).toBe(1);
      expect(fileText).toContain('b/y.ts');
      expect(fileText).not.toContain('a/x.ts');

      clearOutput();
      const onlyDir = await main([...base, path.join('ours', 'a')], layout.tmp);
      const dirText = outputText();
      expect(onlyDir).toBe(1);
      expect(dirText).toContain('a/x.ts');
      expect(dirText).not.toContain('b/y.ts');

      expect(await main([...base, path.join('ours', 'nope')], layout.tmp)).toBe(2);
    },
    JSCPD_TIMEOUT_MS,
  );

  it(
    '[CRJ-11] a copied block under a skipped path passes',
    async () => {
      const layout = makeLayout();
      write(layout.ours, 'bench/a.ts', BLOCK);
      write(layout.upstream, 'u.ts', BLOCK);
      expect((await run(layout)).code).toBe(1);
      const skipped = await run(layout, ['--skip', '**/bench/**']);
      expect(skipped.code).toBe(0);
      expect(skipped.text).toContain('clean-room: 0 shared lines');
    },
    JSCPD_TIMEOUT_MS,
  );

  it(
    '[CRJ-12][regression] the repository tree shares no line with the pinned clone',
    async () => {
      expect(existsSync(path.join(REPO_ROOT, DEFAULT_UPSTREAM))).toBe(true);
      clearOutput();
      const code = await main([], REPO_ROOT);
      const text = outputText();
      expect(code, text).toBe(0);
      expect(text).toContain('clean-room: 0 shared lines');
    },
    JSCPD_TIMEOUT_MS,
  );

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
});
