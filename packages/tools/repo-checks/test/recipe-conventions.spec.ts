import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { TEMPLATES } from '../../../cli/src/generate.ts';
import { REPOSITORY_ROOT } from '../src/index.ts';
import { realClockUses } from '../src/real-clock-uses.ts';
import { retryNumbers } from '../src/retry-numbers.ts';
import { untestedRules } from '../src/untested-rules.ts';
import type { RecipeTest } from '../src/untested-rules.ts';

const TESTS_FOLDER = 'packages/recipes/test';
const SPEC_FILE = 'docs/specs/api-spec-all.md';
const DEMO_SPEC =
  '- **S-demo-01** First.\n- **S-demo-02 Second.** Text.\n- **S-other-01** Third.\n';

const tag = (id: string): string => `[${id}]`;

const repoText = (file: string): string => readFileSync(path.join(REPOSITORY_ROOT, file), 'utf8');

function codesOf(problems: readonly string[]): readonly string[] {
  return problems.map((problem) => problem.split('`')[1] ?? problem);
}

const clockCodes = (text: string): readonly string[] =>
  codesOf(realClockUses({ file: 'demo.spec.ts', text }));

const retryCodes = (text: string): readonly string[] =>
  codesOf(retryNumbers({ file: 'demo.ts', text }));

const demoTest = (text: string, recipe = 'demo', file = 'demo.spec.ts'): RecipeTest => ({
  recipe,
  file,
  text,
});

const idsIn = (problems: readonly string[]): readonly string[] =>
  problems.map((problem) => problem.split(' ')[0] ?? problem);

function recipeTests(): readonly RecipeTest[] {
  const folder = path.join(REPOSITORY_ROOT, TESTS_FOLDER);
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.ts'))
    .map((name) => {
      const file = `${TESTS_FOLDER}/${name.replaceAll(path.sep, '/')}`;
      return demoTest(repoText(file), name.split(path.sep)[0], file);
    });
}

