import { describe, expect, it } from '@rstest/core';
import { sampleIssue, SAMPLE_SWEEP_LOG } from './support/agent-director/fixtures.ts';
import { e2eWorld } from './support/agent-director/e2e-world.ts';
import type { World } from './support/agent-director/e2e-world.ts';

const SWEEP = sampleIssue({
  number: SAMPLE_SWEEP_LOG,
  labels: ['kind:sweep-log'],
  title: 'sweep log',
});
const issue = (number: number) =>
  sampleIssue({
    number,
    labels: ['stage:plan'],
    title: `item ${String(number)}`,
    createdAt: '2026-12-17T10:00:00Z',
  });
const word = (body: string): string => body.split(/[\s:]/u)[0] ?? '';
const words = (world: World, number: number): readonly string[] => world.comments(number).map(word);
const prompts = (world: World): number =>
  world.inner.calls.filter(
    (call) => call.method === 'prompt' && JSON.stringify(call.args).includes('Work order'),
  ).length;

describe('final review stop: unit tests generated from this BDD description: Given a model that works and a director that gets Ctrl+C twice, When the second signal arrives, Then the director runs stop-now, releases its claims and ends, and a further signal does not break it', () => {
  it('[FST-01] two signals release the claim of the working item and end with the reason now', async () => {
    const world = e2eWorld({ issues: [SWEEP, issue(7)], workers: 1, script: () => 'silent' });
    world.start();
    await world.until(() => prompts(world) > 0, 100);
    world.signals.send('SIGINT');
    world.signals.send('SIGINT');
    await world.until(() => world.end() !== undefined, 100);
    expect(world.end()).toMatchObject({ reason: 'now' });
    expect(world.end()?.exit).not.toBe(130);
    expect(words(world, 7)).toContain('RELEASED');
    expect(world.tracker.refs()).toStrictEqual([]);
  });

  it('[FST-02] a drain by one signal followed by the stop file now releases the claim too', async () => {
    const world = e2eWorld({ issues: [SWEEP, issue(7)], workers: 1, script: () => 'silent' });
    world.start();
    await world.until(() => prompts(world) > 0, 100);
    world.signals.send('SIGINT');
    await world.until(() => false, 4);
    await world.files.stop.write('now flag\n')({});
    await world.until(() => world.end() !== undefined, 100);
    expect(world.end()).toMatchObject({ reason: 'now' });
    expect(words(world, 7)).toContain('RELEASED');
    expect(world.tracker.refs()).toStrictEqual([]);
  });

  it('[FST-03] a third signal after the two that started stop-now ends the director without a fault', async () => {
    const world = e2eWorld({ issues: [SWEEP, issue(7)], workers: 1, script: () => 'silent' });
    world.start();
    await world.until(() => prompts(world) > 0, 100);
    world.signals.send('SIGINT');
    world.signals.send('SIGINT');
    await world.until(() => false, 1);
    world.signals.send('SIGINT');
    await world.until(() => world.end() !== undefined, 100);
    expect(world.end()).toBeDefined();
    expect(world.failure()).toBeUndefined();
  });
});
