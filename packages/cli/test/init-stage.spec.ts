import { describe, expect, it } from '@rstest/core';
import { ExitCode } from '../src/exit-codes.ts';
import { runInit } from '../src/init/stage.ts';
import type { Ports } from '../src/ports.ts';
import { upgrade } from '../src/upgrade.ts';
import type { StageChoices } from './support/upgrade-format.ts';
import {
  FAKE_BASE,
  INSTALLED,
  RECORD,
  fakeStages,
  formatterWorld,
  record,
} from './support/upgrade-format.ts';
import { at, fakeWorld } from './support/fake-ports.ts';
import type { FakeWorld } from './support/fake-ports.ts';
import { valueOfOp } from './support/op-value.ts';

const ROOT = '/work/app';
const STYLE = { importStyle: 'packages', extension: '.ts' } as const;
const CHOICES: StageChoices = { codemodChanged: [], generated: [], install: INSTALLED };
const PLATFORM_LINE =
  'init: platform = not detected (evidence: none of fastly.toml, @fastly/js-compute, bundle.json; to set it use "better-effect".init.platform)';
const LAYOUT_LINE =
  'init: layout = monorepo (evidence: nx.json; to change it set "better-effect".init.layout in package.json)';
const KIT_MISSING =
  'init: kit = @better-effect/kit not in package.json (the dependency stage adds it)';
const KIT_PRESENT = 'init: kit = in package.json';

function worldWith(files: Readonly<Record<string, string>>): FakeWorld {
  return fakeWorld({
    files: Object.fromEntries(Object.entries(files).map(([name, text]) => [at(ROOT, name), text])),
  });
}

const manifest = (dependencies: Readonly<Record<string, string>>): string =>
  JSON.stringify({ name: 'app', dependencies });

async function linesOf(world: FakeWorld): Promise<readonly string[]> {
  const result = await valueOfOp(runInit(ROOT, world.ports, STYLE));
  return result.lines;
}

async function expectBareProject(files: Readonly<Record<string, string>>): Promise<void> {
  const { detections, lines } = await valueOfOp(runInit(ROOT, worldWith(files).ports, STYLE));
  expect(detections.map((found) => [found.id, found.value])).toStrictEqual([
    ['layout', 'single-app'],
    ['platform', 'not detected'],
    ['react', 'not detected'],
  ]);
  expect(lines).toContain(PLATFORM_LINE);
  expect(lines.slice(0, 3).map((line) => line.split(' = ')[0])).toStrictEqual([
    'init: layout',
    'init: platform',
    'init: react',
  ]);
}

function stagesIn(world: FakeWorld): readonly string[] {
  const parsed: unknown = JSON.parse(world.files.get(RECORD) ?? '{}');
  const stages: unknown =
    typeof parsed === 'object' && parsed !== null ? Reflect.get(parsed, 'stages') : undefined;
  return Array.isArray(stages) ? stages.filter((name) => typeof name === 'string') : [];
}

describe('[init-stage] the stage alone', () => {
  it('[IN-20] a missing package.json still prints three lines and does not throw', async () => {
    await expectBareProject({});
  });

  it('[IN-21] an unparsable package.json still prints three lines', async () => {
    await expectBareProject({ 'package.json': '{ not json' });
    await expectBareProject({ 'package.json': '' });
  });

  it('[IN-22] two runs print the same lines', async () => {
    const world = worldWith({ 'nx.json': '{}', 'package.json': manifest({ react: '19.0.0' }) });
    const first = await linesOf(world);
    expect(first).toContain(LAYOUT_LINE);
    expect(await linesOf(world)).toStrictEqual(first);
  });

  it('[IN-23] no run calls fs.writeText or fs.rename', async () => {
    const world = worldWith({ 'nx.json': '{}', 'package.json': manifest({}) });
    const before = [...world.files];
    await linesOf(world);
    await linesOf(world);
    expect(world.writes).toStrictEqual([]);
    expect([...world.files]).toStrictEqual(before);
  });

  it('[IN-30] the kit line says the dependency is missing or present', async () => {
    const missing = await linesOf(worldWith({ 'package.json': manifest({}) }));
    expect(missing).toContain(KIT_MISSING);
    const kit = manifest({ '@better-effect/kit': '0.1.0' });
    expect(await linesOf(worldWith({ 'package.json': kit }))).toContain(KIT_PRESENT);
  });

  it('[IN-31] the lines contain no absolute path and no timestamp', async () => {
    const world = worldWith({ 'turbo.json': '{}', 'bundle.json': '{}' });
    const text = (await linesOf(world)).join('\n');
    expect(text).toContain('turbo.json');
    expect(text).not.toContain(ROOT);
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}|\d{2}:\d{2}/u);
  });
});

describe('[init-stage] inside upgrade', () => {
  it('[IN-24] upgrade runs init after preflight and before codemod and writes the lines into the notes of upgrade.json', async () => {
    const world = formatterWorld([], []);
    const stages = fakeStages([], { findings: 0 }, CHOICES);
    await valueOfOp(upgrade({ ...FAKE_BASE, stages }, world.ports));
    const ran = stagesIn(world);
    expect(ran.slice(0, 3)).toStrictEqual(['preflight', 'init', 'codemod']);
    const notes = record(world).notes.filter((note) => note.startsWith('init: '));
    expect(notes).toContain(PLATFORM_LINE);
    expect(notes).toContain(KIT_MISSING);
  });

  it('[IN-25] a throwing port ends the run with the stage failure exit code', async () => {
    const world = formatterWorld([], []);
    const ports: Ports = {
      ...world.ports,
      fs: {
        ...world.ports.fs,
        exists: async (path) =>
          path.endsWith('turbo.json')
            ? Promise.reject(new RangeError('disk gone'))
            : world.ports.fs.exists(path),
      },
    };
    const stages = fakeStages([], { findings: 0 }, CHOICES);
    expect(await valueOfOp(upgrade({ ...FAKE_BASE, stages }, ports))).toBe(ExitCode.INTERNAL);
    expect(stagesIn(world)).toStrictEqual(['preflight', 'init']);
    expect(record(world).notes.join('\n')).toContain('disk gone');
  });
});
