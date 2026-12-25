import { describe, expect, it } from '@rstest/core';
import { unreachable } from '@better-effect/core';
import { err, ok, run } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import {
  FAKE_HARNESS_IDS,
  fakeHarness,
  probeHost,
} from '@better-effect/zf-harness-contract/testkit';
import type { FakeHarnessID } from '@better-effect/zf-harness-contract/testkit';
import type { HarnessStartInput as BareInput } from '@better-effect/zf-harness-contract';
import { StateError } from '@better-effect/zf-model';
import type { ExecInput } from '@better-effect/zf-ports';
import { claudeHarness, claudeLoginKind } from '@better-effect/zf-harness-claude';
import {
  CODEX_DISABLED_FEATURES,
  codexHarness,
  codexLoginKind,
  codexModels,
} from '@better-effect/zf-harness-codex';
import { grokHarness, grokLoginKind, grokModels } from '@better-effect/zf-harness-grok';
import {
  keyVariablesSet,
  installedVersion,
  plainText,
  unusableReasons,
} from '@better-effect/zf-harness-contract';
import { HARNESSES } from '@better-effect/zf-registry';
import { harnessOf, harnessRegistry } from '../src/harnesses.ts';
import { harnessChecks } from '../src/harness-checks.ts';
import {
  opencodeHarness,
  opencodeModels,
  opencodeProviders,
} from '@better-effect/zf-harness-opencode';
import { fakeExec } from '@better-effect/zf-testkit';
import type { ExecRule } from '@better-effect/zf-testkit';

const bareOf = (
  harness: {
    readonly session: { readonly bare: { readonly args: (input: BareInput) => readonly string[] } };
  },
  input: BareInput,
): readonly string[] => harness.session.bare.args(input);

const CODEX_SELECT = 'default_permissions="zf-work-order"';
const CODEX_OPEN = 'permissions.zf-work-order={extends=":workspace", network={enabled=true}';

const CLAUDE_STATUS = JSON.stringify({
  loggedIn: true,
  authMethod: 'claude.ai',
  apiProvider: 'firstParty',
  email: 'person@example.com',
  subscriptionType: 'team',
});

const CODEX_MODELS = JSON.stringify({
  models: [
    { slug: 'gpt-6.3-astra', visibility: 'list' },
    { slug: 'gpt-reserve', visibility: 'hide' },
    { slug: 'gpt-6-luna', visibility: 'list' },
  ],
});

const OPENCODE_AUTH = JSON.stringify([
  {
    id: 'opencode',
    name: 'OpenCode',
    connections: [{ type: 'credential', id: 'cred_1', label: 'one', method: 'oauth' }],
  },
  {
    id: 'mcp_804331a00565ad17',
    name: 't3',
    connections: [{ type: 'credential', id: 'cred_2', label: 'two', method: 'api' }],
  },
]);

const OPENCODE_MODELS = [
  'opencode-go/deepseek-v4.1-flash',
  'opencode/flint-v1.1-free',
  'openrouter/some-model',
  '',
].join('\n');

const GROK_MODELS = [
  'You are logged in with grok.com.',
  '',
  'Default model: grok-4.7',
  '',
  'Available models:',
  '  * grok-4.7 (default)',
  '  - grok-4.7-build-fast',
  '  - grok-4.6',
  '  - grok-4.5',
  '',
].join('\n');

function listed(ids: readonly string[]): (pattern: Readonly<RegExp>) => readonly string[] {
  return (pattern) => ids.filter((id) => pattern.test(id));
}

const VERSIONS: Readonly<Record<FakeHarnessID, string>> = Object.freeze({
  claude: '2.1.352 (Claude Code)',
  codex: 'codex-cli 0.178.0',
  opencode: 'opencode v2.5.1',
  grok: 'grok 1.0.112 (87734434fd21) [stable]',
});

function versionRules(): readonly ExecRule[] {
  return FAKE_HARNESS_IDS.map((kind) => ({
    match: [kind, '--version'],
    output: { stdout: `${VERSIONS[kind]}\n` },
  }));
}

async function valueOf<A>(step: Op<A>): Promise<A> {
  const result = await run(step);
  return result.kind === 'ok' ? result.value : unreachable(`expected ok, got ${result.kind}`);
}

function wordsOf(calls: readonly ExecInput[]): readonly string[] {
  return calls.map((call) => [call.command, ...call.args].join(' '));
}

