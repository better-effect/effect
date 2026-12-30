import process from 'node:process';
import { afterAll, describe, expect, it } from '@rstest/core';
import { generateModules } from '../src/generate.ts';
import type { ExecResult } from '../src/ports.ts';
import type { ImportStyle } from '../src/types.ts';
import { isRecord, readJson } from './support/json-read.ts';
import {
  cleanupProjects,
  linkWorkspace,
  makeProject,
  projectInfo,
  readFileText,
  realPorts,
} from './support/project.ts';
import {
  ENTITY_REGISTRY_PROBE,
  ENTITY_REGISTRY_TYPES,
} from './support/templates-entity-registry-probe.ts';
import { FIXTURE_TIMEOUT_MS, tscPath } from './support/templates-sql-cases.ts';

const REGISTRY_ID = 'src/migrated/entity-registry.ts';
const IMPORT =
  "import { entityRegistry } from './migrated/entity-registry.ts';\nexport const make = entityRegistry;\n";
const TASK_MAP_IMPORT = /^import \{[^}]*\btaskMap\b[^}]*\} from '([^']+)';$/mu;

const registryFile = (status: 'written' | 'present') => ({
  module: REGISTRY_ID,
  path: REGISTRY_ID,
  status,
});

type Generated = Awaited<ReturnType<typeof generateModules>>;

interface Shared {
  readonly files: Generated;
  readonly tsc: ExecResult;
  readonly probe: ExecResult;
}

afterAll(cleanupProjects);

async function generated(
  files: Readonly<Record<string, string>>,
  importStyle: ImportStyle = 'packages',
): Promise<{ readonly dir: string; readonly result: Generated }> {
  const dir = await makeProject(files);
  const project = await projectInfo(dir, { importStyle });
  const result = await generateModules(project, ['src/input.ts'], realPorts);
  return { dir, result };
}

async function buildShared(): Promise<Shared> {
  const { dir, result } = await generated({
    'package.json': '{"type":"module"}',
    'src/input.ts': IMPORT,
    'src/type-check.ts': ENTITY_REGISTRY_TYPES,
    'probe.mjs': ENTITY_REGISTRY_PROBE,
  });
  await linkWorkspace(dir, ['core', 'sync']);
  const node = async (...args: readonly string[]): Promise<ExecResult> =>
    realPorts.exec.run(process.execPath, args, dir);
  return {
    files: result,
    tsc: await node(tscPath, '--noEmit', '-p', 'tsconfig.json'),
    probe: await node('--conditions=@better-effect/source', 'probe.mjs'),
  };
}

let pending: Promise<Shared> | undefined;

async function shared(): Promise<Shared> {
  pending ??= buildShared();
  const found = await pending;
  expect(found.files).toStrictEqual([registryFile('written')]);
  return found;
}

async function played(scenario: string): Promise<unknown> {
  const { probe } = await shared();
  expect(probe.code, probe.stderr).toBe(0);
  return readJson(probe.stdout, isRecord, 'the probe output')[scenario];
}

async function taskMapSource(dir: string): Promise<string | undefined> {
  return TASK_MAP_IMPORT.exec(await readFileText(dir, REGISTRY_ID))?.[1];
}

const ok = (value: unknown) => ({ kind: 'ok', value });
const defect = (message: string) => ({ kind: 'defect', defect: message });
const aborted = (reason: string) => ({ kind: 'aborted', reason });

