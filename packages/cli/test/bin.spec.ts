import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { unreachable } from '@better-effect/core';
import { afterAll, describe, expect, it } from '@rstest/core';
import { main, USAGE } from '../src/main.ts';
import { nodeIo } from '../src/airlocks/node.ts';
import { cleanupProjects, makeProject, PACKAGES_DIR } from './support/project.ts';

afterAll(cleanupProjects);

const CLI_DIR = join(PACKAGES_DIR, 'cli');

const OLD_COMMAND = /(^|[^\w./@-])be (check|upgrade|bench|report|--|<command>)|`be`/;

function capture(): { out: string[]; err: string[]; io: ReturnType<typeof nodeIo> } {
  const out: string[] = [];
  const err: string[] = [];
  const io = {
    ...nodeIo('.'),
    out: (t: string) => void out.push(t),
    err: (t: string) => void err.push(t),
  };
  return { out, err, io };
}

const fieldOf = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;

const isStringMap = (value: unknown): value is Readonly<Record<string, string>> =>
  typeof value === 'object' &&
  value !== null &&
  Object.values(value).every((item: unknown) => typeof item === 'string');

interface Manifest {
  readonly bin?: Readonly<Record<string, string>>;
  readonly description?: string;
}

async function readManifest(): Promise<Manifest> {
  const parsed: unknown = JSON.parse(await readFile(join(CLI_DIR, 'package.json'), 'utf8'));
  const bin = fieldOf(parsed, 'bin');
  const description = fieldOf(parsed, 'description');
  if (bin !== undefined && !isStringMap(bin)) {
    return unreachable('package.json "bin" must map command names to paths');
  }
  if (description !== undefined && typeof description !== 'string') {
    return unreachable('package.json "description" must be a string');
  }
  return {
    ...(bin === undefined ? {} : { bin }),
    ...(description === undefined ? {} : { description }),
  };
}

async function sourceFiles(dir: string): Promise<readonly string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return sourceFiles(path);
      return Promise.resolve(entry.name.endsWith('.ts') ? [path] : []);
    }),
  );
  return nested.flat();
}

describe('bin better-effect', () => {
  it('[DL-49] the package installs exactly one command, better-effect', async () => {
    const manifest = await readManifest();
    expect(Object.keys(manifest.bin ?? {})).toStrictEqual(['better-effect']);
    expect(manifest.bin?.['better-effect']).toBe('./dist/main.js');
    expect(manifest.description ?? '').not.toMatch(/^be\b/);
  });

  it('[DL-49] help names better-effect', async () => {
    const c = capture();
    expect(await main(['--help'], c.io)).toBe(0);
    expect(c.out.join('')).toBe(USAGE);
    expect(USAGE.startsWith('Usage: better-effect <command> [options]')).toBe(true);
  });

  it('[DL-49] an unknown option of check shows the check usage with the full name', async () => {
    const c = capture();
    expect(await main(['check', '--frobnicate'], c.io)).toBe(2);
    expect(c.err.join('')).toContain('Usage: better-effect check');
  });

  it('[DL-49] an unknown option of bench shows the bench usage with the full name', async () => {
    const c = capture();
    expect(await main(['bench', '--frobnicate'], c.io)).toBe(2);
    expect(c.err.join('')).toContain('Usage: better-effect bench');
  });

  it('[DL-49] an unknown option of upgrade points at the help of the full name', async () => {
    const c = capture();
    expect(await main(['upgrade', '--frobnicate'], c.io)).toBe(2);
    expect(c.err.join('')).toContain('Run better-effect --help');
  });

  it('[DL-49] report without a written report says to run better-effect upgrade first', async () => {
    const empty = await makeProject({});
    const c = capture();
    expect(await main(['report'], { ...c.io, cwd: empty })).toBe(2);
    expect(c.err.join('')).toContain('better-effect upgrade');
    expect(c.err.join('')).not.toMatch(OLD_COMMAND);
  });

  it('[PC-115] no source text of the command names the old short command', async () => {
    const files = await sourceFiles(join(CLI_DIR, 'src'));
    expect(files.length).toBeGreaterThan(0);
    const offenders: string[] = [];
    for (const file of files) {
      const lines = (await readFile(file, 'utf8')).split('\n');
      for (const [index, line] of lines.entries()) {
        if (OLD_COMMAND.test(line))
          offenders.push(`${file.slice(CLI_DIR.length + 1)}:${String(index + 1)}`);
      }
    }
    expect(offenders).toStrictEqual([]);
  });
});
