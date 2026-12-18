import { globSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from '@rstest/core';
import config from '../rstest.config.ts';

const PROJECT = path.resolve(import.meta.dirname, '..');
const SPEC_SUFFIX = '.spec.ts';
const EVERY_SPEC = 'test/**/*.spec.ts';
const AGENT_DIRECTOR_SUITE = 'agent-director-';
const BASE_SUITES: readonly string[] = [
  'layout',
  'm2',
  'pick',
  'pick-cache',
  'pick-gh',
  'process-doc',
  'process-trace',
];

const suiteOf = (file: string): string => path.basename(file, SPEC_SUFFIX);

function suitesFound(include: readonly string[]): readonly string[] {
  const files = include.flatMap((pattern) => globSync(pattern, { cwd: PROJECT }));
  return [...new Set(files.filter((file) => file.endsWith(SPEC_SUFFIX)).map(suiteOf))].toSorted();
}

const isAgentDirector = (suite: string): boolean => suite.startsWith(AGENT_DIRECTOR_SUITE);

const strangers = (found: readonly string[]): readonly string[] =>
  found.filter((suite) => !BASE_SUITES.includes(suite) && !isAgentDirector(suite));

function discovered(include: readonly string[]): readonly string[] {
  return suitesFound(include).filter((suite) => !isAgentDirector(suite));
}

const missingFrom = (found: readonly string[]): readonly string[] =>
  BASE_SUITES.filter((suite) => !found.includes(suite));

describe('layout: unit tests generated from this BDD description: Given the rstest config of packages/ai-sdlc/tools, When its include finds the suites, Then it finds the base suites and every agent-director suite and no other suite (LAY-01, LAY-04, LAY-05), a suite with another name is a stranger (LAY-06), and an include that drops a base suite or finds no file misses it (LAY-02, LAY-03)', () => {
  it('[LAY-01] the include of the rstest config discovers the suites that ran under tools before the move', () => {
    expect(config.exclude).toBeUndefined();
    expect(discovered(config.include ?? [])).toStrictEqual(BASE_SUITES);
  });

  it('[LAY-02] an include that drops process-trace misses it, so the comparison fails', () => {
    const narrowed = [
      'test/layout.spec.ts',
      'test/m2.spec.ts',
      'test/pick*.spec.ts',
      'test/process-doc.spec.ts',
    ];
    expect(missingFrom(discovered(narrowed))).toStrictEqual(['process-trace']);
  });

  it('[LAY-03] the config rejects an empty discovery, and an include that finds no file misses every suite', () => {
    expect(config.passWithNoTests).toBe(false);
    expect(discovered(['test/none/*.spec.ts'])).toStrictEqual([]);
    expect(missingFrom(discovered(['test/none/*.spec.ts']))).toStrictEqual(BASE_SUITES);
  });

  it('[LAY-04] every spec file under test is inside the include', () => {
    expect(discovered([EVERY_SPEC])).toStrictEqual(discovered(config.include ?? []));
  });

  it('[LAY-05] each suite in the include is a base suite or an agent-director suite, and every agent-director suite is inside it', () => {
    const everyAgentDirector = suitesFound([EVERY_SPEC]).filter(isAgentDirector);
    const included = suitesFound(config.include ?? []);
    expect(strangers(included)).toStrictEqual([]);
    expect(included.filter(isAgentDirector)).toStrictEqual(everyAgentDirector);
  });

  it('[LAY-06] a suite with another name than a base suite or the agent-director prefix is a stranger', () => {
    expect(strangers(['layout', 'agent-director-loop', 'stray'])).toStrictEqual(['stray']);
    expect(strangers([])).toStrictEqual([]);
  });
});