describe('harness: unit tests generated from this BDD description: Given the commands of the four harnesses and their real outputs, When the version, the login kind, the models and the start arguments are read, Then each harness answers from its documented words only, a failure never throws, a start with no place builds the same command as before and codex keeps its bypass word (AD-HAR-14a), a start with a place confines writes for codex only, adds the folders for Claude Code, gives OpenCode its root and starts Grok in its root with no sandbox word and no folder word, with a path with a space kept as one word (AD-HAR-14b), a relative root or folder is left out (AD-HAR-14c), and the two interrupts that end Claude Code, Codex and Grok go out in one key call', () => {
  it('[AD-HAR-01] each --version text gives its version: "2.1.352 (Claude Code)", "codex-cli 0.178.0", "opencode v2.5.1", "grok 1.0.112 (87734434fd21) [stable]" (valid)', async () => {
    const exec = fakeExec(versionRules());
    const found = await Promise.all(
      FAKE_HARNESS_IDS.map(async (kind) => valueOf(installedVersion(exec, kind))),
    );
    expect(found).toStrictEqual(['2.1.352', '0.178.0', '2.5.1', '1.0.112']);
  });

  it('[AD-HAR-02] a missing command (ExecError not-installed) gives undefined, not a failure (invalid)', async () => {
    const exec = fakeExec([]);
    expect(await valueOf(installedVersion(exec, 'claude'))).toBeUndefined();
    const failing = fakeExec([{ match: ['codex', '--version'], output: { code: 1 } }]);
    expect(await valueOf(installedVersion(failing, 'codex'))).toBeUndefined();
  });

  it('[AD-HAR-03] claude auth status with authMethod claude.ai and apiProvider firstParty gives subscription (valid)', async () => {
    expect(claudeLoginKind(CLAUDE_STATUS)).toBe('subscription');
    const exec = fakeExec([
      { match: ['claude', 'auth', 'status', '--json'], output: { code: 1, stdout: CLAUDE_STATUS } },
    ]);
    const harness = claudeHarness(probeHost({ exec }));
    expect(await valueOf(harness.auth.loginKind())).toBe('subscription');
  });

  it('[AD-HAR-04] claude auth status with another authMethod gives api-key; loggedIn false gives none; no JSON gives unknown (invalid)', () => {
    expect(claudeLoginKind(JSON.stringify({ loggedIn: true, authMethod: 'setup-token' }))).toBe(
      'api-key',
    );
    expect(
      claudeLoginKind(
        JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'bedrock' }),
      ),
    ).toBe('api-key');
    expect(claudeLoginKind(JSON.stringify({ loggedIn: false }))).toBe('none');
    expect(claudeLoginKind('not json')).toBe('unknown');
    expect(claudeLoginKind('[1]')).toBe('unknown');
  });

  it('[AD-HAR-05] codex login status "Logged in using ChatGPT" on stderr gives subscription (valid)', async () => {
    const exec = fakeExec([
      {
        match: ['codex', 'login', 'status'],
        output: { stdout: '', stderr: 'Logged in using ChatGPT\n' },
      },
    ]);
    expect(await valueOf(codexHarness(probeHost({ exec })).auth.loginKind())).toBe('subscription');
  });

  it('[AD-HAR-06] a codex line with "API key" gives api-key; other text gives unknown (invalid)', () => {
    expect(codexLoginKind('Logged in using an API key - sk-***')).toBe('api-key');
    expect(codexLoginKind('Not logged in')).toBe('none');
    expect(codexLoginKind('something else')).toBe('unknown');
  });

  it('[AD-HAR-07] codex debug models gives only the slugs with visibility list, in order (valid)', async () => {
    expect(codexModels(CODEX_MODELS)).toStrictEqual(['gpt-6.3-astra', 'gpt-6-luna']);
    const exec = fakeExec([
      { match: ['codex', 'debug', 'models'], output: { stdout: CODEX_MODELS } },
    ]);
    expect(await valueOf(codexHarness(probeHost({ exec })).models.list())).toStrictEqual([
      'gpt-6.3-astra',
      'gpt-6-luna',
    ]);
  });

  it('[AD-HAR-08] codex debug models with no JSON is called once more with --bundled (exceptional)', async () => {
    const exec = fakeExec([
      { match: ['codex', 'debug', 'models', '--bundled'], output: { stdout: CODEX_MODELS } },
      { match: ['codex', 'debug', 'models'], output: { stdout: 'refresh failed' } },
    ]);
    expect(await valueOf(codexHarness(probeHost({ exec })).models.list())).toStrictEqual([
      'gpt-6.3-astra',
      'gpt-6-luna',
    ]);
    expect(wordsOf(exec.calls)).toStrictEqual([
      'codex debug models',
      'codex debug models --bundled',
    ]);
    expect(codexModels('{"models": 3}')).toBeUndefined();
    const nothing = fakeExec([{ match: ['codex', 'debug'], output: { stdout: 'x' } }]);
    expect(await valueOf(codexHarness(probeHost({ exec: nothing })).models.list())).toStrictEqual(
      [],
    );
  });

  it('[AD-HAR-09] opencode auth list with an oauth connection gives subscription; the mcp_ entry is ignored (valid)', async () => {
    const providers = opencodeProviders(OPENCODE_AUTH);
    expect(providers).toStrictEqual(new Map([['opencode', 'subscription']]));
    const exec = fakeExec([
      {
        match: ['opencode', 'auth', 'list', '--format', 'json'],
        output: { stdout: OPENCODE_AUTH },
      },
    ]);
    expect(await valueOf(opencodeHarness(probeHost({ exec })).auth.loginKind())).toBe(
      'subscription',
    );
  });

  it('[AD-HAR-10] opencode models keeps opencode-go/… through the opencode login and drops a provider with an api connection (invalid)', async () => {
    const auth = JSON.stringify([
      { id: 'opencode', connections: [{ method: 'oauth' }] },
      { id: 'openrouter', connections: [{ method: 'key' }] },
      { id: 'empty', connections: [] },
    ]);
    const providers = opencodeProviders(auth);
    expect(providers).toStrictEqual(
      new Map([
        ['opencode', 'subscription'],
        ['openrouter', 'api-key'],
        ['empty', 'none'],
      ]),
    );
    if (providers === undefined) return unreachable('expected providers');
    expect(opencodeModels(OPENCODE_MODELS, providers)).toStrictEqual([
      'opencode-go/deepseek-v4.1-flash',
      'opencode/flint-v1.1-free',
    ]);
    const exec = fakeExec([
      { match: ['opencode', 'auth', 'list'], output: { stdout: auth } },
      { match: ['opencode', 'models'], output: { stdout: OPENCODE_MODELS } },
    ]);
    expect(await valueOf(opencodeHarness(probeHost({ exec })).models.list())).toStrictEqual([
      'opencode-go/deepseek-v4.1-flash',
      'opencode/flint-v1.1-free',
    ]);
    expect(opencodeProviders('nope')).toBeUndefined();
    return undefined;
  });

  it('[AD-HAR-11] the grok models text gives 4 models and subscription (valid)', async () => {
    expect(grokModels(GROK_MODELS)).toStrictEqual([
      'grok-4.7',
      'grok-4.7-build-fast',
      'grok-4.6',
      'grok-4.5',
    ]);
    expect(grokLoginKind(GROK_MODELS)).toBe('subscription');
    const exec = fakeExec([{ match: ['grok', 'models'], output: { stdout: GROK_MODELS } }]);
    expect(await valueOf(grokHarness(probeHost({ exec })).models.list())).toHaveLength(4);
    expect(await valueOf(grokHarness(probeHost({ exec })).auth.loginKind())).toBe('subscription');
  });

  it('[AD-HAR-12] a grok first line other than the logged-in line gives unknown (invalid)', () => {
    expect(grokLoginKind('You are logged in with an API key.\n')).toBe('api-key');
    expect(grokLoginKind('Please log in\n')).toBe('unknown');
    expect(grokLoginKind('')).toBe('unknown');
    expect(grokModels('no heading here')).toStrictEqual([]);
  });

  it('[AD-HAR-13] each harness calls only the words of its table; grok gets only --version and models (exceptional)', async () => {
    const exec = fakeExec([
      ...versionRules(),
      { match: ['grok', 'models'], output: { stdout: GROK_MODELS } },
    ]);
    const registry = harnessRegistry(
      probeHost({ exec, listedModels: listed(['claude-opus-5-5']) }),
    );
    for (const harness of registry) {
      await valueOf(harness.install.installed());
      await valueOf(harness.auth.loginKind());
      await valueOf(harness.models.list());
    }
    const allowed = new Set([
      'claude --version',
      'claude auth status --json',
      'codex --version',
      'codex login status',
      'codex debug models',
      'codex debug models --bundled',
      'opencode --version',
      'opencode auth list --format json',
      'opencode models',
      'grok --version',
      'grok models',
    ]);
    for (const words of wordsOf(exec.calls)) expect(allowed.has(words)).toBe(true);
    expect(wordsOf(exec.calls).filter((words) => words.startsWith('grok'))).toStrictEqual([
      'grok --version',
      'grok models',
      'grok models',
    ]);
  });

  it('[AD-HAR-14] the start arguments, start environment and exit keys match the table (valid)', () => {
    const [claude, codex, opencode, grok] = harnessRegistry(probeHost({ exec: fakeExec([]) }));
    if (
      claude === undefined ||
      codex === undefined ||
      opencode === undefined ||
      grok === undefined
    ) {
      return unreachable('expected four harnesses');
    }
    const claudeInput = {
      model: 'claude-sonnet-5-5',
      slot: 'mbp-worker-1',
      place: { root: '/r', writable: [], confine: true },
    };
    expect(claude.session.startCommand(claudeInput)).toStrictEqual([
      'claude',
      '--model',
      'claude-sonnet-5-5',
      '--permission-mode',
      'bypassPermissions',
      '-n',
      'mbp-worker-1',
      ...bareOf(claude, claudeInput),
    ]);
    const codexInput = {
      model: 'gpt-6-luna',
      slot: 's',
      place: { root: '/r', writable: [], confine: true },
    };
    expect(codex.session.startCommand(codexInput)).toStrictEqual([
      'codex',
      '--no-daemon',
      '-m',
      'gpt-6-luna',
      '-c',
      'model_reasoning_effort=high',
      '-c',
      'check_for_update_on_startup=false',
      ...CODEX_DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
      '-C',
      '/r',
      '-c',
      CODEX_SELECT,
      '-c',
      `${CODEX_OPEN}}`,
      '--ask-for-approval',
      'never',
      ...bareOf(codex, codexInput),
    ]);
    expect(
      opencode.session.startCommand({
        model: 'm',
        slot: 's',
        place: { root: '/r', writable: [], confine: true },
      }),
    ).toStrictEqual(['opencode', '--auto', '--standalone', '/r']);
    expect(opencode.session.startEnv('opencode-go/deepseek-v4.1-flash')).toStrictEqual({
      OPENCODE_CONFIG_CONTENT: '{"model":"opencode-go/deepseek-v4.1-flash"}',
    });
    expect(
      grok.session.startCommand({
        model: 'grok-4.7',
        slot: 's',
        place: { root: '/r', writable: [], confine: true },
      }),
    ).toStrictEqual(['grok', '-m', 'grok-4.7', '--always-approve', '--cwd', '/r', '--no-memory']);
    expect([claude, codex, grok].map((harness) => harness.session.startEnv('m'))).toStrictEqual([
      {},
      {},
      grok.session.bare.env,
    ]);
    expect(claude.session.exitKeys).toStrictEqual([['ctrl+c', 'ctrl+c']]);
    expect(codex.session.exitKeys).toStrictEqual([['ctrl+c', 'ctrl+c']]);
    expect(grok.session.exitKeys).toStrictEqual([['ctrl+c', 'ctrl+c']]);
    expect(opencode.session.exitKeys).toStrictEqual([['ctrl+c']]);
    expect(claude.install.docs).toBe('https://code.claude.com/docs/en/setup');
    expect(grok.install.docs).toBe('https://grok.com/product/build');
    return undefined;
  });

  it('[AD-HAR-14b] with a place, codex confines writes to the writable folders, claude adds the folders, opencode takes the root and grok starts in the root with no sandbox and no folder word, and a path with a space stays one word (valid)', () => {
    const [claude, codex, opencode, grok] = harnessRegistry(probeHost({ exec: fakeExec([]) }));
    if (
      claude === undefined ||
      codex === undefined ||
      opencode === undefined ||
      grok === undefined
    ) {
      return unreachable('expected four harnesses');
    }
    const place = {
      root: '/work/tree a',
      writable: ['/work/tree a', '/work/run', '/main/.git/objects'],
      confine: true,
    };
    const input = { model: 'm', slot: 's', place };
    const folders = [
      '--add-dir',
      '/work/tree a',
      '--add-dir',
      '/work/run',
      '--add-dir',
      '/main/.git/objects',
    ];
    expect(claude.session.startCommand(input)).toStrictEqual([
      'claude',
      '--model',
      'm',
      '--permission-mode',
      'bypassPermissions',
      '-n',
      's',
      ...folders,
      ...bareOf(claude, input),
    ]);
    expect(codex.session.startCommand(input)).toStrictEqual([
      'codex',
      '--no-daemon',
      '-m',
      'm',
      '-c',
      'model_reasoning_effort=high',
      '-c',
      'check_for_update_on_startup=false',
      ...CODEX_DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
      '-C',
      '/work/tree a',
      '-c',
      CODEX_SELECT,
      '-c',
      `${CODEX_OPEN}, filesystem={"/work/tree a"="write", "/work/run"="write", "/main/.git/objects"="write"}}`,
      '--ask-for-approval',
      'never',
      ...bareOf(codex, input),
    ]);
    expect(grok.session.startCommand(input)).toStrictEqual([
      'grok',
      '-m',
      'm',
      '--always-approve',
      '--cwd',
      '/work/tree a',
      '--no-memory',
    ]);
    expect(opencode.session.startCommand(input)).toStrictEqual([
      'opencode',
      '--auto',
      '--standalone',
      '/work/tree a',
    ]);
    expect([claude, codex, opencode, grok].map((harness) => harness.session.sandbox)).toStrictEqual(
      ['none', 'writes-confined', 'none', 'none'],
    );
    expect(codex.session.startCommand(input)).not.toContain(
      '--dangerously-bypass-approvals-and-sandbox',
    );
    return undefined;
  });

  it('[AD-HAR-14c] a relative root is left out and a relative or repeated writable folder is dropped, while the codex sandbox words stay and grok has none (invalid, exceptional)', () => {
    const [claude, codex, opencode, grok] = harnessRegistry(probeHost({ exec: fakeExec([]) }));
    if (
      claude === undefined ||
      codex === undefined ||
      opencode === undefined ||
      grok === undefined
    ) {
      return unreachable('expected four harnesses');
    }
    const place = { root: 'tree', writable: ['run', '/work/run', '/work/run'], confine: true };
    const input = { model: 'm', slot: 's', place };
    const tail = ['--add-dir', '/work/run'];
    const claudeBare = bareOf(claude, input);
    const claudeWords = claude.session.startCommand(input);
    expect(claudeWords.slice(-2 - claudeBare.length, -claudeBare.length)).toStrictEqual(tail);
    expect(claudeWords).not.toContain('run');
    const codexBare = bareOf(codex, input);
    expect(
      codex.session.startCommand(input).slice(-6 - codexBare.length, -codexBare.length),
    ).toStrictEqual([
      '-c',
      CODEX_SELECT,
      '-c',
      `${CODEX_OPEN}, filesystem={"/work/run"="write"}}`,
      '--ask-for-approval',
      'never',
    ]);
    expect(codex.session.startCommand(input)).not.toContain('-C');
    expect(grok.session.startCommand(input)).toStrictEqual([
      'grok',
      '-m',
      'm',
      '--always-approve',
      '--no-memory',
    ]);
    expect(grok.session.startCommand(input)).not.toContain('--cwd');
    expect(opencode.session.startCommand(input)).toStrictEqual([
      'opencode',
      '--auto',
      '--standalone',
    ]);
    expect(
      grok.session.startCommand({
        model: 'm',
        slot: 's',
        place: { root: '/r', writable: [], confine: true },
      }),
    ).toStrictEqual(['grok', '-m', 'm', '--always-approve', '--cwd', '/r', '--no-memory']);
    return undefined;
  });

  it('[AD-HAR-14d] a place with confine false adds no sandbox word and no add-dir word, keeps the root, and codex starts with its words from before the sandbox (valid)', () => {
    const [claude, codex, opencode, grok] = harnessRegistry(probeHost({ exec: fakeExec([]) }));
    if (
      claude === undefined ||
      codex === undefined ||
      opencode === undefined ||
      grok === undefined
    ) {
      return unreachable('expected four harnesses');
    }
    const place = {
      root: '/work/room a',
      writable: ['/work/room a', '/work/run', '/main/.git/objects'],
      confine: false,
    };
    const input = { model: 'm', slot: 's', place };
    expect(claude.session.startCommand(input)).toStrictEqual([
      'claude',
      '--model',
      'm',
      '--permission-mode',
      'bypassPermissions',
      '-n',
      's',
      ...bareOf(claude, input),
    ]);
    expect(codex.session.startCommand(input)).toStrictEqual([
      'codex',
      '--no-daemon',
      '-m',
      'm',
      '-c',
      'model_reasoning_effort=high',
      '-c',
      'check_for_update_on_startup=false',
      ...CODEX_DISABLED_FEATURES.flatMap((feature) => ['--disable', feature]),
      '-C',
      '/work/room a',
      '--dangerously-bypass-approvals-and-sandbox',
      ...bareOf(codex, input),
    ]);
    expect(grok.session.startCommand(input)).toStrictEqual([
      'grok',
      '-m',
      'm',
      '--always-approve',
      '--cwd',
      '/work/room a',
      '--no-memory',
    ]);
    expect(opencode.session.startCommand(input)).toStrictEqual([
      'opencode',
      '--auto',
      '--standalone',
      '/work/room a',
    ]);
    for (const harness of [claude, codex, opencode, grok]) {
      const command = harness.session.startCommand(input);
      for (const word of ['--sandbox', '--add-dir', '--ask-for-approval', '/work/run']) {
        expect(command).not.toContain(word);
      }
    }
    return undefined;
  });
});

