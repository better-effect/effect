import { op, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { ExecError, isHarnessID } from '@better-effect/zf-model';
import type { StateError, LoginKind } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
import { keyVariablesSet, unusableReasons } from '../contract.ts';
import type { HarnessFactory, HarnessHost, HarnessPlugin, UnusableReason } from '../contract.ts';
import { otelCases } from './otel-cases.ts';
import type { KitOtel } from './otel-cases.ts';
import { clashCase, programsCase } from './program-cases.ts';
import { placeEmptyCase, placeOpenCase, placeSetCase, placeWordsCase } from './place-cases.ts';

export interface KitOutput {
  readonly code?: number;
  readonly stdout?: string;
  readonly stderr?: string;
}
export type KitOutputs = Readonly<Record<string, KitOutput>>;
export interface KitLogin {
  readonly outputs: KitOutputs;
  readonly expected: LoginKind;
}
export interface KitFixtures {
  readonly version: { readonly outputs: KitOutputs; readonly expected: string };
  readonly logins: readonly KitLogin[];
  readonly otel: KitOtel;
  readonly unusable: readonly UnusableReason[];
}
export interface KitCase {
  readonly id: string;
  readonly name: string;
  readonly run: () => Promise<string | undefined>;
}

interface Calls {
  exec: number;
  readText: number;
}

const SHELL_CHARACTERS: readonly string[] = Object.freeze([';', '&', '|', '`', '$(', '\n']);
const MODEL_SAMPLES: readonly string[] = Object.freeze(['vendor/model-1', 'model-2']);

function execOf(outputs: KitOutputs, calls: Calls): Exec {
  return (input) => {
    calls.exec += 1;
    return op<{ errors: ExecError }>('kit-exec')(async (ctx) => {
      const words = [input.command, ...input.args];
      const found = outputs[words.join(' ')];
      if (found === undefined) {
        return Promise.resolve(
          ctx.fail(
            new ExecError({
              message: `kit exec has no output: ${words.join(' ')}`,
              command: words,
              reason: 'not-installed',
            }),
          ),
        );
      }
      return Promise.resolve({
        code: found.code ?? 0,
        stdout: found.stdout ?? '',
        stderr: found.stderr ?? '',
      });
    });
  };
}

function noFile(calls: Calls): (path: string) => Op<string | undefined, StateError> {
  return () => {
    calls.readText += 1;
    return op<{ errors: StateError }>('kit-read')(async () => Promise.resolve(undefined));
  };
}

function kitHost(outputs: KitOutputs, calls: Calls): HarnessHost {
  return {
    exec: execOf(outputs, calls),
    env: {},
    userHome: '/home/kit',
    readText: noFile(calls),
    listedModels: () => [],
  };
}

function pluginOf(factory: HarnessFactory, outputs: KitOutputs = {}): HarnessPlugin {
  return factory(kitHost(outputs, { exec: 0, readText: 0 }));
}

async function valueOf<A>(step: Op<A>): Promise<A | undefined> {
  const result = await run(step);
  return result.kind === 'ok' ? result.value : undefined;
}

function failing(outputs: KitOutputs): KitOutputs {
  return Object.fromEntries(
    Object.entries(outputs).map(([line, output]) => [line, { ...output, code: 1 }]),
  );
}

function idCase(plugin: HarnessPlugin): string | undefined {
  return isHarnessID(plugin.id) ? undefined : `the id ${JSON.stringify(plugin.id)} is not a slug`;
}

function docsCase(plugin: HarnessPlugin): string | undefined {
  return plugin.install.docs.startsWith('https://')
    ? undefined
    : `the docs ${plugin.install.docs} do not start with https://`;
}

function wordsCase(plugin: HarnessPlugin): string | undefined {
  if (plugin.displayName.trim() === '') return 'the display name is blank';
  if (plugin.auth.loginFix.trim() === '') return 'the login fix is blank';
  return plugin.auth.loginFix.startsWith(plugin.install.binary)
    ? undefined
    : `the login fix ${plugin.auth.loginFix} does not start with ${plugin.install.binary}`;
}

function startCase(plugin: HarnessPlugin): string | undefined {
  const model = 'kit-model-1';
  const command = plugin.session.startCommand({
    model,
    slot: 'kit-slot-1',
    place: { root: '/kit/root', writable: ['/kit/run'], confine: true },
  });
  if (command[0] !== plugin.install.binary) {
    return `the start command starts with ${command[0] ?? 'nothing'}, not ${plugin.install.binary}`;
  }
  const holdsModel =
    command.includes(model) ||
    Object.values(plugin.session.startEnv(model)).some((value) => value.includes(model));
  if (!holdsModel) return 'the start command and the start environment do not hold the model';
  const joined = command.join(' ');
  const found = SHELL_CHARACTERS.find((character) => joined.includes(character));
  return found === undefined
    ? undefined
    : `the start command holds the shell character ${JSON.stringify(found)}`;
}

const SCREEN_KEYS: readonly string[] = Object.freeze(['name', 'patterns', 'when', 'step']);

export function dialogsCase(plugin: HarnessPlugin): string | undefined {
  for (const dialog of plugin.session.dialogs) {
    const extra = Object.keys(dialog).find((key) => !SCREEN_KEYS.includes(key));
    if (extra !== undefined) return `the start screen ${dialog.name} holds the key ${extra}`;
    if (dialog.step.trim() === '') return `the start screen ${dialog.name} names no person step`;
  }
  return undefined;
}

function exitCase(plugin: HarnessPlugin): string | undefined {
  const keys = plugin.session.exitKeys;
  return keys.length > 0 && keys.every((group) => group.length > 0)
    ? undefined
    : 'the exit keys are empty';
}

function normalizeCase(plugin: HarnessPlugin): string | undefined {
  const moved = MODEL_SAMPLES.find(
    (sample) =>
      plugin.models.normalize(plugin.models.normalize(sample)) !== plugin.models.normalize(sample),
  );
  return moved === undefined ? undefined : `normalize is not idempotent for ${moved}`;
}

function keyCase(plugin: HarnessPlugin): string | undefined {
  const [name] = plugin.auth.keyVariables;
  if (name === undefined) return undefined;
  const hit = keyVariablesSet([plugin], { [name]: 'secret' });
  if (hit.length !== 1 || hit[0]?.harnesses[0] !== plugin.id)
    return `the key variable ${name} is not named when set`;
  return keyVariablesSet([plugin], { [name]: '  ' }).length === 0
    ? undefined
    : `the key variable ${name} is named when blank`;
}

export function bareCaseOf(plugin: HarnessPlugin): string | undefined {
  const model = 'kit-model-1';
  const place = { root: '/kit/root', writable: ['/kit/run'], confine: true };
  const bare = plugin.session.bare;
  const words = bare.args({ model, slot: 'kit-slot-1', place });
  const command = plugin.session.startCommand({ model, slot: 'kit-slot-1', place });
  if (words.length > 0 && command.slice(-words.length).join('\n') !== words.join('\n')) {
    return 'the start command does not end with the bare words';
  }
  const env = plugin.session.startEnv(model);
  const missing = Object.keys(bare.env).find((name) => env[name] !== bare.env[name]);
  if (missing !== undefined) return `the start environment lacks the bare variable ${missing}`;
  const key = plugin.auth.keyVariables.find(
    (name) => name in bare.env || words.some((word) => word.includes(name)),
  );
  if (key !== undefined) return `the bare start names the key variable ${key}`;
  const silent = bare.kept === undefined && (words.length > 0 || Object.keys(bare.env).length > 0);
  return silent
    ? 'the bare start changes the start and states nothing that stays loaded'
    : undefined;
}

function unusableCase(
  plugin: HarnessPlugin,
  expected: readonly UnusableReason[],
): string | undefined {
  const found = unusableReasons(plugin);
  return found.join(',') === expected.join(',')
    ? undefined
    : `the unusable reasons are [${found.join(', ')}], not [${expected.join(', ')}]`;
}

export function harnessContractCases(
  factory: HarnessFactory,
  fixtures: KitFixtures,
): readonly KitCase[] {
  const plugin = pluginOf(factory);
  const label = (index: number): string => `HC-${plugin.id}-${String(index).padStart(2, '0')}`;
  const plain = (
    index: number,
    name: string,
    check: (built: HarnessPlugin) => string | undefined,
  ): KitCase => ({
    id: label(index),
    name,
    run: async () => Promise.resolve(check(plugin)),
  });
  return [
    plain(1, 'the id is an open slug', idCase),
    plain(2, 'the install docs are an https link', docsCase),
    plain(3, 'the display name and the login fix are words of the harness', wordsCase),
    {
      id: label(4),
      name: 'the installed version is read from the version output and a failing command gives none',
      run: async () => {
        const found = await valueOf(
          pluginOf(factory, fixtures.version.outputs).install.installed(),
        );
        if (found !== fixtures.version.expected) {
          return `the version is ${String(found)}, not ${fixtures.version.expected}`;
        }
        if (Object.keys(fixtures.version.outputs).length === 0) return undefined;
        const lost = await valueOf(
          pluginOf(factory, failing(fixtures.version.outputs)).install.installed(),
        );
        return lost === undefined ? undefined : `a failing command gives the version ${lost}`;
      },
    },
    {
      id: label(5),
      name: 'each login output gives its login kind',
      run: async () => {
        for (const login of fixtures.logins) {
          const kind = await valueOf(pluginOf(factory, login.outputs).auth.loginKind());
          if (kind !== login.expected)
            return `the login kind is ${String(kind)}, not ${login.expected}`;
        }
        return undefined;
      },
    },
    plain(6, 'a set key variable is named and a blank one is not', keyCase),
    plain(
      7,
      'the start command starts with the program, holds the model and holds no shell character',
      startCase,
    ),
    plain(8, 'a start screen holds no keys and names a person step', dialogsCase),
    plain(9, 'the exit keys are not empty', exitCase),
    {
      id: label(10),
      name: 'building the plugin runs no command and reads no file',
      run: async () => {
        const calls: Calls = { exec: 0, readText: 0 };
        factory(kitHost({}, calls));
        return Promise.resolve(
          calls.exec === 0 && calls.readText === 0
            ? undefined
            : `building ran ${String(calls.exec)} commands and read ${String(calls.readText)} files`,
        );
      },
    },
    plain(11, 'the model normalizer gives the same text when it is applied twice', normalizeCase),
    ...otelCases(plugin, fixtures.otel).map((each): KitCase => ({
      id: label(each.index),
      name: each.name,
      run: each.check,
    })),
    plain(
      22,
      'the binary is a plain command name and no process name is listed twice',
      programsCase,
    ),
    plain(
      23,
      'a start command with a place holds only the root and the writable folders as whole path words',
      placeWordsCase,
    ),
    plain(
      24,
      'a plugin that confines writes names every writable folder and changes its command with the set',
      placeSetCase,
    ),
    plain(
      25,
      'an empty writable set and a relative path add no path word but the root',
      placeEmptyCase,
    ),
    plain(
      26,
      'a place that is not confined adds no sandbox word and no writable folder, keeps the root, and differs from the confined command for a plugin that confines writes',
      placeOpenCase,
    ),
    {
      id: label(27),
      name: 'the usable verdict matches the fixture',
      run: async () => Promise.resolve(unusableCase(plugin, fixtures.unusable)),
    },
    plain(
      28,
      'the bare words end the start command, the bare variables are in the start environment, no key variable is named and a bare start states what stays loaded',
      bareCaseOf,
    ),
  ];
}

export function registryContractCases(factories: readonly HarnessFactory[]): readonly KitCase[] {
  const plugins = factories.map((factory) => pluginOf(factory));
  return [
    {
      id: 'HC-registry-01',
      name: 'no binary and no process name is listed by two plugins of the registry',
      run: async () => Promise.resolve(clashCase(plugins)),
    },
  ];
}
