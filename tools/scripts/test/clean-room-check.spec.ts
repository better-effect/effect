import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { main, normaliseLine } from '../clean-room-check.ts';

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

const SHARED_52 = 'const exampleSharedValueForTheCheck = compute(1, 2);';
const tempDirs: string[] = [];
let logged: string[] = [];

function write(dir: string, relative: string, content: string): void {
  const target = path.join(dir, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
}

function makeLayout(): Layout {
  const tmp = mkdtempSync(path.join(tmpdir(), 'clean-room-'));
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

async function run(layout: Layout, extra: readonly string[] = []): Promise<Output> {
  logged = [];
  const code = await main(
    ['--upstream', layout.upstream, '--root', layout.ours, '--allow', layout.allow, ...extra],
    layout.tmp,
  );
  return { code, text: logged.join('\n') };
}

beforeEach(() => {
  const capture = (...parts: readonly unknown[]): void => {
    logged.push(parts.map(String).join(' '));
  };
  rs.spyOn(console, 'log').mockImplementation(capture);
  rs.spyOn(console, 'error').mockImplementation(capture);
  rs.spyOn(console, 'warn').mockImplementation(capture);
});

afterEach(() => {
  rs.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('clean-room-check', () => {
  it('[CR-01] no shared lines', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', 'export const onlyOurs = somethingCompletelyDifferent(42);\n');
    write(layout.upstream, 'u.ts', 'export const theirs = anotherUnrelatedExpression(99);\n');
    const result = await run(layout);
    expect(result.code).toBe(0);
    expect(result.text).toContain('clean-room: 0 shared lines');
  });

  it('[CR-02] an identical long line is reported with both locations', async () => {
    const layout = makeLayout();
    write(layout.ours, 'src/x.ts', `// one\n// two\n${SHARED_52}\n`);
    write(layout.upstream, 'packages/effect/src/Y.ts', `${'// filler\n'.repeat(9)}${SHARED_52}\n`);
    const result = await run(layout);
    expect(result.code).toBe(1);
    expect(result.text).toContain('src/x.ts:3');
    expect(result.text).toContain('packages/effect/src/Y.ts:10');
  });

  it('[CR-03] lines that differ only in whitespace, quote style or trailing punctuation are shared', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', "    const exampleSharedValueForTheCheck = pick('alpha-value');\n");
    write(
      layout.upstream,
      'u.ts',
      '\tconst  exampleSharedValueForTheCheck = pick("alpha-value");;\n'.replace(';;', ';'),
    );
    const result = await run(layout);
    expect(result.code).toBe(1);
  });

  it('[CR-04] short shared lines are ignored', async () => {
    const layout = makeLayout();
    const short = 'const sharedShortLine = runThings(7777);';
    expect(normaliseLine(short)).toHaveLength(39);
    write(layout.ours, 'a.ts', `${short}\n`);
    write(layout.upstream, 'u.ts', `${short}\n`);
    const result = await run(layout);
    expect(result.code).toBe(0);
  });

  it('[CR-05] allow-listed lines are ignored', async () => {
    const layout = makeLayout();
    const line = 'const allowedSharedLineForTheCheck = go(1);';
    write(layout.ours, 'a.ts', `${line}\n`);
    write(layout.upstream, 'u.ts', `${line}\n`);
    writeFileSync(
      layout.allow,
      JSON.stringify({ lines: [{ text: normaliseLine(line), reason: 'public API name' }] }),
    );
    const result = await run(layout);
    expect(result.code).toBe(0);
  });

  it('[CR-06] build output, dependencies and licence files are skipped', async () => {
    const layout = makeLayout();
    for (const skipped of ['node_modules/p/a.ts', 'dist/a.js', 'out-tsc/a.ts', '.nx/a.json']) {
      write(layout.ours, skipped, `${SHARED_52}\n`);
    }
    write(layout.ours, 'LICENSE', `${SHARED_52}\n`);
    write(layout.upstream, 'u.ts', `${SHARED_52}\n`);
    const result = await run(layout);
    expect(result.code).toBe(0);
  });

  it('[CR-07] only text sources are compared', async () => {
    const layout = makeLayout();
    write(layout.ours, 'image.png', `${SHARED_52}\n`);
    write(layout.ours, 'notes.txt', `${SHARED_52}\n`);
    write(layout.upstream, 'u.ts', `${SHARED_52}\n`);
    const result = await run(layout);
    expect(result.code).toBe(0);
  });

  it('[CR-08] a missing upstream folder is a warning', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', `${SHARED_52}\n`);
    rmSync(layout.upstream, { recursive: true, force: true });
    const result = await run(layout);
    expect(result.code).toBe(0);
    expect(result.text).toContain('upstream not found');
  });

  it('[CR-09] a malformed allow file is an error', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a.ts', `${SHARED_52}\n`);
    write(layout.upstream, 'u.ts', `${SHARED_52}\n`);
    writeFileSync(layout.allow, JSON.stringify({ lines: [{ text: 5 }] }));
    expect((await run(layout)).code).toBe(2);
    writeFileSync(layout.allow, '{ not json');
    expect((await run(layout)).code).toBe(2);
  });

  it('[CR-10] the minimum length can be changed', async () => {
    const layout = makeLayout();
    const line30 = 'const shared30 = lookup(12345);';
    write(layout.ours, 'a.ts', `${line30}\n`);
    write(layout.upstream, 'u.ts', `${line30}\n`);
    expect(normaliseLine(line30)).toHaveLength(30);
    expect((await run(layout)).code).toBe(0);
    expect((await run(layout, ['--min', '20'])).code).toBe(1);
  });

  it('[CR-12] positional paths limit the scan to those files or folders', async () => {
    const layout = makeLayout();
    write(layout.ours, 'a/x.ts', `${SHARED_52}\n`);
    write(layout.ours, 'b/y.md', `${SHARED_52}\n`);
    write(layout.upstream, 'u.ts', `${SHARED_52}\n`);
    const base = ['--upstream', layout.upstream, '--allow', layout.allow];

    logged = [];
    const onlyFile = await main([...base, path.join('ours', 'b', 'y.md')], layout.tmp);
    const fileText = logged.join('\n');
    expect(onlyFile).toBe(1);
    expect(fileText).toContain('b/y.md');
    expect(fileText).not.toContain('a/x.ts');

    logged = [];
    const onlyDir = await main([...base, path.join('ours', 'a')], layout.tmp);
    const dirText = logged.join('\n');
    expect(onlyDir).toBe(1);
    expect(dirText).toContain('a/x.ts');
    expect(dirText).not.toContain('b/y.md');

    const missing = await main([...base, path.join('ours', 'nope')], layout.tmp);
    expect(missing).toBe(2);
  });

  it('[CR-13] import declarations are not compared', async () => {
    const layout = makeLayout();
    const line = "import { createHash, randomBytes } from 'node:crypto';";
    expect(normaliseLine(line).length).toBeGreaterThanOrEqual(40);
    write(layout.ours, 'a.ts', `${line}\n`);
    write(layout.upstream, 'u.ts', `${line}\n`);
    const result = await run(layout);
    expect(result.code).toBe(0);
    expect(result.text).toContain('clean-room: 0 shared lines');
  });

  it('[CR-14] re-exports and type imports are not compared either', async () => {
    const layout = makeLayout();
    const typeImport = "import type { Readable, Writable } from 'node:stream';";
    const reExport = "export { a, b, c } from './somewhere-long-enough.ts';";
    expect(normaliseLine(typeImport).length).toBeGreaterThanOrEqual(40);
    expect(normaliseLine(reExport).length).toBeGreaterThanOrEqual(40);
    write(layout.ours, 'a.ts', `${typeImport}\n${reExport}\n`);
    write(layout.upstream, 'u.ts', `${typeImport}\n${reExport}\n`);
    const result = await run(layout);
    expect(result.code).toBe(0);
  });

  it('[CR-15] a non-import line that is shared still fails', async () => {
    const layout = makeLayout();
    const line = 'const sharedExpressionForTheCheck = combine(first, second);';
    write(layout.ours, 'src/a.ts', `// ours\n${line}\n`);
    write(layout.upstream, 'up/u.ts', `${line}\n`);
    const result = await run(layout);
    expect(result.code).toBe(1);
    expect(result.text).toContain('src/a.ts:2');
    expect(result.text).toContain('up/u.ts:1');
  });

  it('[CR-16] the allow-list accepts the common plain-object guard', () => {
    const allowPath = path.join(import.meta.dirname, '..', 'clean-room-allow.json');
    const parsed: unknown = JSON.parse(readFileSync(allowPath, 'utf8'));
    const guard = normaliseLine(
      "return typeof value === 'object' && value !== null && !Array.isArray(value);",
    );
    const texts =
      typeof parsed === 'object' &&
      parsed !== null &&
      'lines' in parsed &&
      Array.isArray(parsed.lines)
        ? parsed.lines.map((entry: unknown) =>
            typeof entry === 'object' && entry !== null && 'text' in entry
              ? String(entry.text)
              : '',
          )
        : [];
    expect(texts).toContain(guard);
  });

  it('[CR-11] normalisation examples', () => {
    expect(normaliseLine('  const   x = "abc";  ')).toBe("const x = 'abc'");
    expect(normaliseLine('\tfoo(`a`),')).toBe("foo('a')");
  });
});
