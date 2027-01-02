import { expect } from '@rstest/core';
import type { Subscription, Topic } from '../../src/index.ts';

export function put(hub: Topic<number>, values: readonly number[]): void {
  for (const value of values) expect(hub.tryPublish(value)).toBe(true);
}

export async function takeCount(
  sub: Subscription<number>,
  count: number,
): Promise<readonly number[]> {
  const taken: number[] = [];
  while (taken.length < count) {
    const next = await sub.receive();
    if (next === undefined) return taken;
    taken.push(next);
  }
  return taken;
}

export async function publishEach(hub: Topic<number>, values: readonly number[]): Promise<void> {
  for (const value of values) expect(await hub.publish(value)).toBe(true);
}