describe('harness registry and login: unit tests generated from this BDD description: Given the registry of the harnesses, their key variables and the settings of Claude Code, When a harness is listed, checked or asked for its login, Then a harness with no status report or no model proof is left out with its reasons (AD-HAR-40, AD-HAR-42), the OpenCode key list holds the key lists of the other three (AD-HAR-22), the names and the login fixes are the old words (AD-HAR-23), only OpenCode strips the vendor (AD-HAR-24), and the settings of Claude Code come from the config folder (AD-HAR-25)', () => {
  it('[AD-HAR-15] the registry lists each harness once in the order of its factories; each harness with a status report has a model proof that takes any line, and one with no proof has no proof (valid)', async () => {
    const list = harnessRegistry(
      probeHost({ exec: fakeExec([]), listedModels: listed(['claude-opus-5-5']) }),
    );
    const ids = list.map((harness) => harness.id);
    expect(ids).toStrictEqual(HARNESSES.map((factory) => factory(probeHost()).id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toStrictEqual(expect.arrayContaining(['claude', 'codex', 'opencode', 'grok']));
    expect(
      list.map((harness) => unusableReasons(harness).includes('no-status-report')),
    ).toStrictEqual(list.map((harness) => !harness.session.reportsStatus));
    expect(
      list.map((harness) => harness.models.proof?.line.test('  ▝▜█████▛▘  Sonnet 5.5 · Max')),
    ).toStrictEqual(list.map((harness) => (harness.models.proof === undefined ? undefined : true)));
    expect(list.map((harness) => harness.models.proof?.line.test('   '))).toStrictEqual(
      list.map((harness) => (harness.models.proof === undefined ? undefined : false)),
    );
    expect(harnessOf(list, 'grok')?.install.binary).toBe('grok');
    expect(harnessOf([], 'grok')).toBeUndefined();
    const claude = harnessOf(list, 'claude');
    if (claude === undefined) return unreachable('expected claude');
    expect(await valueOf(claude.models.list())).toStrictEqual(['claude-opus-5-5']);
    return undefined;
  });

  it('[AD-HAR-40] opencode is left out at the start with a WARN line that names its three reasons (invalid)', async () => {
    const opencode = opencodeHarness(probeHost({ exec: fakeExec(versionRules()) }));
    const checked = await valueOf(
      harnessChecks({
        harnesses: [opencode],
        policy: undefined,
        coreDouble: false,
        hostName: 'herdr-core',
        dryRun: false,
        env: {},
      }),
    );
    const usable = checked.lines.find((line) => line.name === 'opencode is usable');
    expect(usable?.level).toBe('WARN');
    expect(usable?.detail).toBe(
      'opencode is not usable yet: no-model-proof, no-status-report, no-token-report; left out',
    );
    expect(checked.usable).toStrictEqual([]);
  });

  it('[AD-HAR-41] with the core double a harness that lacks only the status report is kept, and without it is left out (valid)', async () => {
    const lacking = fakeHarness('claude', { verified: false, modelProof: /\S/u });
    const input = {
      harnesses: [lacking],
      policy: undefined,
      hostName: 'herdr-core',
      dryRun: false,
      env: {},
    };
    const double = await valueOf(harnessChecks({ ...input, coreDouble: true }));
    expect(double.lines.some((line) => line.name === 'claude is usable')).toBe(false);
    expect(double.lines.find((line) => line.id === '8b')?.level).toBe('OK');
    const real = await valueOf(harnessChecks({ ...input, coreDouble: false }));
    expect(real.lines.find((line) => line.id === '8b')?.level).toBe('WARN');
  });

  it('[AD-HAR-42] a harness with a status report but no model proof is left out with its one reason (invalid)', async () => {
    const base = fakeHarness('claude', { modelProof: /\S/u });
    const noProof = { ...base, models: { ...base.models, proof: undefined } };
    const checked = await valueOf(
      harnessChecks({
        harnesses: [noProof],
        policy: undefined,
        coreDouble: false,
        hostName: 'herdr-core',
        dryRun: false,
        env: {},
      }),
    );
    expect(checked.lines.find((line) => line.name === 'claude is usable')?.detail).toBe(
      'claude is not usable yet: no-model-proof; left out',
    );
  });

  it('[AD-HAR-16] keyVariablesSet names ANTHROPIC_API_KEY for claude and opencode, ignores an empty value, and holds no value (invalid)', () => {
    const list = harnessRegistry(probeHost({ exec: fakeExec([]) }));
    const hits = keyVariablesSet(list, {
      ANTHROPIC_API_KEY: 'sk-secret-value',
      OPENAI_API_KEY: '   ',
      XAI_API_KEY: '',
      DEEPSEEK_API_KEY: 'x',
    });
    expect(hits).toStrictEqual([
      { name: 'ANTHROPIC_API_KEY', harnesses: ['claude', 'opencode'] },
      { name: 'DEEPSEEK_API_KEY', harnesses: ['opencode'] },
    ]);
    expect(JSON.stringify(hits)).not.toContain('sk-secret-value');
  });

  it('[AD-HAR-17] a harness command that never ends is cut, and the port gives undefined, unknown or [] (exceptional)', async () => {
    const exec = fakeExec(
      FAKE_HARNESS_IDS.flatMap((kind) => [{ match: [kind], error: 'timeout' as const }]),
    );
    const list = harnessRegistry(probeHost({ exec }));
    for (const harness of list) {
      expect(await valueOf(harness.install.installed())).toBeUndefined();
      expect(await valueOf(harness.auth.loginKind())).toBe('unknown');
      const models = harness.id === 'claude' ? [] : await valueOf(harness.models.list());
      expect(models).toStrictEqual([]);
    }
  });

  it('[AD-HAR-18] plainText removes colour codes and carriage returns (valid)', () => {
    expect(plainText('\u001B[32mOK\u001B[0m\r\n')).toBe('OK\n');
  });

  it('[AD-HAR-19] a subscription login with an apiKeyHelper or an API key in the settings of Claude Code is an api-key login (invalid)', async () => {
    const login = async (settings: string | undefined) => {
      const exec = fakeExec([
        { match: ['claude', 'auth', 'status', '--json'], output: { stdout: CLAUDE_STATUS } },
      ]);
      const harness = claudeHarness(
        probeHost({ exec, readText: () => async () => Promise.resolve(ok(settings)) }),
      );
      return valueOf(harness.auth.loginKind());
    };
    expect(await login(JSON.stringify({ apiKeyHelper: '/bin/echo key' }))).toBe('api-key');
    expect(await login(JSON.stringify({ env: { ANTHROPIC_API_KEY: 'k' } }))).toBe('api-key');
    expect(await login(JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: 'k' } }))).toBe('api-key');
    expect(await login(JSON.stringify({ env: { CLAUDE_CODE_USE_BEDROCK: '1' } }))).toBe('api-key');
  });

  it('[AD-HAR-20] settings with no key, an empty key, no file, other values and a file that is no JSON object (valid, exceptional)', async () => {
    const login = async (settings: string | undefined) => {
      const exec = fakeExec([
        { match: ['claude', 'auth', 'status', '--json'], output: { stdout: CLAUDE_STATUS } },
      ]);
      const harness = claudeHarness(
        probeHost({ exec, readText: () => async () => Promise.resolve(ok(settings)) }),
      );
      return valueOf(harness.auth.loginKind());
    };
    expect(await login(undefined)).toBe('subscription');
    expect(await login(JSON.stringify({ model: 'opus', env: { FOO: 'bar' } }))).toBe(
      'subscription',
    );
    expect(await login(JSON.stringify({ apiKeyHelper: '', env: { ANTHROPIC_API_KEY: '' } }))).toBe(
      'subscription',
    );
    expect(await login('not json')).toBe('unknown');
    expect(await login('[1]')).toBe('unknown');
  });

  it('[AD-HAR-21] a settings file that cannot be read is unknown and a logged-out Claude stays none (exceptional)', async () => {
    const exec = fakeExec([
      { match: ['claude', 'auth', 'status', '--json'], output: { stdout: CLAUDE_STATUS } },
    ]);
    const unreadable = claudeHarness(
      probeHost({
        exec,
        readText: () => async () =>
          Promise.resolve(err(new StateError({ message: 'denied', file: '/x', problems: [] }))),
      }),
    );
    expect(await valueOf(unreadable.auth.loginKind())).toBe('unknown');
    const out = fakeExec([
      {
        match: ['claude', 'auth', 'status', '--json'],
        output: { stdout: JSON.stringify({ loggedIn: false }) },
      },
    ]);
    const none = claudeHarness(
      probeHost({
        exec: out,
        readText: () => async () => Promise.resolve(ok('{"apiKeyHelper":"x"}')),
      }),
    );
    expect(await valueOf(none.auth.loginKind())).toBe('none');
  });

  it('[AD-HAR-22] the OpenCode key variables hold each key variable of Claude Code, Codex and Grok and its own six, once each (valid)', () => {
    const [claude, codex, opencode, grok] = harnessRegistry(probeHost());
    if (
      claude === undefined ||
      codex === undefined ||
      opencode === undefined ||
      grok === undefined
    ) {
      return unreachable('expected four harnesses');
    }
    const own = [
      'OPENROUTER_API_KEY',
      'DEEPSEEK_API_KEY',
      'ZAI_API_KEY',
      'ZHIPU_API_KEY',
      'GEMINI_API_KEY',
      'GOOGLE_API_KEY',
    ];
    const keys = opencode.auth.keyVariables;
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toStrictEqual([
      ...claude.auth.keyVariables,
      ...codex.auth.keyVariables,
      ...grok.auth.keyVariables,
      ...own,
    ]);
    return undefined;
  });

  it('[AD-HAR-23] the display name and the login fix of each harness equal the words that the preflight printed before the plugins (valid)', () => {
    const list = harnessRegistry(probeHost());
    expect(
      list.map((harness) => [harness.id, harness.displayName, harness.auth.loginFix]),
    ).toStrictEqual([
      ['claude', 'Claude Code', 'claude auth login'],
      ['codex', 'Codex', 'codex login'],
      ['opencode', 'OpenCode', 'opencode auth login'],
      ['grok', 'Grok', 'grok login'],
    ]);
  });

  it('[AD-HAR-24] the OpenCode normalizer drops the text up to the first slash and the other harnesses keep the model as it is (valid, invalid)', () => {
    const list = harnessRegistry(probeHost());
    const [claude, codex, opencode, grok] = list;
    if (
      claude === undefined ||
      codex === undefined ||
      opencode === undefined ||
      grok === undefined
    ) {
      return unreachable('expected four harnesses');
    }
    expect(opencode.models.normalize('opencode-go/glm-5')).toBe('glm-5');
    expect(opencode.models.normalize('a/b/c')).toBe('b/c');
    expect(opencode.models.normalize('glm-5')).toBe('glm-5');
    expect(
      [claude, codex, grok].map((harness) => harness.models.normalize('opencode-go/glm-5')),
    ).toStrictEqual(['opencode-go/glm-5', 'opencode-go/glm-5', 'opencode-go/glm-5']);
    return undefined;
  });

  it('[AD-HAR-25] the settings of Claude Code are read from CLAUDE_CONFIG_DIR when it is set and from the .claude folder of the home when it is blank or unset (valid, exceptional)', async () => {
    const paths: string[] = [];
    const exec = fakeExec([
      { match: ['claude', 'auth', 'status', '--json'], output: { stdout: CLAUDE_STATUS } },
    ]);
    const login = async (env: Readonly<Record<string, string>>) => {
      const harness = claudeHarness(
        probeHost({
          exec,
          env,
          userHome: '/home/octo',
          readText: (file) => {
            paths.push(file);
            return async () => Promise.resolve(ok(undefined));
          },
        }),
      );
      return valueOf(harness.auth.loginKind());
    };
    expect(await login({ CLAUDE_CONFIG_DIR: ' /work/claude ' })).toBe('subscription');
    expect(await login({ CLAUDE_CONFIG_DIR: '   ' })).toBe('subscription');
    expect(await login({})).toBe('subscription');
    expect(paths).toStrictEqual([
      '/work/claude/settings.json',
      '/home/octo/.claude/settings.json',
      '/home/octo/.claude/settings.json',
    ]);
  });
});

