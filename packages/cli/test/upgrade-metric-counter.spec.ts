import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from '@rstest/core';
import { runCodemod } from '../src/codemod.ts';
import { OTEL_API_RANGE } from '../src/deps-types.ts';
import { planDependencies } from '../src/deps.ts';
import type { Ports } from '../src/ports.ts';
import { usedImports } from '../src/upgrade/files.ts';
import { upgrade } from '../src/upgrade.ts';
import { valueOfOp } from './support/op-value.ts';
import {
  PIPELINE_TEST_TIMEOUT_MS,
  cleanupProjects,
  loadRealPlugin,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';

afterAll(cleanupProjects);

const NOTE =
  'Each migrated counter belongs to an OpenTelemetry meter with the name of its package, where Effect used the service name; it records nothing until the app registers an OpenTelemetry SDK with a metric reader.';
const API = '@opentelemetry/api';
const FILE = 'src/invoices.ts';
const ADDED = { name: API, field: 'dependencies', action: 'added', spec: OTEL_API_RANGE };
const SOURCE = [
  "import { Effect, Metric } from 'effect';",
  "const sent = Metric.counter('sent', { incremental: true });",
  'export const program = Effect.gen(function* () {',
  '  yield* Metric.update(sent, 1);',
  '});',
  '',
].join('\n');
const PORTS: Ports = {
  ...realPorts,
  git: {
    isClean: async () => Promise.resolve(true),
    headSha: async () => Promise.resolve('abc1234'),
  },
};

async function migrate(source: string) {
  const manifest = JSON.stringify({ name: 'app', engines: { node: '>=20' } });
  const dir = await makeProject({
    'package.json': manifest,
    'pnpm-lock.yaml': 'lockfileVersion: 9\n',
    [FILE]: source,
  });
  await mkdir(join(dir, '.git'));
  const codemod = async () => {
    const plugin = await loadRealPlugin();
    return valueOfOp(runCodemod({ cwd: dir, files: [FILE], plugin }, realPorts));
  };
  const repaired = { rounds: 0, changedFiles: [], remaining: [], unknownFailureSites: [] };
  const checked = { findings: [], warnings: [], clean: true };
  const progress = { files: 1, filesWithEffect: 0 };
  await valueOfOp(
    upgrade(
      {
        cwd: dir,
        install: false,
        bench: false,
        reportDir: 'be-migration',
        timeout: 'wait-for-cleanup',
        importStyle: 'packages',
        allowNodeMismatch: false,
        nodeVersion: 'v24.0.0',
        stages: {
          codemod,
          compose: async () => Promise.resolve({ changedFiles: [], entries: [], fallbacks: [] }),
          repair: async () => Promise.resolve({ ...repaired, exitCode: 0 }),
          check: async () => Promise.resolve({ ...checked, progress, exitCode: 0 }),
        },
      },
      PORTS,
    ),
  );
  return {
    manifest: await readFileText(dir, 'package.json'),
    json: await readFileText(dir, 'be-migration/report.json'),
    markdown: await readFileText(dir, 'be-migration/report.md'),
  };
}

async function planWithApi(field: string, version: string) {
  const manifest = JSON.stringify({ name: 'app', [field]: { [API]: version } });
  const project = await projectInfo(await makeProject({ 'package.json': manifest }));
  const used = [{ specifier: API, production: true }];
  return planDependencies(project, used, { kind: 'registry' }, { install: false });
}

const count = (text: string, part: string): number => text.split(part).length - 1;

describe('upgrade of an app with counters', () => {
  it(
    '[MCN-01] a migrated counter adds the OpenTelemetry API and one note to both reports',
    async () => {
      const { manifest, json, markdown } = await migrate(SOURCE);
      expect(JSON.parse(manifest)).toMatchObject({ dependencies: { [API]: OTEL_API_RANGE } });
      expect([count(json, NOTE), count(markdown, NOTE)]).toStrictEqual([1, 1]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it(
    '[MCN-02] [regression] a run that migrated no counter adds no package and no note',
    async () => {
      const { manifest, json, markdown } = await migrate('export const sent = 1;\n');
      expect(manifest).not.toContain(API);
      expect([count(json, 'OpenTelemetry'), count(markdown, 'OpenTelemetry')]).toStrictEqual([
        0, 0,
      ]);
    },
    PIPELINE_TEST_TIMEOUT_MS,
  );

  it.each([
    ['[MCN-03] source code', 'packages', true, [ADDED]],
    ['[MCN-04] only a test', 'packages', false, [{ ...ADDED, field: 'devDependencies' }]],
    ['[MCN-05] source code with the kit style', 'kit', true, [ADDED]],
  ] as const)(
    '%s that imports the API gives one entry',
    async (_name, importStyle, production, wanted) => {
      const dir = await makeProject({ 'package.json': '{"name":"app"}' });
      const project = await projectInfo(dir, { importStyle });
      const used = [{ specifier: API, production }];
      const plan = planDependencies(project, used, { kind: 'registry' }, { install: false });
      expect(plan.changes).toStrictEqual(wanted);
    },
  );

  it.each(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'])(
    '[MCN-06] an API range in %s is kept and recorded',
    async (field) => {
      const { changes, byo, notes } = await planWithApi(field, '^1.4.0');
      const kept = [{ area: 'otel', name: API, version: '^1.4.0' }];
      expect({ changes, byo, notes }).toStrictEqual({ changes: [], byo: kept, notes: undefined });
    },
  );

  it('[MCN-08] a kept API range of an older major is recorded and has one note', async () => {
    const { changes, byo, notes } = await planWithApi('dependencies', '^0.18.0');
    const kept = [{ area: 'otel', name: API, version: '^0.18.0' }];
    expect({ changes, byo }).toStrictEqual({ changes: [], byo: kept });
    expect(notes).toStrictEqual([
      `deps: ${API} ^0.18.0 is kept, but the meters that the codemod writes need ${API} ^1.10.0; upgrade ${API}`,
    ]);
  });

  it('[MCN-07] the import scan finds the API and no other OpenTelemetry package', async () => {
    const dir = await makeProject({
      [FILE]: `import { metrics } from '${API}';\nimport { logs } from '@opentelemetry/api-logs';\n`,
    });
    const found = await valueOfOp(usedImports(dir, [FILE], PORTS));
    expect(found).toStrictEqual([{ specifier: API, production: true }]);
  });
});
