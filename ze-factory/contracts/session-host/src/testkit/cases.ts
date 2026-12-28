import { run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { CORE_CODES, CoreError } from '@better-effect/zf-model';
import type { HostOpen, HostTerminal, SessionHost } from '../session-host.ts';
import { isShellName } from '../host-vocabulary.ts';

export interface HostWorld {
  readonly host: SessionHost;
  readonly addForeign: (name: string, labels?: Readonly<Record<string, string>>) => void;
  readonly snapshotOf: (name: string) => string | undefined;
  readonly breakHost: (kind: 'transport' | 'malformed') => void;
}
export interface HostKit {
  readonly id: string;
  readonly world: () => HostWorld;
  readonly missing: () => SessionHost;
}
export interface HostKitCase {
  readonly id: string;
  readonly name: string;
  readonly run: () => Promise<string | undefined>;
}

type Settled<A> =
  | { readonly ok: true; readonly value: A }
  | { readonly ok: false; readonly code: string };
type Check = (kit: HostKit) => Promise<string | undefined>;

const OPEN: HostOpen = Object.freeze({
  name: 'kit-slot-1',
  cwd: '/kit/clone',
  shell: 'zsh',
  where: 'kit-slot-1 model',
});
const UNKNOWN = 'kit-unknown';
const FOREIGN = 'kit-foreign';
const STRANGER = 'kit-stranger';
const OTHER_INSTANCE = 'kit-other-instance-terminal';
const OTHER_INSTANCE_ID = 'kit-other-instance';
export const KIT_INSTANCE = 'kit-instance';
const ENV_LINE = "printf 'ad-env-%s-%s\\n' ok kitnonce1";
const ENV_MARK = 'ad-env-ok-kitnonce1';
const TRANSPORT_CODES: readonly string[] = Object.freeze([
  CORE_CODES.noAnswer,
  CORE_CODES.failed,
  CORE_CODES.unavailable,
]);

async function settled<A>(step: Op<A, unknown>): Promise<Settled<A>> {
  const result = await run(step);
  if (result.kind === 'ok') return { ok: true, value: result.value };
  const error = result.kind === 'failure' ? result.error : undefined;
  return { ok: false, code: error instanceof CoreError ? error.code : result.kind };
}

function said<A>(found: Settled<A>, what: string): string | undefined {
  return found.ok ? undefined : `${what} failed with ${found.code}`;
}

function refused(
  found: Settled<unknown>,
  codes: readonly string[],
  what: string,
): string | undefined {
  if (found.ok) return `${what} succeeded`;
  return codes.includes(found.code)
    ? undefined
    : `${what} failed with ${found.code}, not ${codes.join(' or ')}`;
}

async function firstProblem(
  steps: readonly (() => Promise<string | undefined>)[],
): Promise<string | undefined> {
  for (const step of steps) {
    const problem = await step();
    if (problem !== undefined) return problem;
  }
  return undefined;
}

async function rowOf(host: SessionHost, name: string): Promise<HostTerminal | undefined> {
  const listed = await settled(host.terminals());
  return listed.ok ? listed.value.find((row) => row.name === name) : undefined;
}

const openCase: Check = async (kit) => {
  const { host } = kit.world();
  const placed = await settled(host.open(OPEN));
  if (!placed.ok) return said(placed, 'open');
  if (placed.value.name !== OPEN.name) return `open placed ${placed.value.name}, not ${OPEN.name}`;
  if (placed.value.address === '') return 'open gave an empty address';
  const row = await rowOf(host, OPEN.name);
  if (row === undefined) return 'the opened terminal is not listed';
  if (!row.ours) return 'the opened terminal is not listed as ours';
  if (row.slot !== OPEN.name) return `the slot of the opened terminal is ${String(row.slot)}`;
  return row.address === placed.value.address
    ? undefined
    : 'the listed address is not the placed one';
};

function listedShell({ foreground = [] }: HostTerminal): string | undefined {
  return foreground.every(isShellName)
    ? undefined
    : `a new terminal is listed with no shell: ${JSON.stringify(foreground)}`;
}

const reuseCase: Check = async (kit) => {
  const { host } = kit.world();
  const first = await settled(host.open(OPEN));
  if (!first.ok) return said(first, 'open');
  const row = await rowOf(host, OPEN.name);
  if (row?.address !== first.value.address) return 'the opened terminal is not found again by name';
  const shell = await settled(host.foreground(OPEN.name));
  if (!shell.ok) return said(shell, 'foreground');
  if (!(shell.value ?? []).every(isShellName) || shell.value === undefined) {
    return `a new terminal does not hold a shell: ${JSON.stringify(shell.value)}`;
  }
  const agent = await settled(host.agent(OPEN.name));
  if (!agent.ok) return said(agent, 'agent');
  return agent.value === undefined ? listedShell(row) : 'a new shell terminal reports an agent';
};

const labelCase: Check = async (kit) => {
  const { host } = kit.world();
  const opened = await settled(host.open(OPEN));
  if (!opened.ok) return said(opened, 'open');
  const set = await settled(host.label(OPEN.name, { 'ad-summary': 'kit-busy' }));
  if (!set.ok) return said(set, 'label');
  const read = await settled(host.terminalLabels(OPEN.name));
  if (!read.ok) return said(read, 'terminalLabels');
  const labels = read.value;
  const wrong = [
    ['ad', 'agent-director'],
    ['ad-slot', OPEN.name],
    ['ad-summary', 'kit-busy'],
  ].find(([key, value]) => labels[key ?? ''] !== value);
  return wrong === undefined ? undefined : `the label ${wrong[0] ?? ''} is not ${wrong[1] ?? ''}`;
};

async function placedLater(host: SessionHost): Promise<string | undefined> {
  const moved = await settled(host.place(OPEN.name, 'kit-place-1'));
  if (!moved.ok) return said(moved, 'place');
  const read = await settled(host.placementOf(OPEN.name));
  if (!read.ok) return said(read, 'placementOf');
  if (read.value !== 'kit-place-1') return `the placement is ${String(read.value)} after place`;
  const row = await rowOf(host, OPEN.name);
  return row?.placement === 'kit-place-1'
    ? undefined
    : 'the listed placement is not the placed one';
}

const placeCase: Check = async (kit) => {
  const { host } = kit.world();
  const bare = await settled(host.open(OPEN));
  if (!bare.ok) return said(bare, 'open');
  const none = await settled(host.placementOf(OPEN.name));
  if (!none.ok) return said(none, 'placementOf');
  if (none.value !== undefined) return `a terminal opened with no placement has ${none.value}`;
  const later = await placedLater(host);
  if (later !== undefined) return later;
  const shown = await settled(host.open({ ...OPEN, name: 'kit-slot-2', placement: 'kit-place-2' }));
  if (!shown.ok) return said(shown, 'open with a placement');
  return (await rowOf(host, 'kit-slot-2'))?.placement === 'kit-place-2'
    ? undefined
    : 'a terminal opened with a placement is not listed with it';
};

const sendReadCase: Check = async (kit) => {
  const { host } = kit.world();
  const opened = await settled(host.open(OPEN));
  if (!opened.ok) return said(opened, 'open');
  const sent = await settled(host.send(OPEN.name, ENV_LINE));
  if (!sent.ok) return said(sent, 'send');
  const keys = await settled(host.keys(OPEN.name, ['esc']));
  if (!keys.ok) return said(keys, 'keys');
  const screen = await settled(host.read(OPEN.name));
  if (!screen.ok) return said(screen, 'read');
  return screen.value.includes(ENV_MARK) ? undefined : 'the screen does not show the sent line';
};

const probeCase: Check = async (kit) => {
  const { host } = kit.world();
  const version = await settled(host.version());
  if (!version.ok) return said(version, 'version');
  if (version.value.trim() === '') return 'the version is blank';
  const answers = await settled(host.answers());
  if (!answers.ok) return said(answers, 'answers');
  if (!answers.value) return 'a host that serves the kit says it does not answer';
  const id = await settled(host.instanceID());
  if (!id.ok) return said(id, 'instanceID');
  const gaps = await settled(host.gaps());
  return said(gaps, 'gaps');
};

const rulesCase: Check = async (kit) => {
  const { host } = kit.world();
  if (host.name.trim() === '') return Promise.resolve('the host name is blank');
  if (host.workerRules.length === 0) return Promise.resolve('the host gives the workers no rule');
  const bad = host.workerRules.find((rule) => rule.trim() === '' || rule.includes('\n'));
  return Promise.resolve(
    bad === undefined
      ? undefined
      : `the worker rule ${JSON.stringify(bad)} is blank or has a line break`,
  );
};

const unknownCase: Check = async (kit) => {
  const { host } = kit.world();
  const gone: readonly [string, Settled<unknown>][] = [
    ['send', await settled(host.send(UNKNOWN, 'x'))],
    ['keys', await settled(host.keys(UNKNOWN, ['esc']))],
    ['label', await settled(host.label(UNKNOWN, { a: 'b' }))],
    ['place', await settled(host.place(UNKNOWN, 'p'))],
    ['read', await settled(host.read(UNKNOWN))],
    ['foreground', await settled(host.foreground(UNKNOWN))],
  ];
  const wrong = gone.map(([what, found]) => refused(found, [CORE_CODES.notFound], what));
  const problem = wrong.find((item) => item !== undefined);
  if (problem !== undefined) return `an unknown terminal: ${problem}`;
  const agent = await settled(host.agent(UNKNOWN));
  if (!agent.ok) return said(agent, 'agent of an unknown terminal');
  return agent.value === undefined ? undefined : 'an unknown terminal reports an agent';
};

async function openedWorld(
  kit: HostKit,
): Promise<{ readonly world: HostWorld; readonly problem: string | undefined }> {
  const world = kit.world();
  const opened = await settled(world.host.open(OPEN));
  return { world, problem: opened.ok ? undefined : said(opened, 'open') };
}

async function writesRefused(
  host: SessionHost,
  name: string,
  target: string,
): Promise<string | undefined> {
  const tries: readonly [string, Settled<unknown>][] = [
    ['send', await settled(host.send(name, 'x'))],
    ['keys', await settled(host.keys(name, ['ctrl+c', 'ctrl+c']))],
    ['label', await settled(host.label(name, { 'ad-summary': 'taken' }))],
    ['place', await settled(host.place(name, 'p'))],
  ];
  return tries
    .map(([what, found]) => refused(found, [CORE_CODES.notOurs], `${what} to ${target}`))
    .find((item) => item !== undefined);
}

const foreignCase: Check = async (kit) => {
  const { world, problem: notOpened } = await openedWorld(kit);
  if (notOpened !== undefined) return notOpened;
  const { host } = world;
  world.addForeign(FOREIGN);
  world.addForeign(STRANGER, { ad: 'someone-else' });
  const before = [world.snapshotOf(FOREIGN), world.snapshotOf(STRANGER)];
  for (const name of [FOREIGN, STRANGER]) {
    const row = await rowOf(host, name);
    if (row === undefined) return `the terminal ${name} is not listed`;
    if (row.ours) return `the terminal ${name} is listed as ours`;
    const problem = await writesRefused(host, name, name);
    if (problem !== undefined) return problem;
  }
  const after = [world.snapshotOf(FOREIGN), world.snapshotOf(STRANGER)];
  if (JSON.stringify(before) !== JSON.stringify(after))
    return 'a terminal that is not ours changed';
  return (await rowOf(host, OPEN.name))?.ours === true ? undefined : 'our terminal lost its mark';
};

const otherInstanceCase: Check = async (kit) => {
  const { world, problem: notOpened } = await openedWorld(kit);
  if (notOpened !== undefined) return notOpened;
  const { host } = world;
  world.addForeign(OTHER_INSTANCE, {
    ad: 'agent-director',
    'ad-slot': OTHER_INSTANCE,
    'ad-instance': OTHER_INSTANCE_ID,
  });
  const before = world.snapshotOf(OTHER_INSTANCE);
  const problem = await writesRefused(host, OTHER_INSTANCE, 'a terminal of another instance');
  if (problem !== undefined) return problem;
  if (before !== world.snapshotOf(OTHER_INSTANCE)) {
    return 'a terminal of another instance changed';
  }
  return said(await settled(host.send(OPEN.name, 'x')), 'send to a terminal of this instance');
};

const takenCase: Check = async (kit) => {
  const { host } = kit.world();
  const first = await settled(host.open(OPEN));
  if (!first.ok) return said(first, 'open');
  const again = await settled(host.open(OPEN));
  const problem = refused(again, [CORE_CODES.nameTaken], 'a second open of the same name');
  if (problem !== undefined) return problem;
  const listed = await settled(host.terminals());
  const same = listed.ok ? listed.value.filter((row) => row.name === OPEN.name) : [];
  return same.length === 1 && same[0]?.address === first.value.address
    ? undefined
    : 'a refused open changed the terminal';
};

const transportCase: Check = async (kit) => {
  const world = kit.world();
  const opened = await settled(world.host.open(OPEN));
  if (!opened.ok) return said(opened, 'open');
  world.breakHost('transport');
  return firstProblem([
    async () => refused(await settled(world.host.version()), TRANSPORT_CODES, 'version'),
    async () => refused(await settled(world.host.send(OPEN.name, 'x')), TRANSPORT_CODES, 'send'),
    async () => refused(await settled(world.host.terminals()), TRANSPORT_CODES, 'terminals'),
  ]);
};

const malformedCase: Check = async (kit) => {
  const world = kit.world();
  world.breakHost('malformed');
  return firstProblem([
    async () => refused(await settled(world.host.version()), [CORE_CODES.badJson], 'version'),
    async () => refused(await settled(world.host.terminals()), [CORE_CODES.badJson], 'terminals'),
    async () => refused(await settled(world.host.open(OPEN)), [CORE_CODES.badJson], 'open'),
  ]);
};

const missingCase: Check = async (kit) => {
  const host = kit.missing();
  const code = [CORE_CODES.notInstalled];
  return firstProblem([
    async () => refused(await settled(host.version()), code, 'version'),
    async () => refused(await settled(host.answers()), code, 'answers'),
    async () => refused(await settled(host.terminals()), code, 'terminals'),
    async () => refused(await settled(host.open(OPEN)), code, 'open'),
  ]);
};

function casesOf(): readonly (readonly [string, Check])[] {
  return [
    ['a slot terminal opens, is listed as ours and carries its slot name (valid)', openCase],
    ['an opened terminal is found again by name and holds an idle shell (valid)', reuseCase],
    [
      'a label is set on a terminal of ours and is read back with the ownership labels (valid)',
      labelCase,
    ],
    [
      'a placement is given at open, set later and read back from the terminal and the list (valid)',
      placeCase,
    ],
    [
      'a sent line reaches the shell, the keys are accepted and the screen shows the line (valid)',
      sendReadCase,
    ],
    ['the host gives a version, answers, an instance id and its gaps (valid)', probeCase],
    ['the host has a name and gives the workers at least one single-line rule (valid)', rulesCase],
    [
      'an unknown terminal is not_found for every write and read, and has no agent (invalid)',
      unknownCase,
    ],
    [
      'a terminal that is not ours is listed as not ours and no write reaches it (invalid)',
      foreignCase,
    ],
    ['a second open of a taken name is name_taken and changes nothing (invalid)', takenCase],
    ['a broken transport fails each call with a code of no answer (exceptional)', transportCase],
    ['a malformed reply fails each call with bad-json (exceptional)', malformedCase],
    ['a host that is not installed fails each call with not-installed (exceptional)', missingCase],
    [
      'a write to a terminal of another instance fails with not_ours and changes nothing (invalid)',
      otherInstanceCase,
    ],
  ];
}

export function hostContractCases(kit: HostKit): readonly HostKitCase[] {
  return casesOf().map(([name, check], at) => ({
    id: `SH-${kit.id}-${String(at + 1).padStart(2, '0')}`,
    name,
    run: async () => check(kit),
  }));
}
