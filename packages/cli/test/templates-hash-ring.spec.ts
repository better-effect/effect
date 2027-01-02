import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules } from '../src/generate.ts';
import type { ImportStyle } from '../src/types.ts';
import {
  cleanupProjects,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
  writeTree,
} from './support/project.ts';

const HASH_RING_ID = 'src/migrated/hash-ring.ts';
const IMPORT =
  "import { hashRing } from './migrated/hash-ring.ts';\nexport const makeRing = hashRing;\n";
const KEYS = Array.from({ length: 1_000 }, (_, index) => `key-${String(index)}`);
const MANY_KEYS = Array.from({ length: 10_000 }, (_, index) => `key-${String(index)}`);
const COLLIDING_MEMBERS = ['node-danxbu', 'node-vmzejl'];
const TIE_BREAK = '    compareText(left.member, right.member) ||\n';

afterAll(cleanupProjects);

async function writeRing(importStyle: ImportStyle = 'packages'): Promise<{
  readonly dir: string;
  readonly generated: Awaited<ReturnType<typeof generateModules>>;
}> {
  const dir = await makeProject({ 'src/input.ts': IMPORT });
  const info = await projectInfo(dir, { importStyle });
  const generated = await generateModules(info, ['src/input.ts'], realPorts);
  return { dir, generated };
}

function probeSource(body: string): string {
  return [
    `import { hashRing } from './${HASH_RING_ID}';`,
    body,
    'process.stdout.write(JSON.stringify(result));',
  ].join('\n');
}

async function probe(dir: string, body: string): Promise<ReturnType<typeof spawnSync>> {
  await writeTree(dir, { 'probe.mjs': probeSource(body) });
  return spawnSync(process.execPath, ['probe.mjs'], { cwd: dir, encoding: 'utf8' });
}

