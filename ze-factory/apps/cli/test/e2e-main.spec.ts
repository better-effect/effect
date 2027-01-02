import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/kernel';
import { execOf } from '@better-effect/zf-host-node';
import { HOME_FILES, HOME_VARIABLE } from '@better-effect/zf-model';
import { sampleState } from '@better-effect/zf-testkit';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const MAIN = path.join(ROOT, 'ze-factory/apps/cli/src/main.ts');
const CONFIG = path.join(ROOT, 'ze-factory/config/ze-factory.json');
const E2E_TIMEOUT_MS = 60_000;

interface Ended {
  readonly code: number;
  readonly text: string;
}

describe('agent-director main e2e: unit tests generated from this BDD description: Given a temp home and the real main.ts started by node, When the flags that need no GitHub are given, Then the process answers with the documented text and exit code', () => {
  let home = '';

  beforeEach(() => {
    home = mkdtempSync(path.join(tmpdir(), 'ad-main-'));
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  const started = async (
    args: readonly string[],
    env: NodeJS.ProcessEnv = {},
    config = CONFIG,
  ): Promise<Ended> => {
    const exec = execOf({ ...process.env, ...env, [HOME_VARIABLE]: home });
    const result = await run(
      exec({
        command: process.execPath,
        args: ['--conditions=@better-effect/source', MAIN, '--config', config, ...args],
        cwd: ROOT,
        timeout: E2E_TIMEOUT_MS,
      }),
    );
    return result.kind === 'ok'
      ? { code: result.value.code, text: `${result.value.stdout}${result.value.stderr}` }
      : { code: -1, text: result.kind };
  };

  it(
    '[ADEM-09] reports an unknown label on stderr or stdout and fails without deleting it',
    async () => {
      const log = path.join(home, 'calls');
      writeFileSync(
        path.join(home, 'gh'),
        [
          `#!${process.execPath}`,
          "const fs=require('node:fs');",
          'const args=process.argv.slice(2);',
          "fs.appendFileSync(process.env.CALL_LOG, args.join(' ')+'\\n');",
          "if(args.includes('user')) console.log(process.env.TEST_LOGIN);",
          "if(args.includes('--paginate')) console.log('unknown:legacy\\tffffff\\tLegacy');",
        ].join('\n'),
        { mode: 0o755 },
      );
      const result = await started(['--labels'], { PATH: home, CALL_LOG: log });
      expect(result.text).toContain('unknown unknown:legacy');
      expect(result.code).toBe(1);
      expect(readFileSync(log, 'utf8').trim().split('\n')).toHaveLength(1);
      const config = path.join(home, 'project.json');
      const labels = path.join(home, 'labels.md');
      writeFileSync(labels, '| type:fix | triage | abcdef | Correct behavior | - |');
      writeFileSync(
        config,
        readFileSync(CONFIG, 'utf8').replace('ze-factory/config/labels.md', labels),
      );
      const denied = await started(
        ['--sync-labels'],
        { PATH: home, CALL_LOG: log, TEST_LOGIN: 'unrelated' },
        config,
      );
      expect(denied.text).toContain('not a configured maintainer');
      expect(denied.code).toBe(1);
      const refused = await started(
        ['--apply-label-migration'],
        { PATH: home, CALL_LOG: log, TEST_LOGIN: 'unrelated' },
        config,
      );
      expect(refused.code).toBe(1);
      expect(refused.text).toContain('not a configured maintainer');
      const sync = await started(
        ['--sync-labels'],
        { PATH: home, CALL_LOG: log, TEST_LOGIN: 'valorkin' },
        config,
      );
      expect(sync.code).toBe(1);
      expect(sync.text).toContain('unknown unknown:legacy');
      const calls = readFileSync(log, 'utf8').trim().split('\n');
      expect(calls).toHaveLength(7);
      expect(calls[5]).toContain('POST');
      expect(calls[5]).toContain('name=type:fix');
      expect(calls[6]).toContain('--paginate');
      expect(calls.join(' ')).not.toContain('DELETE');
    },
    E2E_TIMEOUT_MS,
  );

  it(
    '[ADEM-01] --help prints the usage with the flags of the runner and exits 0',
    async () => {
      const ended = await started(['--help']);
      expect(ended.code).toBe(0);
      for (const flag of [
        '--once',
        '--max-items-per-slot',
        '--base-ref',
        '--hc',
        '--check-core',
        '--dry-run',
        '--first',
      ]) {
        expect(ended.text).toContain(flag);
      }
    },
    E2E_TIMEOUT_MS,
  );

  it(
    '[ADEM-02] an unknown flag exits 2 and names the flag',
    async () => {
      const ended = await started(['--bogus']);
      expect(ended.code).toBe(2);
      expect(ended.text).toContain('--bogus');
    },
    E2E_TIMEOUT_MS,
  );

  it(
    '[ADEM-03] --status with no state file in the home exits 0 and says so',
    async () => {
      const ended = await started(['--status']);
      expect(ended.code).toBe(0);
      expect(ended.text).toContain('no state file');
    },
    E2E_TIMEOUT_MS,
  );

  it(
    '[ADEM-04] --status reads the state file of AGENT_DIRECTOR_HOME',
    async () => {
      writeFileSync(path.join(home, HOME_FILES.state), JSON.stringify(sampleState()));
      const ended = await started(['--status']);
      expect(ended.code).toBe(0);
      expect(ended.text).toContain('mbp-worker-1');
    },
    E2E_TIMEOUT_MS,
  );

  it(
    '[ADEM-14] --dry-start reads the real config, process files and state and exits 0, a state file that does not decode exits 1 and is named, and neither takes the lock (valid, invalid)',
    async () => {
      writeFileSync(path.join(home, HOME_FILES.state), JSON.stringify(sampleState()));
      const good = await started(['--dry-start']);
      expect(good.text).toContain('can take the runs back');
      expect(good.code).toBe(0);
      writeFileSync(path.join(home, HOME_FILES.state), '{"version":999}');
      const bad = await started(['--dry-start']);
      expect(bad.code).toBe(1);
      expect(bad.text).toContain('dry-start: ');
      expect(existsSync(path.join(home, 'director.lock'))).toBe(false);
    },
    2 * E2E_TIMEOUT_MS,
  );

  it(
    '[ADEM-05] --stop with no running director exits 0 and writes nothing',
    async () => {
      const ended = await started(['--stop']);
      expect(ended.code).toBe(0);
      expect(ended.text).toContain('Nothing to stop');
    },
    E2E_TIMEOUT_MS,
  );

  it(
    '[ADEM-06] a flag with a wrong value exits 2 before anything is read',
    async () => {
      const ended = await started(['--max-items', 'many']);
      expect(ended.code).toBe(2);
    },
    E2E_TIMEOUT_MS,
  );

  it('[ADEM-07] the root script runs this main.ts with the config file that exists', () => {
    const scripts: unknown = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const text = JSON.stringify(scripts);
    expect(text).toContain('ze-factory/apps/cli/src/main.ts');
    expect(text).toContain('ze-factory/config/ze-factory.json');
    const config: unknown = JSON.parse(readFileSync(CONFIG, 'utf8'));
    expect(typeof config === 'object' && config !== null ? Object.keys(config) : []).toEqual(
      expect.arrayContaining(['cleanRoom', 'attemptsFolder', 'questionQueue']),
    );
  });

  it('[ADEM-08B] every self path exists, and every package folder under ze-factory lies under a self path, so a newer runner on the base is seen wherever its code lives', () => {
    const config: unknown = JSON.parse(readFileSync(CONFIG, 'utf8'));
    const selfPaths: readonly string[] =
      typeof config === 'object' && config !== null && 'selfPaths' in config
        ? (Array.isArray(config.selfPaths) ? config.selfPaths : []).map(String)
        : [];
    expect(selfPaths.filter((entry) => !existsSync(path.join(ROOT, entry)))).toStrictEqual([]);
    const packages = readdirSync(path.join(ROOT, 'ze-factory'), { withFileTypes: true })
      .filter((group) => group.isDirectory() && group.name !== 'node_modules')
      .flatMap((group) =>
        readdirSync(path.join(ROOT, 'ze-factory', group.name), { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
          .map((entry) => `ze-factory/${group.name}/${entry.name}`),
      );
    expect(packages.length).toBeGreaterThan(10);
    const outside = packages.filter(
      (folder) => !selfPaths.some((entry) => folder === entry || folder.startsWith(`${entry}/`)),
    );
    expect(outside).toStrictEqual([]);
  });

  it('[ADEM-08] the config names the report tools and, as self paths, the whole runner under ze-factory, which holds its config file too, and the preflight tool and its config, and no command names the old folders', () => {
    const config: unknown = JSON.parse(readFileSync(CONFIG, 'utf8'));
    const record: Readonly<Record<string, unknown>> =
      typeof config === 'object' && config !== null ? { ...config } : {};
    const command = (key: string): string => JSON.stringify(record[key]);
    expect(command('otelReport')).toContain('ze-factory/apps/cli/src/otel-report-main.ts');
    expect(command('workerReport')).toContain('ze-factory/apps/worker-report/src/main.ts');
    expect(command('cleanRoom')).toContain('{present}ze-factory');
    const selfPaths = record['selfPaths'];
    expect(Array.isArray(selfPaths) ? selfPaths : []).toEqual([
      'ze-factory',
      'packages/tools/preflight',
      'tools/config/preflight',
    ]);
    const text = JSON.stringify(record);
    expect(text).not.toContain('packages/ai-sdlc');
    expect(text).not.toContain('packages/tools/otel-report');
    expect(text).not.toContain('packages/tools/worker-report');
    expect(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).not.toContain('packages/ai-sdlc');
  });
});
