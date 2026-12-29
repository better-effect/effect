import { op, panic, run } from '../../../kernel/src/index.ts';
import { settle } from '../../../kernel/src/outcome.ts';
import { deferred } from '../../../kernel/test/support/deferred.ts';
import { flush } from '../../../kernel/test/support/ops.ts';
import { all } from '../../src/index.ts';
import { any, race } from '../../src/race-any.ts';
import { timeout } from '../../src/timeout.ts';

const REGISTRY_URL = new URL('../../../kernel/src/internal/live-registry.ts', import.meta.url).href;

interface Registry {
  readonly liveRecords: () => readonly unknown[];
}

function isRegistry(value: unknown): value is Registry {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof Reflect.get(value, 'liveRecords') === 'function'
  );
}

async function records(): Promise<readonly unknown[]> {
  const loaded: unknown = await import(REGISTRY_URL);
  if (!isRegistry(loaded)) return panic(new TypeError('registry has no liveRecords function'));
  return loaded.liveRecords();
}

const firstGate = deferred<undefined>();
const secondGate = deferred<undefined>();
const started = deferred<undefined>();
const scenario = process.argv[2];
const expectedStarts = scenario === 'timeout' ? 1 : 2;
let startCount = 0;
const first = op('first')(async () => {
  startCount += 1;
  if (startCount === expectedStarts) started.resolve(undefined);
  await firstGate.promise;
  return 'first';
});
const second = op('second')(async () => {
  startCount += 1;
  if (startCount === expectedStarts) started.resolve(undefined);
  await secondGate.promise;
  return 'second';
});
const outer = op('outer')(async (ctx) => {
  if (scenario === 'timeout') return ctx.use(settle(timeout(first, 60000)));
  if (scenario === 'all') return ctx.use(all([first, second]));
  if (scenario === 'race') return ctx.use(race([first, second]));
  if (scenario === 'any') return ctx.use(any([first, second]));
  return panic(new TypeError(`unknown scenario: ${String(scenario)}`));
});

const running = run(outer);
await started.promise;
const held = await records();
firstGate.resolve(undefined);
if (scenario === 'all') await flush();
const afterFirst = await records();
if (scenario !== 'timeout') secondGate.resolve(undefined);
const result = await running;
const after = await records();
process.stdout.write(
  `${JSON.stringify({ resolved: REGISTRY_URL, scenario, held, afterFirst, result, after })}\n`,
);
