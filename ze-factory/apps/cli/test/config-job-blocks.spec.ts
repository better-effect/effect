import { describe, expect, it } from '@rstest/core';
import { askModel } from '@better-effect/zf-job-contract';
import type { JobPlugin } from '@better-effect/zf-job-contract';
import { panic } from '@better-effect/kernel';
import { isRecord } from '@better-effect/kernel/guards';
import { sampleConfig } from '@better-effect/zf-testkit';
import { decodeConfig } from '../src/cli-config.ts';
import { jobOptionsIn, jobRightsIn } from '../src/cli-config-job-blocks.ts';

const PLUGINS: readonly JobPlugin[] = [
  {
    name: 'broom',
    fallbackMinutes: 10,
    prepare: askModel,
    optionProblems: (value) =>
      isRecord(value) ? Object.keys(value).filter((key) => key !== 'hours') : ['value'],
  },
  { name: 'plain', fallbackMinutes: 10, prepare: askModel },
  { name: 'constructor', fallbackMinutes: 10, prepare: askModel },
];

function rights(jobRights: unknown) {
  const problems: string[] = [];
  return { read: jobRightsIn({ jobRights }, problems), problems };
}

function options(jobOptions: unknown) {
  const problems: string[] = [];
  return { read: jobOptionsIn({ jobOptions }, problems, PLUGINS), problems };
}

describe('the config keys jobRights and jobOptions', () => {
  it('[JBC-01] a list of words is read, also for a job that this build does not know, and no key gives no rights (valid, empty)', () => {
    const longest = { broom: ['say-it', 'a'.repeat(40)], gone: [], ['b'.repeat(20)]: [] };
    expect(rights(longest)).toStrictEqual({ read: { jobRights: longest }, problems: [] });
    expect(jobRightsIn({}, [])).toStrictEqual({});
  });

  it('[JBC-02] a value that is no list of words and a key that is no job name are refused by the key (invalid)', () => {
    for (const bad of ['say-it', ['Say'], ['a b'], [7], ['a'.repeat(41)], null]) {
      expect(rights({ broom: bad }).problems).toStrictEqual(['jobRights.broom']);
    }
    expect(rights(['say-it']).problems).toStrictEqual(['jobRights']);
    for (const name of ['Main', 'worker', 'a'.repeat(21), '__proto__']) {
      const block: unknown = JSON.parse(`{"${name}":[]}`);
      expect(rights(block)).toStrictEqual({
        read: { jobRights: {} },
        problems: [`jobRights.${name}`],
      });
      expect(options(block)).toStrictEqual({
        read: { jobOptions: {} },
        problems: [`jobOptions.${name}`],
      });
    }
  });

  it('[JBC-03] the package of a job checks its own block, and a wrong key is named with the job (valid, invalid)', () => {
    expect(options({ broom: { hours: 2 } })).toStrictEqual({
      read: { jobOptions: { broom: { hours: 2 } } },
      problems: [],
    });
    expect(options({ broom: { hour: 2 } }).problems).toStrictEqual(['jobOptions.broom.hour']);
    expect(options({ broom: 7 }).problems).toStrictEqual(['jobOptions.broom.value']);
    expect(options(7).problems).toStrictEqual(['jobOptions']);
  });

  it('[JBC-04] a block of a job that this build does not know is ignored, and a job that checks nothing gets its block as it is (valid)', () => {
    expect(options({ gone: { any: 1 }, plain: { any: 1 } })).toStrictEqual({
      read: { jobOptions: { plain: { any: 1 } } },
      problems: [],
    });
  });

  it('[JBC-05] the config of the runner reads both keys, and a wrong one stops the start with its name (valid, invalid)', () => {
    const decoded = (over: object) => decodeConfig(JSON.stringify({ ...sampleConfig(), ...over }));
    const good = decoded({ jobRights: { broom: ['say-it'] } });
    expect(good.kind === 'ok' ? good.value.jobRights : good.kind).toStrictEqual({
      broom: ['say-it'],
    });
    const open = decoded({ jobOptions: { gone: { any: 1 } } });
    expect(open.kind === 'ok' ? open.value.jobOptions : open.kind).toStrictEqual({});
    const bad = decoded({ jobRights: { broom: 'say-it' } });
    expect(bad.kind === 'failure' ? bad.error.message : bad.kind).toContain('jobRights.broom');
  });

  it('[JBC-06] a check of a package that throws, or gives anything but a list of texts, is a problem of its job, and the other blocks are read (exceptional)', () => {
    const answers: readonly (() => unknown)[] = [
      () => panic(new Error('boom')),
      () => 'ab',
      () => undefined,
      () => 7,
      () => [7],
    ];
    for (const answer of answers) {
      const broken = { name: 'broom', fallbackMinutes: 10, prepare: askModel };
      Object.defineProperty(broken, 'optionProblems', { value: answer });
      const plugins: readonly JobPlugin[] = [broken, ...PLUGINS.slice(1)];
      const problems: string[] = [];
      const read = jobOptionsIn({ jobOptions: { broom: {}, plain: 1 } }, problems, plugins);
      expect(problems).toStrictEqual(['jobOptions.broom']);
      expect(read.jobOptions?.['plain']).toBe(1);
    }
  });

  it('[JBC-07] the registry names a bad polish count once (invalid)', () => {
    const problems: string[] = [];
    jobOptionsIn({ jobOptions: { polish: { waitingFixes: 0 } } }, problems);
    expect(problems).toStrictEqual([
      'jobOptions.polish.waitingFixes needs a whole number from 1 up',
    ]);
  });

  it('[JBC-08] the registry identifies an unknown polish key by its path (invalid)', () => {
    const problems: string[] = [];
    jobOptionsIn({ jobOptions: { polish: { pages: 2 } } }, problems);
    expect(problems).toStrictEqual(['jobOptions.polish.pages is an unknown key']);
  });

  it('[JBC-09] the registry identifies a non-object polish block (invalid)', () => {
    for (const polish of [null, 7, 'x']) {
      const problems: string[] = [];
      jobOptionsIn({ jobOptions: { polish } }, problems);
      expect(problems).toStrictEqual(['jobOptions.polish.<block> must be an object']);
    }
  });

  it('[JBC-10] [regression] the smallest polish count is accepted and another job keeps its own diagnostic (valid, invalid)', () => {
    const problems: string[] = [];
    const jobOptions = { polish: { waitingFixes: 1 }, heal: { weeklyPart: 2 } };
    expect(jobOptionsIn({ jobOptions }, problems)).toStrictEqual({ jobOptions });
    expect(problems).toStrictEqual(['jobOptions.heal.weeklyPart is no boolean']);
  });
});
