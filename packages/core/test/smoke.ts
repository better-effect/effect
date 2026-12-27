import { NamedError, airlock, all, op, recover, resource, run, timeout } from '../src/index.ts';
import { guardedCall } from '../../kernel/test/support/guarded.ts';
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

const broken = process.env['CORE_SMOKE_BREAK'] === '1';

const inner = op('inner')(async () => Promise.resolve(1));
const outer = op('outer')(async (ctx) => (await ctx.use(inner)) + 1);
check('use', await run(outer), { kind: 'ok', value: 2 });

const failing = op<{ errors: Bad }>('failing')((ctx) => ctx.fail(new Bad()));
check('recover', await run(recover(failing, { Bad: () => 'fallback' })), {
  kind: 'ok',
  value: 'fallback',
});

const three = [1, 2, 3].map((n) => op('three')(async () => Promise.resolve(n)));
check('all', await run(all(three)), {
  kind: 'ok',
  value: broken ? [1, 2, 4] : [1, 2, 3],
});

const clock = manualClock();
const slow = op('slow')(async (ctx) => {
  await ctx.sleep(100);
  return 'late';
});
const limited = run(timeout(slow, 10), {}, { clock });
await clock.advance(10);
const limitedOutcome = await limited;
check('timeout', limitedOutcome.kind, 'failure');

check('airlock', await run(guardedCall(airlock, async () => Promise.resolve(5))), {
  kind: 'ok',
  value: 5,
});

let released = 0;
const lease = resource(
  op('smoke-57')(async () => Promise.resolve('conn')),
  () => {
    released += 1;
  },
);
const using = op('using')(async (ctx) => {
  await using held = await ctx.use(lease);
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
