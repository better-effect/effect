import { expect, rs } from '@rstest/core';
import { op, run } from '@better-effect/core';
import type { OpContext, RunContext } from '@better-effect/core';
import { wire } from '../../src/index.ts';
import type { WireOptions, Wiring } from '../../src/index.ts';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';
import { acquire } from './resources.ts';

export type Body = (ctx: OpContext<never, object>) => Promise<unknown>;

export type Host = Required<Pick<RunContext, 'waitUntil' | 'shutdown'>>;

export async function tick(ms = 0): Promise<void> {
  await rs.advanceTimersByTimeAsync(ms);
}

export async function detachOn(app: Host, body: Body): Promise<void> {
  expect(typeof app.waitUntil).toBe('function');
  const handler = op('handler')(async (ctx) => {
    ctx.waitUntil(op('task')(body));
    return Promise.resolve();
  });
  assertOk(await run(handler, {}, { waitUntil: app.waitUntil, shutdown: app.shutdown }));
}

export function endWith(app: Host, result: unknown): void {
  expect(typeof app.waitUntil).toBe('function');
  Reflect.apply(app.waitUntil, undefined, [Promise.resolve(result)]);
}

export interface Harness {
  readonly app: Wiring<{ readonly db: () => ReturnType<typeof acquire> }>;
  readonly log: string[];
  readonly reported: unknown[];
  readonly detach: (body: Body) => Promise<void>;
  readonly dispose: () => Promise<void>;
}

export function setup(options: WireOptions = {}): Harness {
  const log: string[] = [];
  const reported: unknown[] = [];
  const app = wire(
    { db: () => acquire(log, 'db') },
    {
      ...options,
      onError: (error) => {
        reported.push(error);
      },
    },
  );
  const detach = async (body: Body): Promise<void> => detachOn(app, body);
  const dispose = async (): Promise<void> => app[Symbol.asyncDispose]();
  return { app, log, reported, detach, dispose };
}
