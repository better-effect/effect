import path from 'node:path';
import { execPath, pid } from 'node:process';
import { fileURLToPath } from 'node:url';
import { CLAUDE_BINARY, claudeRemoteCommand } from '@better-effect/zf-harness-claude';
import { makeDirectory } from '@better-effect/tools-io';
import { execOf, readTextFile, writeAtomicFile } from '@better-effect/zf-host-node';
import { DEFAULT_SESSION_HOST } from '@better-effect/zf-registry';
import type { Outcome } from './model/types.ts';
import { done, failed } from './model/types.ts';
import type { CommandInput } from './command-setup.ts';
import type { LocalConfig } from './model/local-config.ts';
import {
  FILES,
  READY_WAIT_MS,
  TRUST_TRIES,
  TRUST_WAIT_MS,
  TERMINAL_NAME,
  WHERE_LABEL,
  CLOSE_STEP_MS,
  CLOSE_TRIES,
  TOOL_SERVER,
  READ_TOOLS,
  WRITE_TOOLS,
} from './config.ts';
import { launchLine, shellKindOf } from '@better-effect/zf-sessions';
import {
  allowedTools,
  hookSettingsOf,
  isSession,
  isToken,
  mcpConfigOf,
  startScript,
  trustKeys,
} from './model/session-files.ts';
import { stepOf } from './model/guide.ts';

export type SessionHost = ReturnType<typeof DEFAULT_SESSION_HOST.connect>;
const DEFAULT_SHELL = '/bin/sh';

export async function githubSecret(
  home: string,
  fromLogin: () => Promise<Outcome<string>>,
): Promise<Outcome<string>> {
  const text = await readTextFile(path.join(home, FILES.githubToken))({});
  if (text.kind !== 'ok') return text;
  const kept = (text.value ?? '').trim();
  if (isToken(kept)) return done(kept);
  const signed = await fromLogin();
  if (signed.kind !== 'ok') return signed;
  return isToken(signed.value.trim())
    ? done(signed.value.trim())
    : failed('gh gave no GitHub token: run gh auth login, then run again');
}

export interface StartLines {
  readonly fresh: readonly string[];
  readonly resumed: readonly string[] | undefined;
}

async function scriptOf(
  home: string,
  name: string,
  command: readonly string[],
): Promise<Outcome<readonly string[]>> {
  const script = path.join(home, name);
  const body = startScript(launchLine(command, path.join(home, FILES.desk), 'posix'));
  const wrote = await writeAtomicFile(script, body, pid)({});
  return wrote.kind === 'ok' ? done(['/bin/sh', script]) : wrote;
}

async function sessionFiles(
  home: string,
  config: LocalConfig,
  secret: string,
  asyncTool: boolean,
): Promise<Outcome<{ readonly mcp: string; readonly settings: string }>> {
  const hook = fileURLToPath(new URL('hook-main.ts', import.meta.url));
  const hookLine = launchLine(
    [execPath, '--conditions=@better-effect/source', hook, path.join(home, FILES.spool)],
    path.dirname(hook),
    'posix',
  );
  const mcp = path.join(home, FILES.mcpConfig);
  const settings = path.join(home, FILES.hookSettings);
  const folders = [FILES.desk, FILES.spool].map((name) => makeDirectory(path.join(home, name)));
  const failedFolder = folders.find((made) => made.kind !== 'ok');
  if (failedFolder !== undefined) return failedFolder;
  const wroteServers = await writeAtomicFile(mcp, mcpConfigOf(config.githubMcp, secret), pid)({});
  if (wroteServers.kind !== 'ok') return wroteServers;
  const wroteHook = await writeAtomicFile(settings, hookSettingsOf(hookLine, asyncTool), pid)({});
  return wroteHook.kind === 'ok' ? done({ mcp, settings }) : wroteHook;
}

export async function startCommand(
  home: string,
  config: LocalConfig,
  fromLogin: () => Promise<Outcome<string>>,
  resume: string | undefined,
  asyncTool: boolean,
): Promise<Outcome<StartLines>> {
  const token = await githubSecret(home, fromLogin);
  if (token.kind !== 'ok') return token;
  const files = await sessionFiles(home, config, token.value, asyncTool);
  if (files.kind !== 'ok') return files;
  const profile = {
    model: config.model,
    mcpConfig: files.value.mcp,
    settings: files.value.settings,
    allowedTools: allowedTools(TOOL_SERVER, [...READ_TOOLS, ...WRITE_TOOLS]),
  };
  const start = claudeRemoteCommand(profile);
  if (start.kind !== 'ok') return failed(`the start profile has no ${start.missing}`);
  const fresh = await scriptOf(home, FILES.start, start.command);
  if (fresh.kind !== 'ok') return fresh;
  const again = resume === undefined ? undefined : claudeRemoteCommand({ ...profile, resume });
  if (again?.kind !== 'ok') return done({ fresh: fresh.value, resumed: undefined });
  const resumed = await scriptOf(home, FILES.resume, again.command);
  return resumed.kind === 'ok' ? done({ fresh: fresh.value, resumed: resumed.value }) : resumed;
}

