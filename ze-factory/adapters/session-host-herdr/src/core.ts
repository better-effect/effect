import { map, mapError } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isArray, isNumber, isRecord, isString, propertyOf } from '@better-effect/kernel/guards';
import {
  CHECK_LIMIT_MS,
  CORE_LABELS,
  CORE_OWNER,
  CORE_CODES,
  tried,
} from '@better-effect/zf-model';
import type { CoreError } from '@better-effect/zf-model';
import {
  decodeFailure,
  decodeReply,
  labelsOf,
  toAgent,
  toForeground,
  toPlace,
  toRead,
  toTerminalRow,
} from './core-decode.ts';
import { isNotFound } from '@better-effect/zf-session-host-contract';
import type { HostOpen, ProgramLookup } from '@better-effect/zf-session-host-contract';
import { checkCore, gapsOf } from './contract-gaps.ts';
import { failure } from './core-failure.ts';
import { guardOf } from './core-guard.ts';
import type { Guard } from './core-guard.ts';
import { HERDR_GENERATION, HERDR_LABELS, HERDR_NAME, HERDR_WORKER_RULES } from './herdr-profile.ts';
import type { CoreContract, HerdrPort } from './herdr-port.ts';
import type { ExecError, Command } from '@better-effect/zf-model';
import type { Exec, ExecOutput } from '@better-effect/zf-ports';

export interface CorePortInput {
  readonly command: Command;
  readonly exec: Exec;
  readonly harnessOf: ProgramLookup;
  readonly instance: string;
  readonly timeout?: number;
}

export const RUN_LIMIT_MS = 30_000;
export const SEND_LIMIT_MS = 90_000;
export const KEYS_LIMIT_MS = 30_000;

const CONNECT = 'connect';
const QUIET_CODES: readonly string[] = Object.freeze([
  CORE_CODES.unavailable,
  CORE_CODES.noAnswer,
  CORE_CODES.failed,
]);

const EXEC_CODES: Readonly<Record<ExecError['reason'], string>> = Object.freeze({
  'not-installed': CORE_CODES.notInstalled,
  timeout: CORE_CODES.noAnswer,
  failed: CORE_CODES.failed,
});

function failedOutput(out: ExecOutput): CoreError {
  const known = decodeFailure(out.stdout) ?? decodeFailure(out.stderr);
  if (known !== undefined) return failure(known.error.message, known.error.code);
  const text = out.stderr.trim() === '' ? out.stdout.trim() : out.stderr.trim();
  return failure(
    text === '' ? `herdr-core exited with ${String(out.code)}` : text,
    CORE_CODES.failed,
  );
}

function requestLine(method: string, params: Readonly<Record<string, unknown>>): string {
  return `${JSON.stringify({ jsonrpc: '2.0', id: 1, method, params })}\n`;
}

function argsOf(rest: readonly string[]): readonly string[] {
  return rest.includes(CONNECT) ? rest : [...rest, CONNECT];
}

function call(
  input: CorePortInput,
  method: string,
  params: Readonly<Record<string, unknown>>,
  limit?: number,
): Op<unknown, CoreError> {
  return op<{ errors: CoreError }>('core-call')(async (ctx) => {
    const [program = '', ...rest] = input.command;
    const out = await ctx.use(
      mapError(
        input.exec({
          command: program,
          args: argsOf(rest),
          stdin: requestLine(method, params),
          timeout: limit ?? input.timeout ?? CHECK_LIMIT_MS,
        }),
        (error) => failure(error.message, EXEC_CODES[error.reason]),
      ),
    );
    if (out.code !== 0) return ctx.fail(failedOutput(out));
    const reply = decodeReply(out.stdout);
    if (reply === 'bad-json') {
      return ctx.fail(failure(`herdr-core printed no reply to ${method}`, CORE_CODES.badJson));
    }
    return 'error' in reply ? ctx.fail(failure(reply.error.message, reply.error.code)) : reply.ok;
  });
}

function agentOf(
  input: CorePortInput,
  guard: Guard,
  name: string,
): Op<ReturnType<typeof toAgent>, CoreError> {
  return op<{ errors: CoreError }>('core-agent')(async (ctx) => {
    const found = await ctx.use(tried(call(input, 'terminal.get', { terminal: name })));
    if (found.ok) return toAgent(found.value, input.harnessOf);
    if (!isNotFound(found.error.code)) return ctx.fail(found.error);
    guard.forget(name);
    return undefined;
  });
}

function readOf(input: CorePortInput, name: string, lines: number): Op<string, CoreError> {
  return op<{ errors: CoreError }>('core-read')(async (ctx) => {
    const value = await ctx.use(call(input, 'terminal.read', { terminal: name, lines }));
    const read = toRead(value);
    if (read === undefined) {
      return ctx.fail(failure('herdr-core answered with no text', CORE_CODES.badJson));
    }
    return lines > 0 && !read.complete
      ? ctx.fail(failure(`the history of ${name} is not complete`, CORE_CODES.busy))
      : read.text;
  });
}