describe('cli/templates-hash-ring', () => {
  it('[HR-01] src/migrated/hash-ring.ts writes one import-free template for both import styles', async () => {
    const packages = await writeRing('packages');
    const kit = await writeRing('kit');
    expect(packages.generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    expect(kit.generated).toStrictEqual(packages.generated);
    const packagesText = await readFileText(packages.dir, HASH_RING_ID);
    const kitText = await readFileText(kit.dir, HASH_RING_ID);
    expect(packagesText).toBe(kitText);
    expect(packagesText).not.toContain('import ');
  });

  it('[HR-02] an existing hash ring file stays unchanged', async () => {
    const dir = await makeProject({ 'src/input.ts': IMPORT, [HASH_RING_ID]: 'mine\n' });
    const generated = await generateModules(await projectInfo(dir), ['src/input.ts'], realPorts);
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'present' },
    ]);
    expect(await readFileText(dir, HASH_RING_ID)).toBe('mine\n');
  });

  it('[HR-03] equal rings choose the same member for each key in either add order', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const result = await probe(
      dir,
      `const keys = ${JSON.stringify(KEYS)};
const first = hashRing();
first.add('alpha');
first.add('beta');
first.add('gamma');
const second = hashRing();
second.add('gamma');
second.add('beta');
second.add('alpha');
const answers = keys.map((key) => first.get(key));
const result = { same: JSON.stringify(answers) === JSON.stringify(keys.map((key) => second.get(key))), stable: answers.every((member, index) => member === first.get(keys[index] ?? '')) };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('{"same":true,"stable":true}');
  });

  it('[HR-04] empty rings and deleted members follow set behavior', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const result = await probe(
      dir,
      `const ring = hashRing();
const empty = [ring.get('key'), ring.has('alpha'), ring.delete('alpha')];
ring.add('alpha');
const present = [ring.get('key'), ring.has('alpha'), ring.delete('alpha')];
const deleted = [ring.get('key'), ring.has('alpha'), ring.delete('alpha')];
const result = { empty, present, deleted };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      '{"empty":[null,false,false],"present":["alpha",true,true],"deleted":[null,false,false]}',
    );
  });

  it('[HR-05] adding and deleting a member changes only the keys it owns', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const result = await probe(
      dir,
      `const keys = ${JSON.stringify(KEYS)};
const ring = hashRing();
ring.add('alpha');
ring.add('beta');
const before = keys.map((key) => ring.get(key));
ring.add('gamma');
const afterAdd = keys.map((key) => ring.get(key));
const changedKeysBelongToNewMember = afterAdd.every((member, index) => before[index] === member || member === 'gamma');
ring.delete('gamma');
const afterDelete = keys.map((key) => ring.get(key));
const unchangedKeysKeptOwners = afterAdd.every((member, index) => member === 'gamma' || member === afterDelete[index]);
const result = { changedKeysBelongToNewMember, unchangedKeysKeptOwners };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      '{"changedKeysBelongToNewMember":true,"unchangedKeysKeptOwners":true}',
    );
  });

  it('[HR-06] equal weights share keys and triple weight earns a bounded larger share', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const result = await probe(
      dir,
      `const keys = ${JSON.stringify(MANY_KEYS)};
const equal = hashRing();
for (const member of ['alpha', 'beta', 'gamma', 'delta']) equal.add(member);
const counts = new Map(['alpha', 'beta', 'gamma', 'delta'].map((member) => [member, 0]));
for (const key of keys) {
  const member = equal.get(key);
  if (member !== undefined) counts.set(member, (counts.get(member) ?? 0) + 1);
}
const weighted = hashRing();
weighted.add('light');
weighted.add('heavy', 3);
let light = 0;
let heavy = 0;
for (const key of keys) {
  if (weighted.get(key) === 'light') light += 1;
  else heavy += 1;
}
const shares = [...counts.values()].map((count) => count / keys.length);
const ratio = heavy / light;
const result = { balanced: shares.every((share) => share >= 0.15 && share <= 0.35), weighted: ratio >= 2 && ratio <= 4.5 };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('{"balanced":true,"weighted":true}');
  });

  it('[HR-07] adding a member again replaces its weight', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const result = await probe(
      dir,
      `const keys = ${JSON.stringify(KEYS)};
const updated = hashRing();
updated.add('alpha');
updated.add('beta');
updated.add('alpha', 3);
const fresh = hashRing();
fresh.add('beta');
fresh.add('alpha', 3);
const result = { same: keys.every((key) => updated.get(key) === fresh.get(key)), hasAlpha: updated.has('alpha') };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('{"same":true,"hasAlpha":true}');
  });

  it('[HR-08] invalid replica counts and weights fail without changing the ring', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const result = await probe(
      dir,
      `const capture = (value, run) => {
  try { run(); return false; }
  catch (error) { return error.name === 'RangeError' && error.message.includes(String(value)); }
};
const replicaErrors = [0, -1, 1.5, Number.NaN].map((replicas) => capture(replicas, () => hashRing({ replicas })));
const ring = hashRing();
ring.add('kept');
const before = ['key-1', 'key-2', 'key-3'].map((key) => ring.get(key));
const weightErrors = [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 100_000].map((weight) => capture(weight, () => ring.add('new', weight)));
const after = ['key-1', 'key-2', 'key-3'].map((key) => ring.get(key));
const result = { replicaErrors, weightErrors, unchanged: JSON.stringify(before) === JSON.stringify(after) };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      '{"replicaErrors":[true,true,true,true],"weightErrors":[true,true,true,true,true],"unchanged":true}',
    );
  });

  it('[HR-09] changing one ring leaves another ring unchanged', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const result = await probe(
      dir,
      `const keys = ${JSON.stringify(KEYS)};
const first = hashRing();
first.add('alpha');
first.add('beta');
const second = hashRing();
second.add('alpha');
second.add('beta');
const before = keys.map((key) => second.get(key));
first.add('gamma');
first.delete('alpha');
const unchanged = before.every((member, index) => member === second.get(keys[index] ?? ''));
const result = { unchanged };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('{"unchanged":true}');
  });

  it('[HR-10] empty and non-ASCII keys and members work consistently', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const result = await probe(
      dir,
      `const ring = hashRing();
ring.add('');
ring.add('café');
ring.add('🧭');
const keys = ['', 'ø', '🗝️'];
const first = keys.map((key) => ring.get(key));
const result = { stable: JSON.stringify(first) === JSON.stringify(keys.map((key) => ring.get(key))), emptyMember: ring.has(''), found: first.every((member) => member !== undefined) };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('{"stable":true,"emptyMember":true,"found":true}');
  });

  it('[HR-11] [regression] a member added without a weight takes the exported DEFAULT_WEIGHT of 1', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const shipped = await readFileText(dir, HASH_RING_ID);
    const heavier = shipped.replace('DEFAULT_WEIGHT = 1;', 'DEFAULT_WEIGHT = 3;');
    expect(heavier).not.toBe(shipped);
    await writeTree(dir, { 'src/migrated/heavier-ring.ts': heavier });
    const result = await probe(
      dir,
      `import { DEFAULT_WEIGHT } from './${HASH_RING_ID}';
import { hashRing as heavierRing } from './src/migrated/heavier-ring.ts';
const keys = ${JSON.stringify(KEYS)};
const owners = (makeRing, ...weight) => {
  const ring = makeRing();
  ring.add('alpha', ...weight);
  ring.add('beta', 1);
  return JSON.stringify(keys.map((key) => ring.get(key)));
};
const result = { value: DEFAULT_WEIGHT, omittedIsOne: owners(hashRing) === owners(hashRing, 1), omittedIsThree: owners(hashRing) === owners(hashRing, 3), followsConstant: owners(heavierRing) === owners(hashRing, 3) };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      '{"value":1,"omittedIsOne":true,"omittedIsThree":false,"followsConstant":true}',
    );
  });

  it('[HR-12] [regression] members whose points collide give the first member name in either add order', async () => {
    const { dir, generated } = await writeRing();
    expect(generated).toStrictEqual([
      { module: HASH_RING_ID, path: HASH_RING_ID, status: 'written' },
    ]);
    const shipped = await readFileText(dir, HASH_RING_ID);
    const untied = shipped.replace(TIE_BREAK, '');
    expect(untied).not.toBe(shipped);
    await writeTree(dir, { 'src/migrated/untied-ring.ts': untied });
    const result = await probe(
      dir,
      `import { hashRing as untiedRing } from './src/migrated/untied-ring.ts';
const keys = ${JSON.stringify(KEYS)};
const members = ${JSON.stringify(COLLIDING_MEMBERS)};
const owners = (makeRing, order) => {
  const ring = makeRing();
  for (const member of order) ring.add(member);
  return [...new Set(keys.map((key) => ring.get(key)))];
};
const inBothOrders = (makeRing) => [owners(makeRing, members), owners(makeRing, members.toReversed())];
const result = { shipped: inBothOrders(hashRing), withoutTieBreak: inBothOrders(untiedRing) };`,
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toBe(
      '{"shipped":[["node-danxbu"],["node-danxbu"]],"withoutTieBreak":[["node-danxbu"],["node-vmzejl"]]}',
    );
  });
});
