/*
Feature: the command is spelled better-effect
  As a developer or an agent who runs the migration tool from a shell
  I want the installed command, its help and every message to use the one name better-effect
  So that what I read in a hint, a finding or the guide is exactly what I type, with no abbreviation to learn

  Background:
    Given the package @better-effect/cli in the workspace
    And user decision D-H7-07: the old short name is dropped outright, no alias is kept
    And the finding suffix and the catalogue texts are covered by the catalogue feature (packages/lint/test/catalogue.spec.ts)

  @DL-49 @D-H7-07
  Scenario: the package installs exactly one command, better-effect
    When the package manifest of @better-effect/cli is read
    Then its bin field has exactly one key, "better-effect"
    And that key points at ./dist/main.js
    And the description does not start with the old short name

  @DL-49 @D-H7-07
  Scenario: help names better-effect
    When the command runs with --help
    Then the exit code is 0
    And the usage text starts with "Usage: better-effect <command> [options]"

  @DL-49 @D-H7-07
  Scenario: an unknown option of check shows the check usage with the full name
    When the command runs with check --frobnicate
    Then the exit code is 2
    And stderr says "Usage: better-effect check"

  @DL-49 @D-H7-07
  Scenario: an unknown option of bench shows the bench usage with the full name
    When the command runs with bench --frobnicate
    Then the exit code is 2
    And stderr says "Usage: better-effect bench"

  @DL-49 @D-H7-07
  Scenario: an unknown option of upgrade points at the help of the full name
    When the command runs with upgrade --frobnicate
    Then the exit code is 2
    And stderr says "Run better-effect --help"

  @DL-49 @D-H7-07
  Scenario: report without a written report says to run better-effect upgrade first
    Given a working directory without a migration report
    When the command runs with report
    Then the exit code is 2
    And stderr says to run "better-effect upgrade" first

  @PC-115 @D-H7-07
  Scenario: no source text of the command names the old short command
    When every source file of @better-effect/cli is read
    Then none of them spells a command as the old short name followed by check, upgrade, bench, report, an option or <command>


Unit tests are generated from this BDD description.
*/
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { main, USAGE } from '../src/main.ts';
import { nodeIo } from '../src/node-ports.ts';
import { cleanupProjects, makeProject, PACKAGES_DIR } from './support/project.ts';

afterAll(cleanupProjects);

const CLI_DIR = join(PACKAGES_DIR, 'cli');

/** The old short name followed by a command, an option or the `<command>` placeholder, or quoted alone. */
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

interface Manifest {
  readonly bin?: Readonly<Record<string, string>>;
  readonly description?: string;
}

async function readManifest(): Promise<Manifest> {
  const parsed: unknown = JSON.parse(await readFile(join(CLI_DIR, 'package.json'), 'utf8'));
  return parsed as Manifest;
}

async function sourceFiles(dir: string): Promise<readonly string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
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
    expect(Object.keys(manifest.bin ?? {})).toEqual(['better-effect']);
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
      lines.forEach((line, index) => {
        if (OLD_COMMAND.test(line))
          offenders.push(`${file.slice(CLI_DIR.length + 1)}:${String(index + 1)}`);
      });
    }
    expect(offenders).toEqual([]);
  });
});
