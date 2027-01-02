import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { main } from '../src/main.ts';
import type { Io } from '../src/ports.ts';
import { parseUpgradeArgs } from '../src/upgrade/args.ts';
import { fakeWorld } from './support/fake-ports.ts';
import { PACKAGES_DIR } from './support/project.ts';
import { valueOfOp } from './support/op-value.ts';

const USAGE_TEXT = [
  'Usage: better-effect <command> [options]',
  '',
  'Commands:',
  '  upgrade   migrate Effect code to better-effect',
  '              [--only <glob>] [--no-bench] [--report-dir <dir>] [--plan [--json]]',
  '  check     verify a migrated tree',
  '              [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]',
  '',
  'Options:',
  '  --help    show this text',
  '',
].join('\n');

const UPGRADE_USAGE =
  'Usage: better-effect upgrade [--only <glob>] [--no-bench] [--report-dir <dir>] [--plan [--json]]';
const CHECK_USAGE_START =
  'Unknown option: --strict. Usage: better-effect check [--format=text|json|agent] [--batch-size <n>] [--fix [--yes]]';
const ALLOWED_COMMANDS: readonly string[] = ['upgrade', 'check'];
const ALLOWED_FLAGS: readonly string[] = [
  '--help',
  '--only',
  '--no-bench',
  '--report-dir',
  '--plan',
  '--json',
  '--format',
  '--batch-size',
  '--fix',
  '--yes',
];

function capture(): { out: string[]; err: string[]; io: Io } {
  const out: string[] = [];
  const err: string[] = [];
  const io: Io = {
    ...fakeWorld({ files: {} }).ports,
    cwd: '/work/app',
    out: (text) => void out.push(text),
    err: (text) => void err.push(text),
  };
  return { out, err, io };
}

describe('the public surface of the cli', () => {
  it('[AC1] --help prints the usage of the two commands and exits 0', async () => {
    const run = capture();

    expect(await valueOfOp(main(['--help'], run.io))).toBe(0);
    expect(run.out.join('')).toBe(USAGE_TEXT);
  });

  for (const name of ['bench', 'report']) {
    it(`[AC2] the removed command ${name} is an unknown command`, async () => {
      const run = capture();

      expect(await valueOfOp(main([name], run.io))).toBe(2);
      expect(run.err.join('')).toBe(`Unknown command: ${name}\n\n${USAGE_TEXT}`);
    });
  }

  for (const name of ['init', 'eject', 'adopt']) {
    it(`[AC2][regression] the command ${name} that does not exist is an unknown command`, async () => {
      const run = capture();

      expect(await valueOfOp(main([name], run.io))).toBe(2);
      expect(run.err.join('').startsWith(`Unknown command: ${name}\n\nUsage: better-effect`)).toBe(
        true,
      );
    });
  }

  const REMOVED_FLAGS: readonly (readonly [readonly string[], string])[] = [
    [['--deps-from', '/tarballs'], '--deps-from'],
    [['--import-style', 'kit'], '--import-style'],
    [['--semantics', 'timeout=deadline'], '--semantics'],
    [['--no-install'], '--no-install'],
    [['--gate'], '--gate'],
    [['--allow-node-mismatch'], '--allow-node-mismatch'],
    [['--explain'], '--explain'],
    [['--write-config'], '--write-config'],
  ];

  for (const [args, flag] of REMOVED_FLAGS) {
    it(`[AC3] upgrade ${JSON.stringify(args)} exits 2 and lists the valid flags`, async () => {
      const run = capture();

      expect(await valueOfOp(main(['upgrade', ...args], run.io))).toBe(2);
      expect(run.err.join('')).toBe(`Unknown option: ${flag}. ${UPGRADE_USAGE}\n`);
    });
  }

  it('[AC4] check --strict exits 2 and lists the valid flags', async () => {
    const run = capture();

    expect(await valueOfOp(main(['check', '--strict'], run.io))).toBe(2);
    expect(run.err.join('').startsWith(CHECK_USAGE_START)).toBe(true);
  });

  it('[AC8] migration docs omit exit code 5', async () => {
    const guide = await readFile(
      join(PACKAGES_DIR, '..', 'docs/migration/effect-to-better-effect.md'),
      'utf8',
    );
    const llmsGuide = await readFile(
      join(PACKAGES_DIR, '..', 'docs/agent-guide/llms-migration.txt'),
      'utf8',
    );

    expect(guide).not.toContain('| 5 | a harness gate was exceeded (only with --gate) |');
    expect(llmsGuide).not.toContain('5 a harness gate was exceeded (only with --gate)');
  });

  it('[AC9][regression] upgrade with no flags keeps the options its defaults gave', () => {
    const parsed = parseUpgradeArgs([]);

    expect(parsed.kind).toBe('ok');
    expect(parsed.kind === 'ok' ? parsed.options : {}).toMatchObject({
      install: true,
      bench: true,
      reportDir: 'be-migration',
      importStyle: 'packages',
      timeout: 'wait-for-cleanup',
      airlockTransient: 'preserve',
      allowNodeMismatch: false,
    });
  });

  it('[AC11] the README holds the usage text and names no other command or flag', async () => {
    const readme = await readFile(join(PACKAGES_DIR, 'cli', 'README.md'), 'utf8');
    const flags = [...new Set(readme.match(/--[a-z][a-z-]*/g) ?? [])];
    const commands = [...new Set([...readme.matchAll(/better-effect (\w+)/g)].map((m) => m[1]))];

    expect(readme).toContain(USAGE_TEXT);
    expect(flags.filter((flag) => !ALLOWED_FLAGS.includes(flag))).toStrictEqual([]);
    expect(
      commands.filter((name) => name !== undefined && !ALLOWED_COMMANDS.includes(name)),
    ).toStrictEqual([]);
  });
});
