import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, rs } from '@rstest/core';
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
const CASE_TIMEOUT_MS = 180_000;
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
const STOPPED = 'jscpd stopped early';
const FAILING_JSCPD = [
  "import { writeFileSync } from 'node:fs';",
  "import path from 'node:path';",
  "const config = process.argv[process.argv.indexOf('--config') + 1];",
  "const report = path.join(path.dirname(config), 'jscpd-report.json');",
  'writeFileSync(report, JSON.stringify({ duplicates: [] }));',
  `process.stderr.write('${STOPPED}');`,
  'process.exit(1);',
].join('\n');
const FAILING_LATER_SCAN = [
  "import { readFileSync } from 'node:fs';",
  "const config = process.argv[process.argv.indexOf('--config') + 1];",
  "const { format } = JSON.parse(readFileSync(config, 'utf8'));",
  "if (format[0] === 'tsx') {",
  `  process.stderr.write('${STOPPED}');`,
  '  process.exit(0);',
  '}',
].join('\n');
const tempDirs: string[] = [];
const capture = useConsoleCapture();

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

const PROSE = [
  'A retry window grows after each failed call and stops at the longest wait,',
  'so a slow service gets time to recover before the next caller asks again.',
  'Give the window a random part when many callers start at the same moment,',
  'because equal waits send every caller back to the service at one time.',
  '',
].join('\n');
const SAMPLE = `## Examples\n\n\`\`\`ts\n${BLOCK}\`\`\`\n`;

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

async function planted(
  ours: Readonly<Record<string, string>>,
  upstream: Readonly<Record<string, string>>,
): Promise<Output> {
  const layout = makeLayout();
  for (const [relative, content] of Object.entries(ours)) {
    write(layout.ours, relative, content);
  }
  for (const [relative, content] of Object.entries(upstream)) {
    write(layout.upstream, relative, content);
  }
  return await run(layout);
}

async function copiesForOrder(upstreamName: string): Promise<Output> {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'clean-room-')));
  tempDirs.push(tmp);
  const ours = path.join(tmp, 'ours');
  const upstream = path.join(tmp, upstreamName);
  mkdirSync(ours, { recursive: true });
  mkdirSync(upstream, { recursive: true });
  write(ours, 'a.ts', BLOCK);
  write(ours, 'c.ts', BLOCK);
  write(upstream, 'b.ts', BLOCK);
  return await ended(['--upstream', upstream, '--root', ours, '--size', SIZE_FILE], tmp);
}

function stubJscpd(script: string): void {
  rs.stubEnv('NODE_OPTIONS', `--import=data:text/javascript,${encodeURIComponent(script)}`);
}

