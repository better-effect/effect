import { cwd } from 'node:process';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { installedVersion, keyVariablesSet } from '@better-effect/zf-harness-contract';
import type { HarnessPlugin } from '@better-effect/zf-harness-contract';
import { homeOf } from '@better-effect/zf-model';
import type { DirectorConfig, Flags, LoginKind } from '@better-effect/zf-model';
import { lookProfile } from '@better-effect/zf-otel-setup';
import { DEFAULT_SESSION_HOST } from '@better-effect/zf-registry';
import { ghLogin, httpCallOf } from '@better-effect/zf-tracker-github';
import { coreChain } from './check-core-gh.ts';
import { SHORT_LIMIT } from './check-line.ts';
import { commandOf } from './cli.ts';
import { programLookup } from './cli-harnesses.ts';
import type { HarnessSource } from './cli-harnesses.ts';
import type { Inspection } from './machine-flow.ts';
import { hostInputOf } from './main-wiring.ts';
import { toolPresent } from './tool-install.ts';
import type { Tool } from './tool-names.ts';

export interface MachineSource extends HarnessSource {
  readonly flags: Flags;
  readonly ghExec: HarnessSource['exec'];
  readonly github: DirectorConfig['github'];
  readonly plugins: () => readonly HarnessPlugin[];
}

export function loginCommand(source: MachineSource, tool: Tool): readonly string[] {
  if (tool === 'gh') return ['gh', 'auth', 'login', '--hostname', githubHost(source)];
  const plugin = source.plugins().find((item) => item.id === tool);
  return plugin?.session.profile?.login ?? plugin?.auth.loginFix.split(' ') ?? [];
}

function ready(detail: string): Inspection {
  return { kind: 'ready', detail };
}
function failed(detail: string): Inspection {
  return { kind: 'error', detail };
}
function login(source: MachineSource, tool: Tool): Inspection {
  return { kind: 'login', detail: loginCommand(source, tool).join(' ') };
}

function configured(source: MachineSource): boolean {
  return (
    source.github?.tokenEnv !== undefined ||
    ['GH_TOKEN', 'GITHUB_TOKEN'].some((name) => (source.env[name] ?? '').trim() !== '')
  );
}
function githubHost(source: MachineSource): string {
  return source.github?.host ?? 'github.com';
}

function github(source: MachineSource): Op<Inspection> {
  return op('machine-github')(async (ctx) => {
    const { ghExec: exec, userHome, github: config } = source;
    const identity = ghLogin({
      env: source.env,
      exec,
      forget: () => {},
      app: { home: userHome, call: httpCallOf(), repositories: () => [cwd()] },
    });
    identity.use(config);
    if (identity.rotates()) return ready('GitHub App configured · verified by director');
    const status = await ctx.use(
      settle(
        identity.asUser(exec)({
          command: 'gh',
          args: ['auth', 'status', '--hostname', githubHost(source)],
          timeout: SHORT_LIMIT.ms,
        }),
      ),
    );
    if (status.kind === 'ok' && status.value.code === 0) return ready('signed in');
    if (configured(source)) return failed('check configured GitHub credentials');
    if (
      status.kind === 'ok' &&
      /not logged|invalid|failed to log in/iu.test(status.value.stderr + status.value.stdout)
    )
      return login(source, 'gh');
    if (identity.named() && status.kind === 'failure') return login(source, 'gh');
    return failed('could not verify GitHub sign-in. Retry gh auth status');
  });
}

function loginState(
  source: MachineSource,
  tool: Tool,
  version: string,
  kind: LoginKind,
): Inspection {
  if (kind === 'subscription') return ready(`${version} · signed in`);
  if (kind === 'api-key') return failed('subscription required');
  if (kind === 'unknown' && tool !== 'grok')
    return failed('could not verify sign-in. Retry the provider status command');
  return login(source, tool);
}
function harness(source: MachineSource, tool: Tool, auth: boolean): Op<Inspection> {
  return op('machine-harness')(async (ctx) => {
    const plugin = source.plugins().find((item) => item.id === tool);
    if (!plugin) return failed('unregistered harness');
    const version = await ctx.use(plugin.install.installed());
    if (version === undefined) return failed('version check failed');
    if (!auth) return ready(version);
    const keys = keyVariablesSet([plugin], source.env);
    if (keys.length > 0) return failed(`unset ${keys.map((hit) => hit.name).join(', ')}`);
    const { profile, profileHome } = plugin.session;
    if (profile && profileHome !== undefined) {
      const check = await ctx.use(settle(lookProfile({ folder: profileHome, profile })));
      if (check.kind !== 'ok') return failed('check profile folder permissions');
    }
    const kind = await ctx.use(plugin.auth.loginKind());
    return loginState(source, tool, version, kind);
  });
}

function coreProbe(source: MachineSource): Op<Inspection> {
  return op('machine-core')(async (ctx) => {
    const host = DEFAULT_SESSION_HOST;
    const { command, double } = commandOf(source.flags, source.env, host);
    if (!double && !(await ctx.use(toolPresent('hc')))) return { kind: 'missing' } as const;
    const { exec } = source;
    const core = host.connect(
      hostInputOf(
        { command, exec, harnessOf: programLookup(source.plugins()) },
        homeOf(source.env, source.userHome),
      ),
    );
    const checked = await ctx.use(coreChain({ core, host }, false, SHORT_LIMIT));
    return checked.value !== undefined && !checked.lines.some((line) => line.level === 'FAIL')
      ? ready(checked.value)
      : failed('hc check failed. Run pnpm contribute --check-core');
  });
}
export function inspectTool(source: MachineSource, tool: Tool, auth: boolean): Op<Inspection> {
  return op('machine-probe')(async (ctx) => {
    if (tool === 'hc') return ctx.use(coreProbe(source));
    if (!(await ctx.use(toolPresent(tool)))) return { kind: 'missing' } as const;
    if (tool === 'herdr') return ready('desktop installed');
    const { exec } = source;

    if (tool !== 'git' && tool !== 'gh') return ctx.use(harness(source, tool, auth));
    const version = await ctx.use(installedVersion(exec, tool));
    if (version === undefined) return failed('version check failed');
    if (tool === 'gh' && auth) return ctx.use(github(source));
    return ready(version);
  });
}
