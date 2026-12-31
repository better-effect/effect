import path from 'node:path';
import { beforeAll, describe, expect, it } from '@rstest/core';
import { checkEdges, parseGraph, parseRules } from '@better-effect/tools-check-boundaries';
import { parseJson, readText } from '@better-effect/tools-io/script-io';
import { assertOk } from '../../../kernel/test/support/outcomes.ts';
import { REPOSITORY_ROOT } from '../src/index.ts';

interface Proj {
  readonly name: string;
  readonly tags: readonly string[];
}

type Edge = readonly [source: string, target: string];

const zf = (name: string, tag: string): Proj => ({ name, tags: ['scope:tooling', tag] });

const MODEL = zf('model', 'zf:model');
const CONTRACT = zf('contract', 'zf:contract');
const HARNESS = zf('harness', 'zf:harness');
const OTHER_HARNESS = zf('other-harness', 'zf:harness');
const ADAPTER = zf('adapter', 'zf:adapter');
const OTHER_ADAPTER = zf('other-adapter', 'zf:adapter');
const DOMAIN = zf('domain', 'zf:domain');
const OTHER_DOMAIN = zf('other-domain', 'zf:domain');
const DIRECTOR = zf('director', 'zf:director');
const TESTKIT = zf('testkit', 'zf:testkit');
const JOB = zf('job', 'zf:job');
const OTHER_JOB = zf('other-job', 'zf:job');
const APP = zf('app', 'zf:app');
const SUPPORT = zf('support', 'zf:support');
const IO: Proj = { name: 'tools-io', tags: ['scope:tooling'] };
const ENTRY: Proj = { name: 'tools-entry', tags: ['scope:tooling'] };
const LOOSE: Proj = { name: 'loose-tool', tags: ['scope:tooling'] };
const KERNEL: Proj = { name: 'kernel', tags: ['scope:lib', 'type:kernel'] };
const CORE: Proj = { name: 'core', tags: ['scope:lib', 'type:core'] };

const REAL_RULES_FILE = path.join(REPOSITORY_ROOT, 'tools/scripts/boundaries.json');
const realRules: unknown[] = [];

beforeAll(async () => {
  const text = assertOk(await readText(REAL_RULES_FILE, 'boundaries.json'));
  realRules.push(assertOk(await parseJson(text, 'boundaries.json')));
});

function violationsOf(projects: readonly Proj[], edges: readonly Edge[]): readonly string[] {
  const graph = {
    graph: {
      nodes: Object.fromEntries(
        projects.map((project) => [
          project.name,
          {
            name: project.name,
            type: 'lib',
            data: { root: `x/${project.name}`, tags: [...project.tags] },
          },
        ]),
      ),
      dependencies: Object.fromEntries(
        projects.map((project) => [
          project.name,
          edges
            .filter(([source]) => source === project.name)
            .map(([source, target]) => ({ source, target, type: 'static' })),
        ]),
      ),
    },
  };
  return checkEdges(assertOk(parseGraph(graph)), assertOk(parseRules(realRules[0])));
}

function lineOf(source: Proj, target: Proj): string {
  const tag = source.tags.find((candidate) => candidate.startsWith('zf:')) ?? 'no-zf-tag';
  return `${source.name} -> ${target.name} violates rule ${tag}`;
}

