import { randomUUID, randomInt, createHash } from 'node:crypto';
import { op, settle } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import type { ComparisonPort } from '@better-effect/zf-job-contract';
import { attempt, StateError } from '@better-effect/zf-model';
import type { Exec } from '@better-effect/zf-ports';
export interface OfflineConfig {
  readonly author: string;
  readonly evaluator: string;
  readonly socket: string;
}
type JudgeInput = Parameters<ComparisonPort['evaluate']>[0];
interface Engine {
  readonly revision: string;
  readonly flip: () => boolean;
  readonly judge: (exec: Exec, input: JudgeInput) => ReturnType<ComparisonPort['evaluate']>;
  readonly author: (exec: Exec, snapshot: string, input: string) => Op<string, StateError>;
}
function valid(value: string): boolean {
  return /^sha256:[a-f0-9]{64}$/u.test(value);
}
function host(config: OfflineConfig): string {
  return `--host=unix://${config.socket}`;
}
export function isolatedArgs(
  config: OfflineConfig,
  role: 'worker' | 'judge',
  name: string,
  snapshot?: string,
): readonly string[] {
  return [
    host(config),
    'run',
    '--rm',
    '--name',
    name,
    '--pull=never',
    '--network=none',
    '--read-only',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user=65534:65534',
    '--tmpfs=/tmp:rw,nosuid,nodev,mode=1777',
    '--workdir=/tmp',
    '--interactive',
    ...(role === 'worker' && snapshot !== undefined
      ? ['--mount', `type=bind,src=${snapshot},dst=/snapshot.tar,readonly`]
      : []),
    role === 'worker' ? config.author : config.evaluator,
    role,
  ];
}
export function offlineFault(message: string, file: string): StateError {
  return new StateError({ message, file, problems: [message] });
}
async function release(exec: Exec, config: OfflineConfig, name: string): Promise<boolean> {
  const removed = await settle(
    exec({
      command: 'docker',
      args: [host(config), 'rm', '--force', name],
      ownEnv: {},
      timeout: 30000,
    }),
  )({});
  if (removed.kind !== 'ok' || removed.value.kind !== 'ok') return false;
  const { code, stderr } = removed.value.value;
  return code === 0 || stderr.includes(`No such container: ${name}`);
}
function launch(
  exec: Exec,
  config: OfflineConfig,
  role: 'worker' | 'judge',
  stdin: string,
  snapshot?: string,
): Op<string, StateError> {
  return op<{ errors: StateError }>('offline-container')(async (ctx) => {
    const name = `zf-comparison-${randomUUID()}`;
    const command = 'docker';
    const ownEnv = {};
    const args = isolatedArgs(config, role, name, snapshot);
    let released = false;
    let answer: string | undefined;
    try {
      const read = await ctx.use(
        attempt(exec({ command, args, stdin, ownEnv, timeout: 600000, abort: ctx.signal })),
      );
      if (read.kind === 'ok' && read.value.code === 0) answer = read.value.stdout.trim();
    } finally {
      released = await release(exec, config, name);
    }
    if (!released) return ctx.fail(offlineFault('Offline container cleanup failed', name));
    if (answer === undefined || answer === '')
      return ctx.fail(offlineFault('Offline execution unavailable', name));
    return answer;
  });
}
function judge(
  config: OfflineConfig,
  exec: Exec,
  input: JudgeInput,
): ReturnType<ComparisonPort['evaluate']> {
  return op<{ errors: StateError }>('judge-offline')(async (ctx) => {
    const text = await ctx.use(launch(exec, config, 'judge', JSON.stringify(input)));
    const match =
      /^Winner: (first|second|tie|uncertain)\r?\nFirst: (\S.*)\r?\nSecond: (\S.*)\r?\nReason: (\S.*)$/u.exec(
        text,
      );
    const [, winner, first, second, reason] = match ?? [];
    if (
      (winner !== 'first' && winner !== 'second' && winner !== 'tie' && winner !== 'uncertain') ||
      first === undefined ||
      second === undefined ||
      reason === undefined
    )
      return ctx.fail(offlineFault('Incomplete independent evaluation', 'judge'));
    return { kind: 'judged' as const, winner, first, second, reason };
  });
}
export function offlineEngine(config: OfflineConfig): Engine | undefined {
  if (!valid(config.author) || !valid(config.evaluator) || config.author === config.evaluator)
    return undefined;
  if (!/^\/(?:[\w.-]+\/)*[\w.-]+\.sock$/u.test(config.socket) || config.socket.includes('..'))
    return undefined;
  return {
    revision: createHash('sha256')
      .update(JSON.stringify(['offline-v1', config.author, config.evaluator]))
      .digest('hex'),
    flip: () => randomInt(2) === 1,
    judge: (exec, input) => judge(config, exec, input),
    author: (exec, snapshot, input) => launch(exec, config, 'worker', input, snapshot),
  };
}