describe('the clock of a recipe test', () => {
  it('[RTC-01] a sleep on the real clock is reported with the file, the line and the call', () => {
    const text = `const wait = 5;\nawait new Promise((done) => setTimeout(done, wait));\n`;
    expect(realClockUses({ file: 'demo.spec.ts', text })).toStrictEqual([
      'demo.spec.ts:2: `setTimeout` reads the real clock; run the op with `fakeClock`',
    ]);
  });

  it('[RTC-02] each name of a host clock is reported, also under a new name', () => {
    const text = `
      import { setTimeout as pause } from 'node:timers/promises';
      globalThis.setTimeout(run, 5);
      const started = Date.now();
      const later = performance.now;
      const { setTimeout: wait } = globalThis;
      const host = globalThis;
      host['setTimeout'](run, 5);
      later();
      wait(run, 5);
      await pause(5);
    `;
    expect(clockCodes(text)).toStrictEqual([
      'node:timers/promises',
      'globalThis.setTimeout',
      'Date.now',
      'performance.now',
      'setTimeout: wait',
      "host['setTimeout']",
    ]);
  });

  it('[RTC-03] a fake clock with virtual sleeps passes', () => {
    const text = `
      import { fakeClock } from '@better-effect/test';
      const clock = fakeClock();
      const virtual = fakeClock({ now: 0, sleep: 'virtual' });
      await clock.sleep(50);
      await virtual.sleep(50);
      const fake = { setTimeout: 'setTimeout' };
      fake.setTimeout;
      type Timer = typeof setTimeout;
      new Date(0);
      Date.parse('2026-01-01');
    `;
    expect(clockCodes(text)).toStrictEqual([]);
  });

  it('[RTC-13] each way to load, wrap and pass on a clock gives one report', () => {
    const text = `
      import 'timers';
      const hooks = await import('node:perf_hooks');
      (globalThis as Host).setTimeout?.(() => { outer(() => setTimeout(run, 1)); }, 5);
      schedule(setTimeout);
      const ports = { setTimeout };
      new Date();
      function hidden(setTimeout: Later): void { setTimeout(run, 1); }
    `;
    expect(clockCodes(text)).toStrictEqual([
      'timers',
      'node:perf_hooks',
      '(globalThis as Host).setTimeout',
      'setTimeout',
      'setTimeout',
      'setTimeout',
      'new Date()',
      'setTimeout',
    ]);
  });

  it('[RTC-14] a type, a string, a comment, an empty file and setImmediate pass', () => {
    const text = `
      type Host = typeof globalThis.setTimeout;
      interface Later { setTimeout(run: () => void): void }
      const words = 'setTimeout(run, 5) and Date.now()';
      // await setTimeout(5);
      const known = typeof setTimeout === 'function';
      setImmediate(run);
    `;
    expect(clockCodes(text)).toStrictEqual([]);
    expect(clockCodes('')).toStrictEqual([]);
  });

  it('[RTC-18] AbortSignal.timeout, process.hrtime and Date() without new are reported', () => {
    const text = `
      const signal = AbortSignal.timeout(50);
      const { timeout } = AbortSignal;
      const turn = process.hrtime.bigint();
      const today = Date();
      AbortSignal.any([signal]);
    `;
    expect(clockCodes(text)).toStrictEqual([
      'AbortSignal.timeout',
      'timeout',
      'process.hrtime',
      'Date()',
    ]);
  });

  it('[RTC-19] DEFAULT_CLOCK is reported when it is called, passed on, renamed or read from a namespace', () => {
    const text = `
      import * as kernel from '@better-effect/kernel';
      import { DEFAULT_CLOCK, DEFAULT_CLOCK as host } from '@better-effect/core';
      import { DEFAULT_CLOCK as own } from './clock.ts';
      await DEFAULT_CLOCK.sleep(50);
      await run(op, {}, { clock: DEFAULT_CLOCK });
      await host.sleep(50);
      await kernel.DEFAULT_CLOCK.sleep(50);
      await own.sleep(50);
    `;
    expect(clockCodes(text)).toStrictEqual([
      'DEFAULT_CLOCK',
      'DEFAULT_CLOCK',
      'host',
      'kernel.DEFAULT_CLOCK',
    ]);
  });

  it('[RTC-20] a fakeClock with real sleeps is reported by its option', () => {
    const text = `
      import { fakeClock as clockOf } from '@better-effect/kernel';
      import { fakeClock } from './clock.ts';
      const SLEEP = 'real';
      const options = { sleep: SLEEP };
      clockOf({ sleep: 'real' });
      clockOf({ now: 0, ...options });
      clockOf({ ...options, sleep: 'virtual' });
      fakeClock({ sleep: 'real' });
    `;
    expect(realClockUses({ file: 'demo.spec.ts', text })).toStrictEqual([
      "demo.spec.ts:6: `clockOf({ sleep: 'real' })` sleeps on the real clock; remove the option `sleep`",
      'demo.spec.ts:7: `clockOf({ now: 0, ...options })` sleeps on the real clock; remove the option `sleep`',
    ]);
  });
});