describe('boundary rules of the zf tags: unit tests generated from this BDD description: Given the real boundaries.json and a graph of projects that carry one zf tag each, When the edges are checked, Then the layers may depend downward, the harness and adapter packages stay apart, and a tooling project without a zf tag is reachable only as tools-io, or as tools-entry for an app and a support project (BD-26, BD-27, BD-28, BD-29)', () => {
  it('[BD-26] app reaches harness, adapter and director; director reaches domain; domain reaches domain; harness reaches contract and model; adapter reaches support (valid)', () => {
    const projects = [
      APP,
      HARNESS,
      ADAPTER,
      DIRECTOR,
      DOMAIN,
      OTHER_DOMAIN,
      CONTRACT,
      MODEL,
      SUPPORT,
      TESTKIT,
      IO,
      KERNEL,
      CORE,
    ];
    const edges: readonly Edge[] = [
      ['app', 'harness'],
      ['app', 'adapter'],
      ['app', 'director'],
      ['app', 'testkit'],
      ['director', 'domain'],
      ['domain', 'other-domain'],
      ['domain', 'contract'],
      ['domain', 'testkit'],
      ['harness', 'contract'],
      ['harness', 'model'],
      ['harness', 'testkit'],
      ['adapter', 'support'],
      ['adapter', 'contract'],
      ['contract', 'model'],
      ['contract', 'support'],
      ['testkit', 'domain'],
      ['testkit', 'tools-io'],
      ['support', 'tools-io'],
      ['model', 'kernel'],
      ['model', 'core'],
    ];
    expect(violationsOf(projects, edges)).toStrictEqual([]);
  });

  it('[BD-27] a harness does not reach a harness, an adapter does not reach an adapter or a domain, a domain does not reach a director or an adapter, a director does not reach an adapter or a harness, a model does not reach a contract, a contract does not reach a domain (invalid)', () => {
    const projects = [
      HARNESS,
      OTHER_HARNESS,
      ADAPTER,
      OTHER_ADAPTER,
      DOMAIN,
      DIRECTOR,
      MODEL,
      CONTRACT,
    ];
    const cases: readonly (readonly [Proj, Proj])[] = [
      [HARNESS, OTHER_HARNESS],
      [ADAPTER, OTHER_ADAPTER],
      [ADAPTER, DOMAIN],
      [DOMAIN, DIRECTOR],
      [DOMAIN, ADAPTER],
      [DIRECTOR, ADAPTER],
      [DIRECTOR, HARNESS],
      [MODEL, CONTRACT],
      [CONTRACT, DOMAIN],
    ];
    for (const [source, target] of cases) {
      expect(violationsOf(projects, [[source.name, target.name]])).toStrictEqual([
        lineOf(source, target),
      ]);
    }
  });

  it('[BD-5262-1] a job reaches a contract, a domain, the testkit and tools-io, an app reaches a job, and a job reaches no other job, no director, no adapter, no harness and no app (valid, invalid)', () => {
    const projects = [
      JOB,
      OTHER_JOB,
      DIRECTOR,
      ADAPTER,
      HARNESS,
      APP,
      DOMAIN,
      CONTRACT,
      TESTKIT,
      IO,
    ];
    const allowed: readonly Edge[] = [
      ['job', 'contract'],
      ['job', 'domain'],
      ['job', 'testkit'],
      ['job', 'tools-io'],
      ['app', 'job'],
    ];
    expect(violationsOf(projects, allowed)).toStrictEqual([]);
    for (const target of [OTHER_JOB, DIRECTOR, ADAPTER, HARNESS, APP]) {
      expect(violationsOf(projects, [['job', target.name]])).toStrictEqual([lineOf(JOB, target)]);
    }
    for (const source of [DOMAIN, DIRECTOR, CONTRACT]) {
      expect(violationsOf(projects, [[source.name, 'job']])).toStrictEqual([lineOf(source, JOB)]);
    }
  });

  it('[BD-28] a zf project does not reach a tooling project without a zf tag, reaches tools-io, and a plain tooling project keeps its one rule (exceptional)', () => {
    const projects = [APP, DOMAIN, SUPPORT, IO, LOOSE, KERNEL];
    expect(violationsOf(projects, [['domain', 'loose-tool']])).toStrictEqual([
      lineOf(DOMAIN, LOOSE),
    ]);
    expect(violationsOf(projects, [['app', 'loose-tool']])).toStrictEqual([lineOf(APP, LOOSE)]);
    expect(violationsOf(projects, [['support', 'loose-tool']])).toStrictEqual([
      lineOf(SUPPORT, LOOSE),
    ]);
    expect(violationsOf(projects, [['domain', 'tools-io']])).toStrictEqual([]);
    expect(violationsOf(projects, [['loose-tool', 'domain']])).toStrictEqual([]);
    expect(violationsOf(projects, [['loose-tool', 'support']])).toStrictEqual([]);
  });

  it('[BD-29] an app and a support project reach tools-entry, and a domain does not', () => {
    const projects = [APP, DOMAIN, SUPPORT, ENTRY];
    expect(violationsOf(projects, [['app', 'tools-entry']])).toStrictEqual([]);
    expect(violationsOf(projects, [['support', 'tools-entry']])).toStrictEqual([]);
    expect(violationsOf(projects, [['domain', 'tools-entry']])).toStrictEqual([
      lineOf(DOMAIN, ENTRY),
    ]);
  });
});
