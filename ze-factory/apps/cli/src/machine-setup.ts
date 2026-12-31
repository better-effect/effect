import { homedir } from 'node:os';
import path from 'node:path';
import { cwd, env, platform, stdin, stdout } from 'node:process';
import { mapError } from '@better-effect/core';
import { op, panic, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { onAborted } from '@better-effect/kernel/internal';
import { profileEnvOf } from '@better-effect/zf-harness-contract';
import { execOf, spawnProcess, terminalPrompter } from '@better-effect/zf-host-node';
import { withoutDenied } from '@better-effect/zf-model';
import type { Environment, Flags } from '@better-effect/zf-model';
import { openProfile } from '@better-effect/zf-otel-setup';
import { HARNESSES } from '@better-effect/zf-registry';
import { deniedOfFactories, pluginsOf } from './cli-harnesses.ts';
import { readConfig } from './cli-modes.ts';
import type { ContributeExit } from './exit-report.ts';
import { guideMachine } from './machine-flow.ts';
import type { Selection } from './machine-flow.ts';
import { inspectTool, loginCommand } from './machine-probes.ts';
import type { MachineSource } from './machine-probes.ts';
import type { MainRuntime } from './main-runtime.ts';
import { toExit } from './main-wiring.ts';
import { profiledFactories, savedHarnesses, startFactories } from './profiles.ts';
import { installPlan } from './tool-install.ts';
import { TOOLS } from './tool-names.ts';
import type { Tool } from './tool-names.ts';

function question(line: string): Op<string | undefined> {
  return op('machine-question')(async (ctx) => {
    const prompter = terminalPrompter({ input: stdin, output: stdout });
    try {
      const answer = await ctx.use(settle(prompter.ask(line)));
      return answer.kind === 'ok' ? answer.value : undefined;
    } finally {
      prompter.close();
    }
  });
}

function runInteractive([program, ...args]: readonly string[], base: Environment): Op<boolean> {
  return op('machine-interactive')(async (ctx) => {
    if (program === undefined) return false;
    const clean = Object.fromEntries(
      Object.entries(base).filter((entry): entry is [string, string] => entry[1] !== undefined),
    );
    const launched = spawnProcess({ entry: [program], args, env: clean });
    if (launched.kind !== 'ok') return false;
    const detach = onAborted(ctx.signal, () => launched.value.term());
    try {
      return (await launched.value.done).code === 0;
    } finally {
      detach();
    }
  });
}

function signIn(source: MachineSource, tool: Tool, base: Environment): Op<boolean> {
  return op('machine-login')(async (ctx) => {
    const session = source.plugins().find((item) => item.id === tool)?.session;
    const profile = session?.profile;
    const folder = session?.profileHome;
    const command = loginCommand(source, tool);
    if (!profile || folder === undefined) return ctx.use(runInteractive(command, base));
    const opened = await ctx.use(settle(openProfile({ folder, profile })));
    if (opened.kind !== 'ok') return false;
    return ctx.use(runInteractive(command, { ...base, ...profileEnvOf(profile, folder) }));
  });
}

function includeVendorPath(): void {
  const folders = (env['PATH'] ?? '').split(path.delimiter);
  const local = env['LOCALAPPDATA'];
  if (platform === 'win32' && local === undefined) return;
  const extra =
    platform === 'win32'
      ? ['herdr-core', 'herdr-app'].map((name) => path.join(local ?? '', 'Programs', name))
      : [path.join(homedir(), '.local', 'bin')];
  env['PATH'] = [...folders, ...extra.filter((folder) => !folders.includes(folder))].join(
    path.delimiter,
  );
}

function cleanEnvironment(github: MachineSource['github']): Environment {
  const { denied, plugins } = deniedOfFactories();
  const names = [
    ...denied.names,
    ...plugins.flatMap((plugin) => plugin.auth.keyVariables),
    'GH_TOKEN',
    'GITHUB_TOKEN',
    github?.tokenEnv ?? '',
    github?.app?.privateKeyEnv ?? '',
  ];
  return withoutDenied(env, { names, prefixes: denied.prefixes });
}

interface Request extends Pick<Selection, 'mode' | 'targets'> {
  readonly flags: Flags;
}

export function machineSetup(request: Request, runtime: MainRuntime): Op<number, ContributeExit> {
  return op<{ errors: ContributeExit }>('machine-setup')(async (ctx) => {
    const { flags } = request;
    includeVendorPath();
    const files = runtime.ownFiles;
    const config = await ctx.use(mapError(readConfig(flags, { cwd: cwd(), files }), toExit));
    const place = { env, userHome: homedir() };
    const selected = startFactories(config, { ...place, harnesses: HARNESSES }, true);
    if (selected.kind === 'failure') return ctx.fail(toExit(selected.error));
    if (selected.kind === 'defect') return panic(selected.defect);
    const { ids } = deniedOfFactories(selected.value, place);
    const harnesses = TOOLS.filter((tool) => ids.some((id) => id === tool));
    const used = flags.setup ? [] : await ctx.use(mapError(savedHarnesses({ files }), toExit));
    const saved = harnesses.filter((id) => used.some((item) => item === id));
    const { github } = config;
    const clean = cleanEnvironment(github);
    const host = { ...place, readText: files.readText, exec: execOf(clean) };
    const source: MachineSource = {
      ...host,
      ghExec: execOf({ ...clean, GH_TOKEN: env['GH_TOKEN'], GITHUB_TOKEN: env['GITHUB_TOKEN'] }),
      flags,
      github,
      plugins: () => {
        const factories = profiledFactories(
          HARNESSES,
          config.profiles?.harnesses ?? [],
          place,
          true,
        );
        return factories.kind === 'ok' ? pluginsOf(host, [], factories.value) : [];
      },
    };
    return ctx.use(
      guideMachine(
        { ...request, harnesses, saved },
        {
          interactive: stdin.isTTY && stdout.isTTY,
          out: runtime.terminal.out,
          ask: question,
          inspect: (tool, auth) => inspectTool(source, tool, auth),
          plan: (tool, mode) => installPlan(tool, mode, host.exec),
          execute: (command) => runInteractive(command, clean),
          signIn: (tool) => signIn(source, tool, clean),
        },
      ),
    );
  });
}