async function acceptTrust(host: SessionHost, input: CommandInput): Promise<void> {
  for (let tries = 0; tries < TRUST_TRIES; tries += 1) {
    const screen = await host.read(TERMINAL_NAME)({});
    const keys = screen.kind === 'ok' ? trustKeys(screen.value) : undefined;
    if (keys !== undefined) {
      await host.keys(TERMINAL_NAME, [...keys])({});
      return;
    }
    await input.sleep(TRUST_WAIT_MS);
  }
}

function wordOf(value: string | undefined): string | undefined {
  const word = (value ?? '').trim();
  return word === '' ? undefined : word;
}

async function spaceOf(host: SessionHost, input: CommandInput): Promise<string | undefined> {
  const { variables } = DEFAULT_SESSION_HOST;
  const named = wordOf(input.env[variables.placement]);
  if (named !== undefined) return named;
  const terminal = wordOf(input.env[variables.terminal]);
  const read = terminal === undefined ? undefined : await host.placementOf(terminal)({});
  const own = read?.kind === 'ok' ? wordOf(read.value) : undefined;
  if (own !== undefined) return own;
  const listed = await host.terminals()({});
  if (listed.kind !== 'ok') return undefined;
  return listed.value
    .filter((row) => row.ended === undefined && row.name !== TERMINAL_NAME)
    .flatMap((row) => wordOf(row.placement) ?? [])
    .at(0);
}

async function shown(
  host: SessionHost,
  input: CommandInput,
  exists: boolean,
): Promise<string | undefined> {
  const space = await spaceOf(host, input);
  if (space === undefined) {
    for (const line of stepOf('window').slice(1)) input.print(line);
    return undefined;
  }
  if (exists) await host.place(TERMINAL_NAME, space)({});
  return space;
}

export type SessionProbe = Pick<SessionHost, 'foreground'>;

async function inSessionImpl(host: SessionProbe, home: string): Promise<boolean> {
  const foreground = await host.foreground(TERMINAL_NAME)({});
  const scripts = [FILES.start, FILES.resume].map((name) => path.join(home, name));
  return (
    foreground.kind === 'ok' &&
    scripts.some((script) => isSession(foreground.value, CLAUDE_BINARY, script))
  );
}

export async function inSession(host: SessionProbe, home: string): Promise<boolean> {
  return inSessionImpl(host, home);
}

export async function closeSession(
  host: Pick<SessionHost, 'foreground' | 'keys' | 'send'>,
  home: string,
  wait: (ms: number) => Promise<void>,
  leave: boolean,
): Promise<boolean> {
  for (let tries = 0; tries < CLOSE_TRIES && (await inSessionImpl(host, home)); tries += 1) {
    await host.keys(TERMINAL_NAME, ['ctrl+c', 'ctrl+c'])({});
    await wait(CLOSE_STEP_MS);
  }
  if (await inSessionImpl(host, home)) return false;
  if (leave) await host.send(TERMINAL_NAME, 'exit')({});
  return true;
}

async function launched(
  host: SessionHost,
  input: CommandInput,
  command: readonly string[],
): Promise<Outcome<void>> {
  const desk = path.join(input.home, FILES.desk);
  const shell = input.env['SHELL'] ?? DEFAULT_SHELL;
  const started = await host.send(
    TERMINAL_NAME,
    launchLine(command, desk, shellKindOf(shell) ?? 'posix'),
  )({});
  if (started.kind !== 'ok') return started;
  await acceptTrust(host, input);
  await input.sleep(READY_WAIT_MS);
  return done(undefined);
}

async function deskTerminal(host: SessionHost, input: CommandInput): Promise<Outcome<void>> {
  const terminals = await host.terminals()({});
  if (terminals.kind !== 'ok') return terminals;
  const exists = terminals.value.some(
    (terminal) => terminal.name === TERMINAL_NAME && terminal.ended === undefined,
  );
  const placement = await shown(host, input, exists);
  if (exists) {
    const closed = await closeSession(host, input.home, input.sleep, false);
    return closed
      ? done(undefined)
      : failed(
          'the old session in the desk terminal did not stop: close that terminal, then run again',
        );
  }
  const opened = await host.open({
    name: TERMINAL_NAME,
    cwd: path.join(input.home, FILES.desk),
    shell: input.env['SHELL'] ?? DEFAULT_SHELL,
    where: WHERE_LABEL,
    placement,
  })({});
  return opened.kind === 'ok' ? done(undefined) : opened;
}

export async function ensureSession(
  host: SessionHost,
  input: CommandInput,
  lines: StartLines,
): Promise<Outcome<boolean>> {
  const terminal = await deskTerminal(host, input);
  if (terminal.kind !== 'ok') return terminal;
  input.print('The Claude session starts. The bridge waits until its GitHub tools are ready.');
  if (lines.resumed !== undefined) {
    const again = await launched(host, input, lines.resumed);
    if (again.kind !== 'ok') return again;
    if (await inSessionImpl(host, input.home)) return done(true);
    input.print('The last conversation could not be continued. A new one starts.');
  }
  const fresh = await launched(host, input, lines.fresh);
  return fresh.kind === 'ok' ? done(false) : fresh;
}