afterEach(() => {
  rs.unstubAllEnvs();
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

  it('[CRJ-90] an upstream lookup with an overlong component fails with its system error', async () => {
    const layout = makeLayout();
    const upstream = path.join(layout.upstream, 'a'.repeat(300), 'tree');
    const result = await run({ ...layout, upstream });
    expect(result).toStrictEqual({
      code: 2,
      text: `CleanRoomError: ENAMETOOLONG: name too long, stat '${path.dirname(upstream)}'`,
    });
  });

  it('[CRJ-91] a root lookup with an overlong name fails with its system error', async () => {
    const layout = makeLayout();
    const root = path.join(layout.tmp, 'a'.repeat(300));
    const result = await run(layout, ['--root', root]);
    expect(result).toStrictEqual({
      code: 2,
      text: `CleanRoomError: ENAMETOOLONG: name too long, stat '${root}'`,
    });
  });

  it('[CRJ-92] a failed lookup below a locked upstream ancestor reports EACCES', async () => {
    if (process.getuid?.() === 0) return;
    const layout = makeLayout();
    const ancestor = path.join(layout.upstream, 'locked');
    const upstream = path.join(ancestor, 'child', 'tree');
    mkdirSync(path.dirname(upstream), { recursive: true });
    chmodSync(ancestor, 0);
    try {
      const result = await run({ ...layout, upstream });
      expect(result).toStrictEqual({
        code: 2,
        text: `CleanRoomError: EACCES: permission denied, stat '${path.dirname(upstream)}'`,
      });
    } finally {
      chmodSync(ancestor, 0o700);
    }
  });

  it('[CRJ-93] a dangling upstream link is a warning and passes [regression]', async () => {
    const layout = makeLayout();
    rmSync(layout.upstream, { recursive: true, force: true });
    symlinkSync(path.join(layout.tmp, 'missing-upstream'), layout.upstream);
    const result = await run(layout);
    expect(result).toStrictEqual({
      code: 0,
      text: `warning: upstream not found at ${layout.upstream}; clean-room check skipped\n`,
    });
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

  it('[CRJ-2468-1] [regression] a copy in a spec file under a test folder is reported', async () => {
    const result = await planted({ 'test/a.spec.ts': BLOCK }, { 'b.ts': BLOCK });
    expect(result.code).toBe(1);
    expect(result.text).toContain('a.spec.ts:1 copies upstream');
  });

  it(
    '[CRJ-2468-2] a copy in a file of another extension is reported',
    async () => {
      const pairs: readonly (readonly [string, string])[] = [
        ['b.ts', 'a.tsx'],
        ['b.ts', 'a.jsx'],
        ['b.ts', 'a.js'],
        ['b.ts', 'a.mjs'],
        ['b.ts', 'a.cjs'],
        ['b.js', 'a.ts'],
      ];
      for (const [upstream, ours] of pairs) {
        const result = await planted({ [ours]: BLOCK }, { [upstream]: BLOCK });
        expect(result.code).toBe(1);
        expect(result.text).toContain(`${ours}:1 copies upstream`);
      }
    },
    CASE_TIMEOUT_MS,
  );

  it(
    '[CRJ-2468-3] [regression] a copy in a file of the same language is reported',
    async () => {
      const pairs: readonly (readonly [string, string])[] = [
        ['b.ts', 'a.mts'],
        ['b.ts', 'a.cts'],
        ['b.tsx', 'a.tsx'],
        ['b.js', 'a.mjs'],
      ];
      for (const [upstream, ours] of pairs) {
        const result = await planted({ [ours]: BLOCK }, { [upstream]: BLOCK });
        expect(result.code).toBe(1);
        expect(result.text).toContain(`${ours}:1 copies upstream`);
      }
    },
    CASE_TIMEOUT_MS,
  );

  it('[CRJ-2468-4] a copy after JSX text with an apostrophe is reported', async () => {
    const result = await planted(
      { 'a.tsx': `export const view = <p>it's fine</p>;\n${BLOCK}` },
      { 'b.ts': BLOCK },
    );
    expect(result.code).toBe(1);
    expect(result.text).toContain('copies upstream');
  });

  it('[CRJ-2468-5] a copy of a block in an upstream file over 1 MB is reported', async () => {
    const filler: string[] = [];
    for (let index = 0; index < 45_000; index += 1) {
      filler.push(`export const value${index} = ${index};`);
    }
    const result = await planted({ 'a.ts': BLOCK }, { 'b.ts': `${BLOCK}${filler.join('\n')}` });
    expect(result.code).toBe(1);
    expect(result.text).toContain('copies upstream');
  });

  it('[CRJ-2468-6] [regression] two copies of one upstream block fail for each order of the folders', async () => {
    for (const upstream of ['a-upstream', 'z-upstream']) {
      const result = await copiesForOrder(upstream);
      expect(result.code).toBe(1);
      expect(result.text).toContain('copies upstream');
    }
  });

  it('[CRJ-2468-7] [regression] files of two extensions with no shared block pass', async () => {
    const upstream = [
      'export function loadAccount(id: number): string {',
      '  const label = "account-" + String(id);',
      '  if (label.length === 0) {',
      '    return "missing";',
      '  }',
      '  return label.trim().toUpperCase();',
      '}',
      '',
    ].join('\n');
    const ours = [
      'export const palette = { red: 1, blue: 2, green: 3, gold: 4 };',
      'export function mix(left: number, right: number): number {',
      '  return left + right * 10;',
      '}',
      '',
    ].join('\n');
    const result = await planted({ 'a.tsx': ours }, { 'b.ts': upstream });
    expect(result).toStrictEqual({ code: 0, text: 'clean-room: 0 shared lines\n' });
  });

  it('[CRJ-2468-8] jscpd that ends with status 1 after it wrote a report is a failure of the gate', async () => {
    stubJscpd(FAILING_JSCPD);
    const result = await run(makeLayout());
    expect(result).toStrictEqual({
      code: 2,
      text: `CleanRoomError: jscpd failed: ${STOPPED}`,
    });
  });

  it(
    '[CRJ-2468-9] [regression] a copy after a generic arrow or an angle-bracket assertion is reported on each side',
    async () => {
      const heads: readonly string[] = [
        'export const same = <A>(value: A) => value;\n',
        'export const cast = <string>other;\n',
      ];
      for (const head of heads) {
        const onOurs = await planted({ 'a.ts': `${head}${BLOCK}` }, { 'b.ts': BLOCK });
        expect(onOurs.code).toBe(1);
        expect(onOurs.text).toContain('copies upstream');
        const onUpstream = await planted({ 'a.ts': BLOCK }, { 'b.ts': `${head}${BLOCK}` });
        expect(onUpstream.code).toBe(1);
        expect(onUpstream.text).toContain('copies upstream');
      }
    },
    CASE_TIMEOUT_MS,
  );

  it('[CRJ-2468-10] a later scan that writes no report is a failure of the gate', async () => {
    stubJscpd(FAILING_LATER_SCAN);
    const result = await planted({ 'a.ts': BLOCK }, { 'b.ts': BLOCK });
    expect(result).toStrictEqual({ code: 2, text: `CleanRoomError: jscpd failed: ${STOPPED}` });
  });

  it('[CRJ-2468-11] [regression] a copy that each scan finds is counted once', async () => {
    const result = await planted({ 'a.ts': BLOCK }, { 'b.ts': BLOCK });
    const found = result.text.split('\n').filter((line) => line.includes('copies upstream'));
    expect(found).toHaveLength(1);
    expect(result.code).toBe(1);
    expect(result.text).toMatch(/, (\d+) lines, \d+ tokens\nclean-room: \1 shared lines/u);
  });

  it('[CRJ-2468-12] a copy after a generic arrow of upstream and JSX text of ours is reported', async () => {
    const head = 'export const same = <A>(value: A) => value;\n';
    const result = await planted(
      { 'a.tsx': `export const view = <p>it's fine</p>;\n${BLOCK}` },
      { 'b.ts': `${head}${BLOCK}` },
    );
    expect(result.code).toBe(1);
    expect(result.text).toContain('copies upstream');
  });

  it('[CRJ-2468-13] [regression] a copy with no type annotation after a generic arrow is reported', async () => {
    const untyped = BLOCK.replaceAll(': number[]', '').replaceAll(': number', '');
    const head = 'export const same = <A>(value: A) => value;\n';
    const result = await planted({ 'a.ts': untyped }, { 'b.ts': `${head}${untyped}` });
    expect(result.code).toBe(1);
    expect(result.text).toContain('copies upstream');
  });
});
