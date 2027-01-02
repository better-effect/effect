import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import { JOB_NAMES, JOBS } from '@better-effect/zf-registry';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { USAGE } from '../src/cli-usage.ts';
import { parseFlags } from '../src/flags.ts';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');
const CONFIG_FILE = path.join(REPO_ROOT, 'ze-factory/config/ze-factory.json');

function withoutTriage(): string {
  const { jobTasks } = sampleConfig();
  const kept = Object.fromEntries(Object.entries(jobTasks).filter(([job]) => job !== 'triage'));
  return JSON.stringify({ ...sampleConfig(), jobTasks: kept });
}

describe('triage job in the cli: unit tests generated from this BDD description: Given the flag --jobs, the usage text and the config file of the runner, When the start reads them, Then the name triage is a registered job, each of the names parses once and in any order, an unknown or repeated name is a usage error that lists the registered names, the usage text names the triage, the config needs the path of the task of the triage, and the config of the repository points the triage to a task file that exists', () => {
  it('[TRJ-01] --jobs accepts triage alone, in a list of the registered jobs, and in any order (valid)', () => {
    const alone = parseFlags(['--jobs', 'triage']);
    expect(alone.kind === 'ok' ? alone.value.jobs : undefined).toStrictEqual(['triage']);
    const all = parseFlags(['--jobs', JOB_NAMES.join(',')]);
    expect(all.kind === 'ok' ? all.value.jobs : undefined).toStrictEqual(JOB_NAMES);
    const order = parseFlags(['--jobs', 'triage,heal']);
    expect(order.kind === 'ok' ? order.value.jobs : undefined).toStrictEqual(['triage', 'heal']);
  });

  it('[TRJ-02] --jobs refuses a repeated triage and a name that is no job, and the message lists triage (invalid)', () => {
    for (const text of ['triage,triage', 'triage,sort', 'triag']) {
      const found = parseFlags(['--jobs', text]);
      expect(found.kind).toBe('failure');
      expect(found.kind === 'failure' ? found.error.message : '').toBe(
        `--jobs needs names from ${JOB_NAMES.join(', ')}, each once`,
      );
    }
  });

  it('[TRJ-03] the usage text of --jobs names triage and each other job, and the list of the jobs holds it (valid)', () => {
    expect(USAGE).toContain(JOB_NAMES.join(', '));
    expect(JOB_NAMES).toContain('triage');
  });

  it('[TRJ-04] the sample config decodes with the task of the triage, and a config with no jobTasks.triage is refused and names the key (valid, invalid)', () => {
    const kept = decodeConfig(JSON.stringify(sampleConfig()));
    expect(kept.kind === 'ok' ? kept.value.jobTasks['triage'] : undefined).toBe(
      'process/tasks/triage.md',
    );
    const found = decodeConfig(withoutTriage());
    expect(found.kind).toBe('failure');
    expect(found.kind === 'failure' ? found.error.message : '').toContain('jobTasks.triage');
  });

  it('[TRJ-05] a jobTasks.triage that is empty or no text is refused and named (invalid, exceptional)', () => {
    for (const bad of ['', 7, null]) {
      const found = decodeConfig(
        JSON.stringify({
          ...sampleConfig(),
          jobTasks: { ...sampleConfig().jobTasks, triage: bad },
        }),
      );
      expect(found.kind).toBe('failure');
      expect(found.kind === 'failure' ? found.error.message : '').toContain('jobTasks.triage');
    }
  });

  it('[TRJ-06] [regression] the config of the repository holds a task file that exists for each job with a model, and each one is a file of the process (valid)', () => {
    const found = decodeConfig(readFileSync(CONFIG_FILE, 'utf8'));
    expect(found.kind).toBe('ok');
    if (found.kind !== 'ok') return;
    for (const { name: job } of JOBS.filter(({ model }) => model !== undefined)) {
      expect(existsSync(path.join(REPO_ROOT, found.value.jobTasks[job] ?? ''))).toBe(true);
      expect(found.value.jobTasks[job] ?? '').toMatch(
        /^(?:ai-sdlc|ze-factory\/jobs\/[\w-]+\/docs)\//u,
      );
    }
  });

  it('[TRJ-07] only a restart tolerates a retired job in either position', () => {
    for (const names of ['sweep,triage', 'triage,sweep', 'sweep']) {
      const fresh = parseFlags(['--jobs', names]);
      expect(fresh.kind === 'failure' ? fresh.error.message : '').toContain(JOB_NAMES.join(', '));
      expect(parseFlags(['--jobs', names], { restart: true })).toMatchObject({
        kind: 'ok',
        value: { jobs: names === 'sweep' ? [] : ['triage'], unknownJobs: ['sweep'] },
      });
    }
  });
  it('[TRJ-08] even on a restart every name must be well formed and unique', () => {
    for (const names of ['Sweep', 'worker', 'triage,,sweep', 'triage,triage', 'sweep,sweep', '']) {
      expect(parseFlags(['--jobs', names], { restart: true }).kind, names).toBe('failure');
    }
    expect(parseFlags(['--status', '--jobs', 'sweep'], { restart: true }).kind).toBe('failure');
  });
});