it('restricts workflow sessions while preserving separate job launches', () => {
  const [claude, codex, opencode, grok] = harnessRegistry(probeHost({ exec: fakeExec([]) }));
  if (!claude || !codex || !opencode || !grok) return unreachable('expected four harnesses');
  const input = {
    model: 'm',
    slot: 's',
    place: {
      root: '/reply',
      writable: ['/reply'],
      readOnly: ['/repo'],
      confine: true,
      textReply: true,
    },
  };
  for (const h of [claude, grok]) {
    const argv = h.session.startCommand(input);
    expect(argv).toContain('Read,Glob,Grep,Write,Edit');
    expect(argv).not.toContain('bypassPermissions');
    expect(argv).not.toContain('--always-approve');
  }
  const claudeWords = claude.session.startCommand(input);
  expect(claudeWords[claudeWords.indexOf('--setting-sources') + 1]).toBe('user');
  const codeWords = claude.session.startCommand({
    ...input,
    place: { ...input.place, textReply: false },
  });
  expect(codeWords[codeWords.indexOf('--setting-sources') + 1]).toBe('user,project');
  const words = codex.session.startCommand(input).join(' ');
  expect(words).toContain('network={enabled=false}');
  expect(words).toContain('"/repo"="read"');
  expect(words).not.toContain('bypass');
  expect(opencode.session.startEnv('m', true)['OPENCODE_CONFIG_CONTENT']).toContain(
    '"action":"shell","resource":"*","effect":"deny"',
  );
});
