/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- async bodies model ops without awaits; OpContext members are destructured by design */
// Native type-stripping smoke: `node packages/core/test/smoke.ts` runs the package straight from .ts.
// Prints "core smoke ok" and exits 0 when every check holds; any mismatch exits 1 (CORE_SMOKE_BREAK=1
// makes one expectation wrong on purpose, which proves the smoke can fail).
import { NamedError, airlock, all, op, recover, resource, run, timeout } from '../src/index.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';

const mismatches: string[] = [];

function check(label: string, actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    mismatches.push(
      `${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

class Bad extends NamedError('Bad') {}
class Slow extends NamedError('Slow')<{ readonly cause: unknown }> {}

const broken = process.env['CORE_SMOKE_BREAK'] === '1';

// one op through use
const inner = op('inner')(async () => 1);
const outer = op('outer')(async ({ use }) => (await use(inner)) + 1);
check('use', await run(outer), { kind: 'ok', value: 2 });

// one fail handled by recover
const failing = op<{ errors: Bad }>('failing')(async ({ fail }) => fail(new Bad()));
check('recover', await run(recover(failing, { Bad: () => 'fallback' })), {
  kind: 'ok',
  value: 'fallback',
});

// one all over three ops
const three = [1, 2, 3].map((n) => op('three')(async () => n));
check('all', await run(all(three)), {
  kind: 'ok',
  value: broken ? [1, 2, 4] : [1, 2, 3],
});

// one timeout on a manual clock
const clock = manualClock();
const slow = op('slow')(async ({ sleep }) => {
  await sleep(100);
  return 'late';
});
const limited = run(timeout(slow, 10), {}, { clock });
await clock.advance(10);
const limitedOutcome = await limited;
check('timeout', limitedOutcome.kind, 'failure');

// one airlock call
const guarded = airlock({ classify: (cause) => new Slow({ cause }) });
check('airlock', await run(guarded(() => Promise.resolve(5))), {
  kind: 'ok',
  value: 5,
});

// one resource with await using
let released = 0;
const lease = resource(
  op('smoke-57')(async () => 'conn'),
  () => {
    released += 1;
  },
);
const using = op('using')(async ({ use }) => {
  await using held = await use(lease);
  return held.value;
});
check('resource', await run(using), { kind: 'ok', value: 'conn' });
check('release', released, 1);

if (mismatches.length > 0) {
  process.exitCode = 1;
  console.error(mismatches.join('\n'));
} else {
  console.log('core smoke ok');
}
