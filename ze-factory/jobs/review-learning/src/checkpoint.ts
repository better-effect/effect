import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import type { ComparisonPort, JobFault, JobPassPorts } from '@better-effect/zf-job-contract';
import { digest } from './history.ts';

interface Arm {
  readonly kind: 'done';
  readonly output: string;
  readonly environment: string;
}
function arm(value: unknown): Arm | undefined {
  if (!isRecord(value) || value['kind'] !== 'done') return undefined;
  const { output, environment } = value;
  if (typeof output !== 'string' || typeof environment !== 'string') return undefined;
  return { kind: 'done', output, environment };
}

export function resumePair(
  port: ComparisonPort,
  store: JobPassPorts['store'],
  key: string,
): Op<ComparisonPort, JobFault> {
  return op<{ errors: JobFault }>('resume-pair')(async (ctx) => {
    const saved = await ctx.use(store.read());
    const prior = isRecord(saved) && saved['key'] === key ? saved : undefined;
    const flip = typeof prior?.['flip'] === 'boolean' ? prior['flip'] : port.flip();
    const arms = [arm(prior?.['first']), arm(prior?.['second'])];
    if (prior?.['checksum'] !== digest([key, flip, ...arms])) arms.fill(undefined);
    let next = 0;
    const perform: ComparisonPort['perform'] = (request) =>
      op<{ errors: JobFault }>('resume-arm')(async (inner) => {
        const index = next++;
        const cached = arms[index];
        if (cached) return cached;
        const result = await inner.use(port.perform(request));
        if (result.kind === 'done') {
          arms[index] = arm(result);
          await inner.use(
            store.write({
              key,
              flip,
              first: arms[0],
              second: arms[1],
              checksum: digest([key, flip, ...arms]),
            }),
          );
        }
        return result;
      });
    return { ...port, flip: () => flip, perform };
  });
}

export function clearPair(store: JobPassPorts['store'], key: string): Op<void, JobFault> {
  return op<{ errors: JobFault }>('clear-comparison')(async (ctx) => {
    const saved = await ctx.use(store.read());
    if (isRecord(saved) && saved['key'] === key) await ctx.use(store.write({}));
  });
}