describe('the retry numbers of a recipe', () => {
  it('[RTC-04] a retry count is reported with the file, the line and the number', () => {
    const text = `import { retry } from '@better-effect/schedule';\nretry(fetchUser, { times: 3 });\n`;
    expect(retryNumbers({ file: 'demo.ts', text })).toStrictEqual([
      'demo.ts:2: `3` is a retry number; import it from the policies module',
    ]);
  });

  it('[RTC-05] a delay, a policy and a constant of a retry hold no number', () => {
    const text = `
      import { airlock, retry as again } from '@better-effect/core';
      const MAX_RETRIES = 4;
      const WAIT = 250;
      airlock({ classify, delay: WAIT });
      again(fetchUser, { times: MAX_RETRIES, policy: ({ attempt }) => attempt * 100 });
    `;
    expect(retryCodes(text)).toStrictEqual(['4', '250', '100']);
  });

  it('[RTC-06] the value 0, a status, a port and the retry of another library pass', () => {
    const text = `
      import { airlock } from '@better-effect/core';
      import { retry } from 'other-library';
      const RETRY_STATUS = 503;
      const PORT = 8080;
      const NO_RETRIES = 0;
      airlock({ classify, times: 0 });
      retry(fetchUser, { times: 3 });
    `;
    expect(retryCodes(text)).toStrictEqual([]);
  });

  it('[RTC-15] each way to load, wrap and nest a retry gives one report', () => {
    const text = `
      import * as schedule from '@better-effect/schedule';
      const { retry } = await import('@better-effect/schedule');
      const shared = { times: 2 };
      const limits = { wait: 30 };
      retry(retry(fetchUser, shared), { ...shared, delay: limits.wait });
      schedule['retry'](fetchUser, ({ times: (5 as number) }) satisfies Options);
      schedule.retry?.(fetchUser, { policy: schedule.maxElapsed(steps, 6 * SECOND) });
      function hidden(retry: Again): void { retry(fetchUser, { times: slow ? 7 : 0 }); }
    `;
    expect(retryCodes(text)).toStrictEqual(['2', '30', '5', '6 * SECOND', '7']);
  });

  it('[RTC-16] a number of the op, a string, a comment and an empty file pass', () => {
    const text = `
      import { retry } from '@better-effect/schedule';
      import { RETRY_TIMES } from './policies.ts';
      retry(fetchPage(3), { times: RETRY_TIMES });
      retry(op('page')(async () => 5), { times: RETRY_TIMES });
      const words = 'retry(fetchUser, { times: 3 })';
      // retry(fetchUser, { times: 3 });
      [1, 2].entries();
    `;
    expect(retryCodes(text)).toStrictEqual([]);
    expect(retryCodes('')).toStrictEqual([]);
  });

  it('[RTC-21] the count of a retry loop that a recipe writes by hand is reported', () => {
    const text = `
      const extraTries = mayRetry ? 3 : 0;
      const limit = 4;
      const LIMITS = { tries: 5 };
      let triesLeft = 6;
      function again(maxTries = 7): void {}
      for (let retried = 0; retried < 8; retried += 1) run();
      while (retried < limit) run();
      if (9 <= ctx.attempt + retried) stop();
      if (retried++ === 10) stop();
      if (retried < LIMITS.tries) stop();
    `;
    expect(retryCodes(text)).toStrictEqual(['3', '4', '5', '6', '7', '8', '9', '10']);
  });

  it('[RTC-22] the wait of a retry loop that a recipe writes by hand holds no number', () => {
    const text = `
      await ctx.sleep(Math.min(2000, 100 * 2 ** retried));
      const ceiling = Math.min(MAX_DELAY, 50 * Math.pow(3, ctx.attempt - 1));
      backoff *= 4;
      const nextBackoff = 5 * retried;
    `;
    expect(retryCodes(text)).toStrictEqual(['2000', '100', '2', '50', '3', '4', '5 * retried']);
  });

  it('[RTC-23] a retry loop with imported numbers, the first try, a status and a header pass', () => {
    const text = `
      import { AIRLOCK_RETRY_BASE, AIRLOCK_RETRY_FACTOR } from '@better-effect/core';
      import { AIRLOCK_RETRY_MAX_DELAY, AIRLOCK_RETRY_TIMES } from '@better-effect/core';
      const extraTries = mayRetry ? AIRLOCK_RETRY_TIMES : 0;
      for (let retried = 0; ; retried += 1) {
        const ending = await runOnce(body, run, ctx.attempt + retried);
        if (!(isConflict(ending) && retried < extraTries)) break;
        const wait = AIRLOCK_RETRY_BASE * AIRLOCK_RETRY_FACTOR ** retried;
        await ctx.sleep(Math.ceil(ctx.random() * Math.min(AIRLOCK_RETRY_MAX_DELAY, wait)));
      }
      let attempt = 1;
      function again(attempt = 1): void {}
      const isFirst = attempt === 1;
      const canRetry = status === 503;
      const pause = retryAfter * 1000;
      const MAX_ENTRIES = 50;
      if (entries < 3) stop();
    `;
    expect(retryCodes(text)).toStrictEqual([]);
  });

  it('[RTC-24] a step of one, the header Retry-After and a list of statuses pass', () => {
    const lines = [
      'if (retried + 1 < extraTries) run();',
      'if (ctx.attempt + 1 >= maxTries) stop();',
      'if (retried < extraTries - 1) run();',
      'const nextAttempt = ctx.attempt + 1;',
      'let attempt = ctx.attempt + 1;',
      'const lastTry = extraTries - 1;',
      'if (triesLeft > -1) run();',
      'const maxTries = 1 + AIRLOCK_RETRY_TIMES;',
      'const backoff = BASE * FACTOR ** (attempt - 1);',
      'let attempt = 1; const lastAttempt = attempt;',
      'const previous = attempt + 1; const attempt = previous - 1;',
      "import { retry } from '@better-effect/core'; retry(op, { delay: (n) => BASE * (n - 1) });",
      'const retryAfter = Number(header) * 1000;',
      'const retryOn = [408, 429];',
    ];
    expect(lines.flatMap(retryCodes)).toStrictEqual([]);
  });

  it('[RTC-25] a larger step, a constant of one and a constant under a step are reported', () => {
    const lines = [
      'if (retried + 3 < extraTries) run();',
      'const MAX_RETRIES = 1;',
      'const ONE = 1; const MAX_TRIES = ONE;',
      'const limit = 4; const maxTries = limit - 1;',
      'const maxTries = 1 + 1;',
    ];
    expect(lines.flatMap(retryCodes)).toStrictEqual(['retried + 3', '1', '1', '4', '1 + 1']);
  });
});

