import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { scenario as clockScenario } from '../../../../docs/migration/examples/clock/after.ts';
import { scenario as cacheMemoScenario } from '../../../../docs/migration/examples/cache-memo/after.ts';
import { scenario as causeSettleScenario } from '../../../../docs/migration/examples/cause-settle/after.ts';
import { scenario as forkScopeScenario } from '../../../../docs/migration/examples/fork-scope/after.ts';
import { scenario as loggingScenario } from '../../../../docs/migration/examples/logging/after.ts';
import { scenario as promiseInteropScenario } from '../../../../docs/migration/examples/promise-interop/after.ts';
import { scenario as raceAnyScenario } from '../../../../docs/migration/examples/race-any/after.ts';
import { scenario as retryScenario } from '../../../../docs/migration/examples/retry/after.ts';
import { scenario as runnersScenario } from '../../../../docs/migration/examples/runners/after.ts';
import { scenario as servicesWireScenario } from '../../../../docs/migration/examples/services-wire/after.ts';
import { scenario as timeoutScenario } from '../../../../docs/migration/examples/timeout/after.ts';
import { scenario as buildFailureScenario } from '../../../../docs/migration/examples/build-failure/after.ts';
import { scenario as errorNameScenario } from '../../../../docs/migration/examples/error-name/after.ts';
import { scenario as unwrapEdgeScenario } from '../../../../docs/migration/examples/unwrap-edge/after.ts';
import { scenario as namedOpScenario } from '../../../../docs/migration/examples/named-op/after.ts';
import { scenario as idempotentRetryScenario } from '../../../../docs/migration/examples/idempotent-retry/after.ts';
import { scenario as airlockNoRetryScenario } from '../../../../docs/migration/examples/airlock-no-retry/after.ts';
import { guidePath, readOrEmpty, root } from './support/migration-guide.ts';

const examplesDir = path.join(root, 'docs/migration/examples');

interface Example {
  readonly topic: string;
  readonly run: () => Promise<readonly string[]>;
  readonly expected: readonly string[];
}

const EXAMPLES: readonly Example[] = [
  {
    topic: 'runners',
    run: runnersScenario,
    expected: ['ok:42', 'err:not-found'],
  },
  {
    topic: 'promise-interop',
    run: promiseInteropScenario,
    expected: ['value:5', 'err:store-error:boom', 'aborted:true'],
  },
  {
    topic: 'race-any',
    run: raceAnyScenario,
    expected: ['race:fast', 'any:second', 'losers-aborted:true'],
  },
  {
    topic: 'timeout',
    run: timeoutScenario,
    expected: ['done:ok', 'timeout:50'],
  },
  {
    topic: 'fork-scope',
    run: forkScopeScenario,
    expected: ['acquire', 'use', 'release', 'acquire', 'use-failed', 'release'],
  },
  {
    topic: 'retry',
    run: retryScenario,
    expected: ['attempts:3', 'value:ok', 'attempts:3', 'gave-up:boom'],
  },
  {
    topic: 'cache-memo',
    run: cacheMemoScenario,
    expected: ['first:1', 'second:1', 'calls:1', 'other-key:2', 'calls:2'],
  },
  {
    topic: 'services-wire',
    run: servicesWireScenario,
    expected: ['db:ready', 'handler:42', 'disposed:handler,db'],
  },
  {
    topic: 'cause-settle',
    run: causeSettleScenario,
    expected: ['settled:err:bad', 'settled:ok:1', 'never-throws:true'],
  },
  {
    topic: 'clock',
    run: clockScenario,
    expected: ['t0:0', 't1:1000', 'fired:true'],
  },
  {
    topic: 'logging',
    run: loggingScenario,
    expected: ['info:started', 'error:failed:boom'],
  },
  {
    topic: 'build-failure',
    run: buildFailureScenario,
    expected: [
      'kept:failure',
      'kept:failure',
      'builds:1',
      'retried:failure',
      'retried:ok',
      'builds:2',
    ],
  },
  {
    topic: 'error-name',
    run: errorNameScenario,
    expected: ['failure:NotFound', 'recovered:guest'],
  },
  {
    topic: 'unwrap-edge',
    run: unwrapEdgeScenario,
    expected: ['value:5', 'rejected:true'],
  },
  {
    topic: 'named-op',
    run: namedOpScenario,
    expected: ['name:loadUser', 'value:ada'],
  },
  {
    topic: 'idempotent-retry',
    run: idempotentRetryScenario,
    expected: ['unmarked:function', 'calls:2', 'value:row'],
  },
  {
    topic: 'airlock-no-retry',
    run: airlockNoRetryScenario,
    expected: ['outcome:failure', 'calls:1'],
  },
];

describe('migration guide examples', () => {
  it('[EX-01] every topic has a before text that does not import Effect', () => {
    for (const { topic } of EXAMPLES) {
      const text = readOrEmpty(path.join(examplesDir, topic, 'before.txt'));
      expect(text.trim(), topic).not.toBe('');
      expect(/from\s+['"]effect|require\(\s*['"]effect|import\s+['"]effect/.test(text), topic).toBe(
        false,
      );
    }
  });

  it('[EX-02] every after file uses a workspace package', () => {
    for (const { topic } of EXAMPLES) {
      const code = readOrEmpty(path.join(examplesDir, topic, 'after.ts'));
      expect(/from\s+'@better-effect\/[a-z-]+'/.test(code), topic).toBe(true);
    }
  });

  it('[EX-03] every after file type-checks against the workspace packages', () => {
    const tsc = path.join(root, 'node_modules/typescript/bin/tsc');
    const run = (): string =>
      execFileSync(process.execPath, [tsc, '-p', path.join(examplesDir, 'tsconfig.json')], {
        cwd: root,
        encoding: 'utf8',
      });
    expect(run).not.toThrow();
  });

  for (const { topic, run, expected } of EXAMPLES) {
    it(`[EX-04] ${topic}: running the after file gives the documented log`, async () => {
      expect(await run()).toStrictEqual(expected);
    });

    it(`[EX-05] ${topic}: a second run gives the same log`, async () => {
      const first = await run();
      expect(await run()).toStrictEqual(first);
    });

    it(`[EX-06] ${topic}: the scenario finishes without real waiting`, async () => {
      const started = Date.now();
      await run();
      expect(Date.now() - started).toBeLessThan(2000);
    });

    it(`[EX-07] ${topic}: the guide embeds both sides`, () => {
      const guide = readOrEmpty(guidePath);
      expect(guide).not.toBe('');
      const before = readOrEmpty(path.join(examplesDir, topic, 'before.txt')).trim();
      const after = readOrEmpty(path.join(examplesDir, topic, 'after.ts')).trim();
      expect(before).not.toBe('');
      expect(guide).toContain(before);
      expect(guide).toContain(after);
    });
  }
});
