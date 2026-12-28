import { describe, expect, it } from '@rstest/core';
import type { JobLine } from '@better-effect/zf-model';
import { fakeHarness } from '@better-effect/zf-harness-contract/testkit';
import type { UsableHarness } from '../src/checks.ts';
import { JOB_KEY_OFF, JOB_NOT_OFFERED, jobsToStart } from '../src/jobs-to-start.ts';
import type { JobsToStart } from '../src/jobs-to-start.ts';

const SONNET = 'claude-sonnet-5-5';
const LUNA = 'gpt-6-luna';
const CLAUDE: UsableHarness = {
  harness: fakeHarness('claude'),
  version: '1',
  offer: { kept: [{ model: SONNET, vendor: 'Anthropic' }], dropped: [] },
};
const CODEX: UsableHarness = {
  harness: fakeHarness('codex'),
  version: '1',
  offer: { kept: [{ model: LUNA, vendor: 'OpenAI' }], dropped: [] },
};

function line(job: JobLine['job'], harness = 'claude', model = SONNET): JobLine {
  return { job, harness, model, everyMinutes: 10 };
}

function planned(jobs: readonly JobLine[], over: Partial<JobsToStart> = {}) {
  return jobsToStart({
    flagged: [],
    fromAnswer: true,
    answer: { jobs },
    usable: [CLAUDE, CODEX],
    leftOut: [],
    ...over,
  });
}

describe('jobs to start: unit tests generated from this BDD description: Given the job lines of answer.json, the --jobs flag, the key jobs.fromAnswer and the offer of the harnesses, When the jobs of a start or a reload are planned, Then each saved job runs with the key on and only a flagged job runs with it off, a job of a harness that the restart checks left out keeps its slot, a job with no offered model is left out, a vendor clash of the sweep and the watch leaves one out, and each job that is left out has a reason', () => {
  it('[AD-JTS-01] with the key on each saved job runs with no flag, in the order of the job names (valid)', () => {
    expect(planned([line('triage'), line('sweep')])).toStrictEqual({
      jobs: ['sweep', 'triage'],
      leftOut: [],
    });
  });

  it('[AD-JTS-02] with the key off only a flagged job runs and the other saved job has a reason (valid, invalid)', () => {
    const saved = [line('sweep'), line('triage')];
    expect(planned(saved, { fromAnswer: false, flagged: ['sweep'] })).toStrictEqual({
      jobs: ['sweep'],
      leftOut: [{ job: 'triage', reason: JOB_KEY_OFF }],
    });
  });

  it('[AD-JTS-03] a gone model and a harness that is not usable leave the job out (invalid)', () => {
    expect(planned([line('heal', 'claude', 'gone'), line('triage', 'vim')])).toStrictEqual({
      jobs: [],
      leftOut: [
        { job: 'heal', reason: JOB_NOT_OFFERED },
        { job: 'triage', reason: JOB_NOT_OFFERED },
      ],
    });
  });

  it('[AD-JTS-04] a harness that the restart checks left out keeps the job, so its slot waits and is probed (exceptional)', () => {
    expect(planned([line('triage')], { usable: [CODEX], leftOut: ['claude'] })).toStrictEqual({
      jobs: ['triage'],
      leftOut: [],
    });
  });

  it('[AD-JTS-05] a vendor clash leaves the watch out, or the sweep when only the watch has its flag, and two vendors keep both (invalid, valid)', () => {
    const clash = [line('sweep'), line('watch')];
    expect(planned(clash)).toStrictEqual({
      jobs: ['sweep'],
      leftOut: [{ job: 'watch', reason: 'it runs on the vendor of the sweep' }],
    });
    expect(planned(clash, { flagged: ['watch'] })).toStrictEqual({
      jobs: ['watch'],
      leftOut: [{ job: 'sweep', reason: 'it runs on the vendor of the watch' }],
    });
    expect(planned([line('sweep'), line('watch', 'codex', LUNA)]).jobs).toStrictEqual([
      'sweep',
      'watch',
    ]);
  });

  it('[AD-JTS-06] no saved line plans nothing, also with a flag (exceptional)', () => {
    expect(planned([], { flagged: ['sweep'] })).toStrictEqual({ jobs: [], leftOut: [] });
  });
});
