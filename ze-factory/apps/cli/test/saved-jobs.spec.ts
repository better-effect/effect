import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { run } from '@better-effect/kernel';
import type { Answer, JobLine } from '@better-effect/zf-model';
import { sampleConfig } from '@better-effect/zf-testkit';
import type { FakeFiles } from '@better-effect/zf-testkit';
import { mergeJobLines } from '../src/choose-jobs.ts';
import { JOB_KEY_OFF, JOB_NOT_OFFERED, JOB_UNKNOWN } from '../src/jobs-to-start.ts';
import { CONFIG_FILE, filesOf, REPLIES, started, STUB_RUN } from './support/start-rig.ts';
import type { Started } from './support/start-rig.ts';

const TRIAGE: JobLine = {
  job: 'triage',
  harness: 'codex',
  model: 'gpt-6-luna',
  everyMinutes: 10,
};

function planOf(found: Started) {
  if (found.result.kind !== 'ok') return unreachable(`expected an end, got ${found.result.kind}`);
  const end = found.result.value;
  return end.kind === 'go' ? end.plan : unreachable('expected go');
}

function leftOutOf(files: FakeFiles): readonly unknown[] {
  return files.events
    .map((text): unknown => JSON.parse(text))
    .filter((each) => JSON.stringify(each).includes('"job-left-out"'));
}

async function savedWith(jobs: Answer['jobs'], fromAnswer = true): Promise<FakeFiles> {
  const files = filesOf({
    [CONFIG_FILE]: JSON.stringify({ ...sampleConfig(), jobs: { fromAnswer } }),
  });
  const first = await started(STUB_RUN, [...REPLIES, 'go'], { files });
  await run(files.state.unlock());
  await run(files.answers.write({ ...planOf(first).answer, jobs }));
  return files;
}

