import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execPath } from 'node:process';
import { describe, expect, it } from '@rstest/core';
import { op, panic } from '@better-effect/kernel';
import { EXIT, HOME_FILES } from '@better-effect/zf-model';
import { isDirect, parseFlags } from '../src/flags.ts';
import { releases } from '../src/releases.ts';

const SRC = path.resolve(import.meta.dirname, '../src');
const SOURCE = '--conditions=@better-effect/source';

describe('process boundaries: Given a parsed command, When the executable starts, Then only start commands enter supervision', () => {
  it('[ZFPROC-01] direct commands, start flags and option values use the same grammar', () => {
    for (const args of [
      ['--help'],
      ['-h'],
      ['--stop'],
      ['--stop', 'now'],
      ['--stop', 'resume'],
      ['--status'],
      ['--check-core'],
      ['--report'],
      ['--cleanup'],
      ['--cleanup', '--apply'],
      ['--dry-start'],
      ['--dry-run'],
      ['--login', 'codex'],
      ['--login=codex'],
    ]) {
      const result = parseFlags(args);
      expect(result.kind === 'ok' && isDirect(result.value), args.join(' ')).toBe(true);
    }
    for (const args of [[], ['--once'], ['--setup'], ['--config=--login']]) {
      const result = parseFlags(args);
      expect(result.kind === 'ok' && !isDirect(result.value), args.join(' ')).toBe(true);
    }
    for (const args of [['--login'], ['--apply'], ['--stop', '--once'], ['--cleanup', '--status']])
      expect(parseFlags(args).kind).toBe('failure');
  });
  it('[ZFPROC-02] a retired environment variable cannot bypass the supervisor', () => {
    const home = mkdtempSync(path.join(tmpdir(), 'zf-boundary-'));
    try {
      const child = spawnSync(
        execPath,
        [SOURCE, path.join(SRC, 'main.ts'), '--once', '--config', 'missing.json'],
        {
          cwd: home,
          env: {
            AGENT_DIRECTOR_HOME: home,
            AGENT_DIRECTOR_CHILD: '1',
            PATH: path.dirname(execPath),
          },
          timeout: 20000,
        },
      );
      expect(child.status).toBe(EXIT.usage);
      expect(readFileSync(path.join(home, HOME_FILES.events), 'utf8')).toContain('process-end');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 30000);
  it('[ZFPROC-03] the internal director rejects direct commands before touching state', () => {
    const home = mkdtempSync(path.join(tmpdir(), 'zf-internal-'));
    try {
      const child = spawnSync(execPath, [SOURCE, path.join(SRC, 'director-main.ts'), '--stop'], {
        env: { AGENT_DIRECTOR_HOME: home },
        timeout: 10000,
      });
      expect(child.status).toBe(EXIT.usage);
      expect(existsSync(path.join(home, HOME_FILES.stop))).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 15000);
  it('[ZFPROC-04] every release runs once even if another fails and a late stop is latched', async () => {
    for (const failure of ['lock', 'signals', 'jobs', 'tooling']) {
      const seen: string[] = [];
      const warnings: string[] = [];
      const owned = releases((line) => {
        warnings.push(line);
      });
      const close = (name: string): void => {
        seen.push(name);
        if (failure === name) panic(name);
      };
      const release = (name: string) =>
        op('test-release')(async () => {
          close(name);
          await Promise.resolve();
        });
      owned.effect('lock', () => release('lock'));
      owned.signals({
        counts: () => ({ sigint: 0, sigterm: 1 }),
        arrival: async () => Promise.resolve(),
        close: () => {
          close('signals');
        },
      });
      owned.effect('jobs', () => release('jobs'));
      owned.sync('tooling', () => {
        close('tooling');
      });
      expect(await owned.close()).toBe(false);
      await owned.close();
      expect(owned.stopped()).toBe(true);
      expect(seen).toStrictEqual(['tooling', 'jobs', 'signals', 'lock']);
      expect(warnings).toHaveLength(1);
    }
  });
});