describe('the S-rules of a started area', () => {
  it('[RTC-07] a rule with no recipe test is reported by its id', () => {
    const first = demoTest(`it('${tag('S-demo-01')} first', run);`);
    expect(untestedRules(DEMO_SPEC, [first])).toStrictEqual([
      'S-demo-02 has no recipe test; put the id in the title of its test',
    ]);
  });

  it('[RTC-08] a folder or a title starts an area, and no test starts none', () => {
    const cited = demoTest(`it('${tag('S-demo-01')} first', run);`, 'shared');
    expect(untestedRules(DEMO_SPEC, [])).toStrictEqual([]);
    expect(idsIn(untestedRules(DEMO_SPEC, [demoTest('')]))).toStrictEqual([
      'S-demo-01',
      'S-demo-02',
    ]);
    expect(idsIn(untestedRules(DEMO_SPEC, [cited]))).toStrictEqual(['S-demo-02']);
  });

  it('[RTC-09] a skipped test, a comment and a longer number give no credit', () => {
    const text = `
      it.skip('${tag('S-demo-01')} first', run);
      it.todo('${tag('S-demo-01')} first');
      it.skipIf(slow)('${tag('S-demo-01')} first', run);
      it.runIf(slow)('${tag('S-demo-01')} first', run);
      it.fails('${tag('S-demo-01')} first', run);
      describe.skip('later', () => { it('${tag('S-demo-01')} first', run); });
      // it('${tag('S-demo-01')} first', run);
      it('${tag('S-demo-011')} longer', run);
      it('${tag('S-demo-02')} second', run);
    `;
    expect(idsIn(untestedRules(DEMO_SPEC, [demoTest(text)]))).toStrictEqual([
      'S-demo-01',
      'S-demo-011',
    ]);
  });

  it('[RTC-10] a spec with no rule and an unknown id are reported', () => {
    const unknown = demoTest(`it('${tag('S-gone-01')} gone', run);`, 'shared');
    expect(untestedRules('# No rules\n', [])).toStrictEqual(['the spec holds no S-rule']);
    expect(idsIn(untestedRules(DEMO_SPEC, [unknown]))).toStrictEqual(['S-gone-01']);
  });

  it('[RTC-17] template titles, two ids, it.each and Windows line ends give credit', () => {
    const title = `${tag('S-demo-01')} ${tag('S-demo-02')} \${'row'}`;
    const table = demoTest(`it.each(rows)(\`${title}\`, run);`);
    const hidden = demoTest(`const TITLE = '[S-demo-01]'; it(TITLE, run); check('S-demo-02');`);
    const plain = demoTest(`test('${tag('S-demo-01')} ${tag('S-demo-02')}', run);`);
    const spec = DEMO_SPEC.replaceAll('\n', '\r\n');
    expect(untestedRules(spec, [table])).toStrictEqual([]);
    expect(untestedRules(spec, [plain])).toStrictEqual([]);
    expect(idsIn(untestedRules(spec, [hidden]))).toStrictEqual(['S-demo-01', 'S-demo-02']);
  });
});

describe('the recipes of this repository', () => {
  it('[RTC-11] the recipe tests use no real clock and cover each started area', () => {
    const tests = recipeTests();
    expect(tests.flatMap(realClockUses)).toStrictEqual([]);
    expect(untestedRules(repoText(SPEC_FILE), tests)).toStrictEqual([]);
  });

  it('[RTC-12] the generated recipes hold no retry number', () => {
    const recipes = Object.values(TEMPLATES).map((template) => ({
      file: template.path,
      text: template.text({ importStyle: 'packages', extension: '.ts' }),
    }));
    expect(recipes).not.toHaveLength(0);
    expect(recipes.flatMap(retryNumbers)).toStrictEqual([]);
  });
});