describe('saved jobs at a start: unit tests generated from this BDD description: Given an answer.json that names a job and a start with no --jobs flag, When the runner starts fresh or again under the supervisor, Then the plan names the job, and a job that does not start gives one line and one event with the reason, and a dry run writes no event', () => {
  it('[AD-SVJ-01] a restart and a fresh start with only --config plan the saved triage and ask nothing about it (valid)', async () => {
    for (const restart of [1, 0]) {
      const files = await savedWith([TRIAGE]);
      const found = await started(STUB_RUN, restart === 0 ? ['go'] : [], { files, restart });
      expect(planOf(found).flags.jobs).toStrictEqual([]);
      expect(planOf(found).jobs).toStrictEqual(['triage']);
      expect(found.prompter.asked.some((text) => text.includes('triage'))).toBe(false);
      expect(found.prompter.said.some((text) => text.startsWith('Job triage  codex'))).toBe(true);
      expect(leftOutOf(files)).toStrictEqual([]);
    }
  });

  it('[AD-SVJ-02] with jobs.fromAnswer off the saved job does not start, and one event says why (invalid)', async () => {
    const files = await savedWith([TRIAGE], false);
    const found = await started(STUB_RUN, [], { files, restart: 1 });
    expect(planOf(found).jobs).toStrictEqual([]);
    expect(leftOutOf(files)).toMatchObject([{ detail: { job: 'triage', reason: JOB_KEY_OFF } }]);
    expect(found.prompter.said).toContain(
      `contribute: the triage job of answer.json is not started: ${JOB_KEY_OFF}`,
    );
  });

  it('[AD-SVJ-03] a saved job whose model is gone is left out at a fresh start with one event and no question (invalid)', async () => {
    const files = await savedWith([{ ...TRIAGE, model: 'gone' }]);
    const found = await started([...STUB_RUN, '--allow-unpriced'], ['go'], { files });
    expect(planOf(found).jobs).toStrictEqual([]);
    expect(leftOutOf(files)).toMatchObject([
      { detail: { job: 'triage', reason: JOB_NOT_OFFERED } },
    ]);
  });

  it('[AD-SVJ-04] a dry run says that the job is left out and writes no event, and an answer with no job plans none (exceptional)', async () => {
    const files = await savedWith([TRIAGE], false);
    const dry = await started([...STUB_RUN, '--dry-run'], [], { files });
    expect(planOf(dry).jobs).toStrictEqual([]);
    expect(dry.prompter.said.some((text) => text.includes(JOB_KEY_OFF))).toBe(true);
    expect(leftOutOf(files)).toStrictEqual([]);
    const none = await savedWith([]);
    expect(planOf(await started(STUB_RUN, ['go'], { files: none })).jobs).toStrictEqual([]);
  });

  it('[AD-SVJ-05] a flagged job at a restart whose model is gone gives one event and not two (exceptional)', async () => {
    const files = await savedWith([{ ...TRIAGE, model: 'gone' }]);
    const args = [...STUB_RUN, '--allow-unpriced', '--jobs', 'triage'];
    const found = await started(args, [], { files, restart: 1 });
    expect(planOf(found).jobs).toStrictEqual([]);
    expect(leftOutOf(files)).toHaveLength(1);
  });

  it('[AD-SVJ-06] a new choice replaces the line of its job, the known jobs stand in the order of the registry, and a line of a job that the registry does not hold stays at the end as it was (valid, exceptional)', () => {
    const later: JobLine = { ...TRIAGE, job: 'later-job', model: 'none' };
    const heal = { ...TRIAGE, job: 'heal' };
    const chosen = { ...heal, everyMinutes: 7, vendor: 'openai' };
    expect(mergeJobLines([later, TRIAGE, heal], [chosen])).toStrictEqual([
      { ...heal, everyMinutes: 7 },
      TRIAGE,
      later,
    ]);
    expect(mergeJobLines([later], [])).toStrictEqual([later]);
  });

  it('[AD-SVJ-07] a restart with two lines of a job that this build does not know plans none, with one event and one line that say why (invalid)', async () => {
    const later: JobLine = { ...TRIAGE, job: 'later-job' };
    const files = await savedWith([later, later]);
    const found = await started(STUB_RUN, [], { files, restart: 1 });
    const reason = 'this build does not know the job';
    expect(planOf(found).jobs).toStrictEqual([]);
    expect(leftOutOf(files)).toMatchObject([{ detail: { job: 'later-job', reason } }]);
    expect(
      found.prompter.said.filter((text) =>
        text.startsWith('contribute: the later-job job of answer.json is not started'),
      ),
    ).toStrictEqual([`contribute: the later-job job of answer.json is not started: ${reason}`]);
  });

  it('[AD-SVJ-08] a restart with the line of an unknown job on the harness code goes on without a price for it, and plans the other job (valid)', async () => {
    const later: JobLine = { job: 'later-job', harness: 'code', model: 'none', everyMinutes: 10 };
    const files = await savedWith([TRIAGE, later]);
    const found = await started(STUB_RUN, [], { files, restart: 1 });
    expect(planOf(found).jobs).toStrictEqual(['triage']);
    expect(leftOutOf(files)).toMatchObject([{ detail: { job: 'later-job' } }]);
  });

  it('[AD-SVJ-09] a saved retired job is reported once, preserving its line and running other jobs', async () => {
    const jobs = [{ ...TRIAGE, job: 'sweep' }, TRIAGE];
    const files = await savedWith(jobs);
    const before = await run(files.answers.read());
    const found = await started(STUB_RUN, ['go'], { files });
    expect(planOf(found).jobs).toStrictEqual(['triage']);
    expect(leftOutOf(files)).toMatchObject([{ detail: { job: 'sweep', reason: JOB_UNKNOWN } }]);
    expect(found.prompter.said.filter((line) => line.includes(JOB_UNKNOWN))).toStrictEqual([
      `contribute: the sweep job of answer.json is not started: ${JOB_UNKNOWN}`,
    ]);
    expect(await run(files.answers.read())).toStrictEqual(before);
  });
  it('[AD-SVJ-10] workers continue when the last saved job is retired', async () => {
    const files = await savedWith([{ ...TRIAGE, job: 'sweep' }]);
    const found = await started(STUB_RUN, [], { files, restart: 1 });
    expect(planOf(found).jobs).toStrictEqual([]);
    expect(planOf(found).answer.lines.length).toBeGreaterThan(0);
    expect(leftOutOf(files)).toHaveLength(1);
  });
  it('[AD-SVJ-11] a dry run explains a retired job without writing an event', async () => {
    const files = await savedWith([{ ...TRIAGE, job: 'watch' }]);
    const found = await started([...STUB_RUN, '--dry-run'], [], { files });
    expect(planOf(found).jobs).toStrictEqual([]);
    expect(found.prompter.said.some((text) => text.includes(JOB_UNKNOWN))).toBe(true);
    expect(leftOutOf(files)).toStrictEqual([]);
  });
  it('[AD-SVJ-12] unpriced lines are ignored only for unregistered jobs', async () => {
    const unpriced = { ...TRIAGE, model: 'gone' };
    const files = await savedWith([{ ...unpriced, job: 'sweep' }, TRIAGE]);
    expect(planOf(await started(STUB_RUN, [], { files, restart: 1 })).jobs).toStrictEqual([
      'triage',
    ]);
    const known = await savedWith([unpriced]);
    const result = await started(STUB_RUN, [], { files: known, restart: 1 });
    expect(result.result).toMatchObject({
      kind: 'failure',
      error: { check: 'prices' },
    });
  });
  it('[AD-RSJ-07] old restart arguments cause a single omission and never prompt', async () => {
    for (const saved of [false, true]) {
      const files = await savedWith(saved ? [TRIAGE, { ...TRIAGE, job: 'sweep' }] : [TRIAGE]);
      const found = await started([...STUB_RUN, '--jobs', 'sweep,triage'], [], {
        files,
        restart: 1,
      });
      expect(planOf(found).jobs).toStrictEqual(['triage']);
      expect(leftOutOf(files)).toMatchObject([{ detail: { job: 'sweep', reason: JOB_UNKNOWN } }]);
      expect(found.prompter.asked).toStrictEqual([]);
      expect(found.prompter.said.filter((text) => text.includes(JOB_UNKNOWN))).toStrictEqual([
        `contribute: the sweep job${saved ? ' of answer.json' : ''} is not started: ${JOB_UNKNOWN}`,
      ]);
    }
    const files = await savedWith([]);
    const only = await started([...STUB_RUN, '--jobs', 'watch'], [], { files, restart: 2 });
    expect(planOf(only).jobs).toStrictEqual([]);
    expect(leftOutOf(files)).toMatchObject([{ detail: { job: 'watch', reason: JOB_UNKNOWN } }]);
  });
});
