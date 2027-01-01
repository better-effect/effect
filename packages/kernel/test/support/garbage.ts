import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { isFunction } from '@better-effect/kernel/guards';

type Collector = (options: {
  readonly type: 'major';
  readonly execution: 'async';
}) => Promise<void>;

const isCollector = (value: unknown): value is Collector => isFunction(value);

export async function collectGarbage(): Promise<void> {
  setFlagsFromString('--expose-gc');
  const collector: unknown = runInNewContext('gc');
  for (let round = 0; round < 5; round += 1) {
    if (isCollector(collector)) await collector({ type: 'major', execution: 'async' });
  }
}
