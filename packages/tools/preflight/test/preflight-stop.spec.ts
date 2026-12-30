import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { main } from '../src/main.ts';
import { argsOf, runUntilFailure } from '../src/preflight-model.ts';
import type { PreflightGroup } from '../src/preflight-model.ts';
import { preflightSettingsOf } from '../src/settings.ts';

const GROUP_LINE: Readonly<RegExp> = Object.freeze(/^(\S+)\s+(\d+\.\d)s {2}(ok|FAIL)$/u);

function groupOf(name: string, args: readonly string[], continueOnFail: boolean): PreflightGroup {
  return { name, command: 'node', args: ['-e', ...args], env: {}, continueOnFail };
}

describe('preflight early stop: unit tests generated from this BDD description: Given a preflight config whose groups run cheap and common failures first, When a group fails, Then the groups after it are not started and are named as skipped, each group line keeps the shape name seconds ok-or-FAIL that the gate of the runner reads, a group marked continueOnFail does not stop the run, and the config file may mark a group with continueOnFail', () => {
  let root = '';
  let written: string[] = [];

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'preflight-stop-'));
    written = [];
    rs.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      written.push(String(chunk));
      return true;
    });
  });

  afterEach(() => {
    rs.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  const settingsOf = (groups: readonly PreflightGroup[]) => ({
    cacheDir: '.nx/cache',
    logDir: 'logs',
    gitDirName: '.git',
    groups,
  });
  const lines = (): readonly string[] => written.join('').split('\n');

  it('[PS-01] every group passes: all groups run in order, no group is skipped and the exit code is 0 (valid)', async () => {
    const code = await main(
      root,
      settingsOf([groupOf('a', [''], false), groupOf('b', [''], false), groupOf('c', [''], false)]),
    );
    expect(code).toBe(0);
    expect(lines().filter((line) => GROUP_LINE.test(line))).toHaveLength(3);
    expect(lines().some((line) => line.startsWith('skipped:'))).toBe(false);
  });

  it('[PS-02] the first group fails: the rest are skipped, never started, printed as lines of the old shape, and one skipped line names them (invalid)', async () => {
    const code = await main(
      root,
      settingsOf([
        groupOf('a', [''], false),
        groupOf('b', ['process.exit(3)'], false),
        groupOf('c', [''], false),
        groupOf('d', [''], false),
      ]),
    );
    expect(code).toBe(1);
    const matched = lines().flatMap((line) => {
      const found = GROUP_LINE.exec(line);
      return found === null ? [] : [`${String(found[1])} ${String(found[3])}`];
    });
    expect(matched).toEqual(['a ok', 'b FAIL', 'c ok', 'd ok']);
    expect(lines()).toContain('skipped: c, d (not run: the group b failed first)');
    expect(existsSync(path.join(root, 'logs', 'b.log'))).toBe(true);
    expect(existsSync(path.join(root, 'logs', 'c.log'))).toBe(false);
    expect(existsSync(path.join(root, 'logs', 'd.log'))).toBe(false);
  });

  it('[PS-03] a failed group that is marked continueOnFail does not stop the run, and a later failure does (valid, invalid)', async () => {
    const seen: string[] = [];
    const results = await runUntilFailure(
      [
        groupOf('stubs', [''], true),
        groupOf('repository', [''], false),
        groupOf('affected', [''], false),
      ],
      async (group) => {
        seen.push(group.name);
        return Promise.resolve({
          name: group.name,
          code: group.name === 'affected' ? 0 : 1,
          seconds: 0,
        });
      },
    );
    expect(seen).toEqual(['stubs', 'repository']);
    expect(results.map((result) => result.skippedAfter)).toEqual([
      undefined,
      undefined,
      'repository',
    ]);
  });

  it('[PS-04] a group that cannot start counts as failed, writes its log and skips the rest (exceptional)', async () => {
    const code = await main(
      root,
      settingsOf([
        {
          name: 'x',
          command: 'no-such-command-for-preflight',
          args: [],
          env: {},
          continueOnFail: false,
        },
        groupOf('y', [''], false),
      ]),
    );
    expect(code).toBe(1);
    expect(lines()).toContain('skipped: y (not run: the group x failed first)');
    expect(existsSync(path.join(root, 'logs', 'y.log'))).toBe(false);
  });

  it('[PS-05] a failing continueOnFail group at the end still gives the exit code 1 and no skipped line (invalid)', async () => {
    const code = await main(
      root,
      settingsOf([groupOf('a', [''], false), groupOf('stubs', ['process.exit(2)'], true)]),
    );
    expect(code).toBe(1);
    expect(lines().some((line) => line.startsWith('skipped:'))).toBe(false);
  });

  it('[PS-06] the config file reads continueOnFail and gives false when the key is absent (valid)', () => {
    const file = path.join(root, 'p.json');
    const group = { name: 'g', command: 'c', args: [], env: {} };
    writeFileSync(
      file,
      JSON.stringify({
        cacheDir: 'c',
        logDir: 'l',
        gitDirName: '.git',
        groups: [group, { ...group, name: 'h', continueOnFail: true }],
      }),
    );
    expect(preflightSettingsOf(file)?.groups.map((entry) => entry.continueOnFail)).toEqual([
      false,
      true,
    ]);
  });

  it('[PS-07] the config file with a continueOnFail that is not a boolean is refused (invalid)', () => {
    const file = path.join(root, 'p.json');
    const group = { name: 'g', command: 'c', args: [], env: {}, continueOnFail: 'yes' };
    writeFileSync(
      file,
      JSON.stringify({ cacheDir: 'c', logDir: 'l', gitDirName: '.git', groups: [group] }),
    );
    expect(preflightSettingsOf(file)).toBeUndefined();
  });

  it('[PS-08] the extra arguments of the variable are added only for a state that names them (valid)', () => {
    const group: PreflightGroup = {
      ...groupOf('affected', [], false),
      args: ['nx', 'affected'],
      argsByEnv: {
        variable: 'PREFLIGHT_STATE',
        values: { green: ['--nx-bail'], 'code-review': ['--nx-bail'] },
      },
    };
    expect(argsOf(group, { PREFLIGHT_STATE: 'green' })).toEqual(['nx', 'affected', '--nx-bail']);
    expect(argsOf(group, { PREFLIGHT_STATE: 'code-review' })).toEqual([
      'nx',
      'affected',
      '--nx-bail',
    ]);
    expect(argsOf(group, { PREFLIGHT_STATE: 'red' })).toEqual(['nx', 'affected']);
  });

  it('[PS-09] a missing or empty variable and an inherited key name add no argument (invalid, exceptional)', () => {
    const group: PreflightGroup = {
      ...groupOf('affected', [], false),
      args: ['nx'],
      argsByEnv: { variable: 'PREFLIGHT_STATE', values: { green: ['--nx-bail'] } },
    };
    expect(argsOf(group, {})).toEqual(['nx']);
    expect(argsOf(group, { PREFLIGHT_STATE: '' })).toEqual(['nx']);
    expect(argsOf(group, { PREFLIGHT_STATE: 'toString' })).toEqual(['nx']);
    expect(argsOf({ ...group, args: ['nx'] }, { OTHER: 'green' })).toEqual(['nx']);
    expect(argsOf(groupOf('plain', ['x'], false), { PREFLIGHT_STATE: 'green' })).toEqual([
      '-e',
      'x',
    ]);
  });

  it('[PS-10] the config file reads argsByEnv and refuses one that is not a variable name and lists of text (valid, invalid)', () => {
    const file = path.join(root, 'p.json');
    const base = { cacheDir: 'c', logDir: 'l', gitDirName: '.git' };
    const group = { name: 'g', command: 'c', args: [], env: {} };
    const rule = { variable: 'V', values: { green: ['--nx-bail'] } };
    writeFileSync(file, JSON.stringify({ ...base, groups: [{ ...group, argsByEnv: rule }] }));
    expect(preflightSettingsOf(file)?.groups[0]?.argsByEnv).toEqual(rule);
    for (const broken of [
      { variable: 1, values: {} },
      { variable: 'V', values: { green: 'x' } },
      'x',
    ]) {
      writeFileSync(file, JSON.stringify({ ...base, groups: [{ ...group, argsByEnv: broken }] }));
      expect(preflightSettingsOf(file)).toBeUndefined();
    }
  });

  it('[PS-11] the real preflight starts a group with the extra arguments of the state in its environment (valid)', async () => {
    rs.stubEnv('PREFLIGHT_STATE', 'green');
    const marker = path.join(root, 'args.txt');
    const code = await main(
      root,
      settingsOf([
        {
          ...groupOf(
            'a',
            [
              `require('fs').writeFileSync(${JSON.stringify(marker)}, process.argv.slice(1).join(','))`,
              '--',
            ],
            false,
          ),
          argsByEnv: { variable: 'PREFLIGHT_STATE', values: { green: ['--nx-bail'] } },
        },
      ]),
    );
    rs.unstubAllEnvs();
    expect(code).toBe(0);
    expect(readFileSync(marker, 'utf8')).toBe('--nx-bail');
  });
});