function contractOf(input: CorePortInput): Op<CoreContract, CoreError> {
  return op<{ errors: CoreError }>('core-contract')(async (ctx) => {
    const hello = await ctx.use(call(input, 'hello', { generation: HERDR_GENERATION }));
    const doc = await ctx.use(call(input, 'rpc.discover', {}));
    const methods = propertyOf(hello, 'methods', isArray) ?? [];
    return {
      methods: methods.filter(isString),
      generation: propertyOf(hello, 'generation', isNumber),
      doc,
    };
  });
}

function answersOf(input: CorePortInput): Op<boolean, CoreError> {
  return op<{ errors: CoreError }>('core-answers')(async (ctx) => {
    const status = await ctx.use(tried(call(input, 'server.status', {})));
    if (status.ok) return true;
    return QUIET_CODES.includes(status.error.code) ? false : ctx.fail(status.error);
  });
}

function openLabels(open: HostOpen, instance: string): Readonly<Record<string, string>> {
  return {
    [CORE_LABELS.owner]: CORE_OWNER,
    [CORE_LABELS.instance]: instance,
    [CORE_LABELS.slot]: open.name,
    [CORE_LABELS.summary]: 'free',
    [CORE_LABELS.where]: open.where,
    ...(open.placement === undefined ? {} : { [HERDR_LABELS.space]: open.placement }),
  };
}

export function corePort(input: CorePortInput): HerdrPort {
  const guard = guardOf(
    (method, params, limit) => call(input, method, params, limit),
    input.instance,
  );
  const port: HerdrPort = {
    name: HERDR_NAME,
    workerRules: HERDR_WORKER_RULES,
    version: () =>
      op<{ errors: CoreError }>('core-version')(async (ctx) => {
        const hello = await ctx.use(call(input, 'hello', { generation: HERDR_GENERATION }));
        return propertyOf(hello, 'version', isString) ?? '';
      }),
    answers: () => answersOf(input),
    instanceID: () =>
      op<{ errors: CoreError }>('core-id')(async (ctx) => {
        const status = await ctx.use(call(input, 'server.status', {}));
        return propertyOf(propertyOf(status, 'core', isRecord), 'id', isString);
      }),
    contract: () => contractOf(input),
    gaps: () => map(checkCore({ contract: () => contractOf(input) }), gapsOf),
    terminals: () =>
      op<{ errors: CoreError }>('core-terminals')(async (ctx) => {
        const listed = await ctx.use(call(input, 'terminal.list', {}));
        const items = propertyOf(listed, 'terminals', isArray) ?? [];
        const rows = items.flatMap((item) => toTerminalRow(item, input.harnessOf) ?? []);
        guard.learn(rows);
        guard.prune(rows);
        return rows;
      }),
    open: (open) =>
      op<{ errors: CoreError }>('core-open')(async (ctx) => {
        const labels = openLabels(open, input.instance);
        const made = await ctx.use(
          call(
            input,
            'terminal.run',
            {
              argv: [open.shell, '-l'],
              name: open.name,
              cwd: open.cwd,
              labels,
              no_parent: true,
              no_notify: true,
            },
            RUN_LIMIT_MS,
          ),
        );
        const place = toPlace(made);
        if (place === undefined) {
          return ctx.fail(failure('herdr-core answered with no terminal', CORE_CODES.badJson));
        }
        guard.remember(open.name, place.address, labels);
        return place;
      }),
    terminalLabels: (terminal) =>
      op<{ errors: CoreError }>('core-terminal-labels')(async (ctx) =>
        labelsOf(await ctx.use(call(input, 'terminal.get', { terminal }))),
      ),
    placementOf: (terminal) =>
      op<{ errors: CoreError }>('core-placement')(
        async (ctx) =>
          labelsOf(await ctx.use(call(input, 'terminal.get', { terminal })))[HERDR_LABELS.space],
      ),
    place: (name, placement) => guard.label(name, { [HERDR_LABELS.space]: placement }),
    label: (name, labels) => guard.label(name, labels),
    send: (name, text) =>
      op<{ errors: CoreError }>('core-send')(async (ctx) => {
        await ctx.use(
          guard.act(name, (address) =>
            call(input, 'terminal.send', { terminal: address, text }, SEND_LIMIT_MS),
          ),
        );
      }),
    keys: (name, keys) =>
      op<{ errors: CoreError }>('core-keys')(async (ctx) => {
        await ctx.use(
          guard.act(name, (address) =>
            call(input, 'terminal.keys', { terminal: address, keys }, KEYS_LIMIT_MS),
          ),
        );
      }),
    foreground: (name) =>
      op<{ errors: CoreError }>('core-foreground')(async (ctx) =>
        toForeground(await ctx.use(call(input, 'terminal.get', { terminal: name }))),
      ),
    agent: (name) => agentOf(input, guard, name),
    read: (name, lines = 0) => readOf(input, name, lines),
  };
  return Object.freeze(port);
}