describe('cli/templates-entity-registry', () => {
  it('[EREG-01] src/migrated/entity-registry.ts is written in both import styles, with taskMap from sync or the kit', async () => {
    const packages = await generated({ 'src/input.ts': IMPORT });
    expect(packages.result).toStrictEqual([registryFile('written')]);
    expect(await taskMapSource(packages.dir)).toBe('@better-effect/sync');

    const kit = await generated({ 'src/input.ts': IMPORT }, 'kit');
    expect(kit.result).toStrictEqual([registryFile('written')]);
    expect(['@better-effect/kit', '@better-effect/kit/sync']).toContain(
      await taskMapSource(kit.dir),
    );
  });

  it('[EREG-02] an existing src/migrated/entity-registry.ts stays unchanged', async () => {
    const { dir, result } = await generated({ 'src/input.ts': IMPORT, [REGISTRY_ID]: 'mine\n' });
    expect(result).toStrictEqual([registryFile('present')]);
    expect(await readFileText(dir, REGISTRY_ID)).toBe('mine\n');
  });

  it(
    '[EREG-03] the written file compiles strictly, and a message of a wrong type is refused',
    async () => {
      const { tsc } = await shared();
      expect(tsc.stdout + tsc.stderr).toBe('');
      expect(tsc.code).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-04] the messages of one entity are handled one at a time, in the order of the sends',
    async () => {
      expect(await played('oneAtATime')).toStrictEqual({
        result: ok([ok('done a'), ok('done b'), ok('done c')]),
        log: ['start a', 'end a', 'start b', 'end b', 'start c', 'end c'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-05] two entities overlap, and each one is created once and keeps its state',
    async () => {
      expect(await played('twoIds')).toStrictEqual({
        result: ok([ok('x 1'), ok('x 2'), ok('y 1')]),
        log: ['x first', 'y third', 'x second'],
        created: ['x', 'y'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-06] a failure, a rejection and a throw reach only their sender, and the scope goes on',
    async () => {
      expect(await played('failures')).toStrictEqual(
        ok([
          { kind: 'failure', error: 'refused' },
          defect('rejected'),
          defect('thrown'),
          ok('good'),
        ]),
      );
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-07] a sender that aborts while its message waits ends at once, and the message is never handled',
    async () => {
      expect(await played('abortsWhileWaiting')).toStrictEqual({
        result: ok({ withdrawn: aborted('gave up'), others: [ok('a'), ok('c')] }),
        handled: ['a', 'c'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-08] a sender that aborts during the handling aborts only that handler',
    async () => {
      expect(await played('abortsWhileHandled')).toStrictEqual(
        ok([aborted('gave up'), ok('b false')]),
      );
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-09] one message more than the mailbox capacity fails with MailboxFull, and the handled one does not count',
    async () => {
      const error = { name: 'MailboxFull', id: 'x', capacity: 2, isMailboxFull: true };
      expect(await played('full')).toStrictEqual({
        result: ok({
          refused: { kind: 'failure', error },
          ended: [ok('a'), ok('b'), ok('c')],
          later: ok('e'),
        }),
        handled: ['a', 'b', 'c', 'e'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-10] a mailboxCapacity that is no positive integer throws a RangeError that names it',
    async () => {
      const refused = 'RangeError: entityRegistry: invalid mailboxCapacity ';
      expect(await played('capacities')).toStrictEqual(
        ok([`${refused}0`, `${refused}-1`, `${refused}1.5`, `${refused}NaN`, 'made']),
      );
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-11] the end of the scope ends each send, starts no waiting message and lets a later send end',
    async () => {
      const reason = defect('the scope body has returned');
      expect(await played('scopeEnds')).toStrictEqual({
        result: ok('returned'),
        ended: [reason, reason],
        later: defect('the scope has ended'),
        handled: ['a'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-12] a disposed registry ends its sends and does not abort the scope',
    async () => {
      const reason = defect('This operation was aborted');
      expect(await played('disposed')).toStrictEqual({
        result: ok({
          ended: [reason, reason],
          later: defect('the task did not start'),
          scopeAborted: false,
        }),
        handled: ['a'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-13] delete forgets only an idle entity, and the next message creates a new one',
    async () => {
      expect(await played('deletes')).toStrictEqual({
        result: ok({ deleted: [false, false, true], replies: [ok(1), ok(2), ok(1)] }),
        created: ['x', 'x'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-14] a send at any moment after the last reply is handled',
    async () => {
      const counts = Array.from({ length: 30 }, (_, index) => index + 1);
      expect(await played('offsets')).toStrictEqual(ok({ counts, next: 31 }));
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-15] a create that throws is the defect of the sender and keeps no entity',
    async () => {
      expect(await played('createThrows')).toStrictEqual({
        result: ok([defect('no entity'), ok(1)]),
        created: ['x', 'x'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-16] open waitUntil work of a handler delays no reply, no next message and no other entity',
    async () => {
      expect(await played('detached')).toStrictEqual({
        result: ok([ok('a'), ok('b'), ok('c')]),
        log: ['replies', 'later'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );

  it(
    '[EREG-17] a handler that sends to its own entity with waitUntil gets its reply, and both messages are handled',
    async () => {
      expect(await played('sendsToItself')).toStrictEqual({
        result: ok(ok('a')),
        handled: ['a', 'b'],
      });
    },
    FIXTURE_TIMEOUT_MS,
  );
});
