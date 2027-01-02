import { describe, expect, it } from '@rstest/core';
import { ok } from '@better-effect/kernel';
import {
  sampleOrder,
  SAMPLE_REPOSITORY,
  SAMPLE_RUN,
  SAMPLE_ISSUE,
} from '@better-effect/zf-testkit';
import { RUN_FILES } from '@better-effect/zf-model';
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
