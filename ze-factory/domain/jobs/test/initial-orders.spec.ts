import { comparisonIn } from '../src/offline-replay.ts';
import type { Exec, ExecInput } from '@better-effect/zf-ports';
import { describe, expect, it } from '@rstest/core';
import { ok, panic, err } from '@better-effect/kernel';
import {
  sampleOrder,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN,
  SAMPLE_ISSUE,
} from '@better-effect/zf-testkit';
import { RUN_FILES, StateError } from '@better-effect/zf-model';
import { initialOrdersIn } from '../src/initial-orders.ts';
import { jobNode, jobSlot, jobWorld, simRig, value } from '../src/testkit/index.ts';

function rig() {
  const { ports } = simRig(jobNode(jobWorld(), jobSlot('lead')));
  const dir = `/runs/${SAMPLE_RUN}`;
  const runs = { ...ports.files.runs, runDirs: () => async () => Promise.resolve(ok([dir])) };
  const order = sampleOrder({
    round: 1,
    runDir: dir,
    inputs: [{ name: 'item.md', what: 'context', path: `${dir}/inputs/item.md` }],
  });
  const input = { runDir: dir, runId: SAMPLE_RUN };
  const read = initialOrdersIn(
    {
      ...ports,
      facts: { ...ports.facts, repository: SAMPLE_REPOSITORY },
      files: { ...ports.files, runs },
    },
    input,
  );
  return {
    order,
    read,
    ports: {
      ...ports,
      archiveSnapshot: ports.git.archiveSnapshot,
      facts: { ...ports.facts, repository: SAMPLE_REPOSITORY },
      files: { ...ports.files, runs },
    },
    input,
    write: async (name: string, text: string) => value(runs.write(dir, name, text)),
  };
}
describe('historical order references', () => {
  it('fingerprints the initial input and keeps absent files visible without disclosing input text', async () => {
    const { read, write, order } = rig();
    await write(RUN_FILES.order, JSON.stringify(order));
    await write(RUN_FILES.orderText, 'private prompt');
    const query = async () => value(read(new Set([SAMPLE_ISSUE]), () => true));
    expect(await query()).toMatchObject([{ fingerprint: undefined }]);
    await write('inputs/item.md', 'first');
    const before = await query();
    expect(before[0]?.fingerprint).toMatch(/^[a-f0-9]{64}$/u);
    expect(JSON.stringify(before)).not.toContain('private prompt');
    await write('inputs/item.md', 'second');
    expect(await query()).not.toEqual(before);
    await write(RUN_FILES.order, JSON.stringify({ ...order, round: 2 }));
    expect(await query()).toEqual([]);
  });
});

describe('offline archives', () => {
  it('runs isolated commands only and excludes a changed input before starting an author', async () => {
    const { read, write, order, ports, input } = rig();
    await write(RUN_FILES.order, JSON.stringify(order));
    await write(RUN_FILES.orderText, 'initial order');
    await write('inputs/item.md', 'first');
    const [prior] = await value(read(new Set([SAMPLE_ISSUE]), () => true));
    if (!prior) return panic(new Error('test order missing'));
    const offline = {
      author: `sha256:${'1'.repeat(64)}`,
      evaluator: `sha256:${'2'.repeat(64)}`,
      socket: '/var/run/docker.sock',
    };
    const sent: ExecInput[] = [];
    const offlineExec: Exec = (invocation) => async () => {
      sent.push(invocation);
      return Promise.resolve(ok({ code: 0, stdout: 'answer', stderr: '' }));
    };
    expect(comparisonIn({ ...ports, offline }, input)).toBeUndefined();
    const compare = comparisonIn({ ...ports, offline, offlineExec }, input);
    if (!compare) return panic(new Error('offline engine missing'));
    const request = { order: prior, edit: undefined };
    expect(await compare.perform(request)({})).toMatchObject({ value: { kind: 'done' } });
    expect(sent.map((s) => s.command)).toEqual(['docker', 'docker']);

    expect(sent[0]?.stdin).toContain('initial order');
    expect(sent[0]?.stdin).not.toContain('result.json');
    const broken = {
      ...ports.files.runs,
      remove: () => async () =>
        Promise.resolve(err(new StateError({ file: 'snapshot', message: 'failed', problems: [] }))),
    };
    const cleanup = comparisonIn(
      { ...ports, offline, offlineExec, files: { ...ports.files, runs: broken } },
      input,
    );
    expect(await cleanup?.perform(request)({})).toMatchObject({ kind: 'failure' });
    const interrupted: Exec = () => async () =>
      Promise.resolve(ok({ code: 1, stdout: '', stderr: 'unavailable' }));
    expect(
      await comparisonIn({ ...ports, offline, offlineExec: interrupted }, input)?.perform(request)(
        {},
      ),
    ).toMatchObject({ kind: 'failure' });
    await write('inputs/item.md', 'later fix');
    expect(await compare.perform(request)({})).toMatchObject({ value: { kind: 'excluded' } });
    expect(sent).toHaveLength(4);
    const resumed = {
      ...order,
      inputs: [
        {
          name: 'resumed-worktree.md',
          what: 'unsaved changes',
          path: `${order.runDir}/inputs/resumed-worktree.md`,
        },
      ],
    };
    await write(RUN_FILES.order, JSON.stringify(resumed));
    await write('inputs/resumed-worktree.md', 'changes not committed');
    const [later] = await value(read(new Set([SAMPLE_ISSUE]), () => true));
    if (!later) return panic(new Error('missing resumed order'));
    expect(await compare.perform({ order: later, edit: undefined })({})).toMatchObject({
      value: { kind: 'excluded' },
    });
    expect(sent).toHaveLength(4);
  });
});
