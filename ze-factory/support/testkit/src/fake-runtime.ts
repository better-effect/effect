import { op, panic } from '@better-effect/kernel';
import { EVENT_VERSION, eventProblems, ExecError } from '@better-effect/zf-model';
import type {
  Exec,
  ExecInput,
  ExecOutput,
  Log,
  LogEvent,
  SignalPort,
  Signals,
} from '@better-effect/zf-ports';

export interface FakeLog extends Log {
  readonly said: readonly string[];
  readonly lines: readonly string[];
  readonly warnings: readonly string[];
  readonly events: readonly LogEvent[];
}

const FAKE_AT = '2026-12-18T10:00:00.000Z';

export function fakeLog(): FakeLog {
  const said: string[] = [];
  const lines: string[] = [];
  const warnings: string[] = [];
  const events: LogEvent[] = [];
  return {
    said,
    lines,
    warnings,
    events,
    say: (line) => {
      said.push(line);
    },
    line: (who, text) => {
      lines.push(`${who}  ${text}`);
    },
    warn: (line) => {
      warnings.push(line);
    },
    event: (event) => {
      const problems = eventProblems({ at: FAKE_AT, v: EVENT_VERSION, ...event });
      if (problems.length > 0) panic(new TypeError(problems.join('; ')));
      events.push(event);
    },
  };
}

export interface FakeSignals extends SignalPort {
  send: (name: 'SIGINT' | 'SIGTERM') => void;
  wake: () => void;
}

export function fakeSignals(): FakeSignals {
  let counts: Signals = { sigint: 0, sigterm: 0 };
  let waiting: (() => void)[] = [];
  const wake = (): void => {
    const woken = waiting;
    waiting = [];
    for (const resolve of woken) resolve();
  };
  return {
    wake,
    counts: () => counts,
    arrival: async () =>
      new Promise<void>((resolve) => {
        waiting.push(resolve);
      }),
    send: (name) => {
      counts =
        name === 'SIGINT'
          ? { ...counts, sigint: counts.sigint + 1 }
          : { ...counts, sigterm: counts.sigterm + 1 };
      wake();
    },
  };
}

export interface ExecRule {
  readonly match: readonly string[];
  readonly output?: Partial<ExecOutput>;
  readonly outputs?: readonly Partial<ExecOutput>[];
  readonly error?: ExecError['reason'];
  readonly delay?: number;
}

export interface FakeExec extends Exec {
  readonly calls: readonly ExecInput[];
}

const NO_OUTPUT: ExecOutput = Object.freeze({ code: 0, stdout: '', stderr: '' });

function failure(input: ExecInput, reason: ExecError['reason']): ExecError {
  return new ExecError({
    message: `fake exec ${reason}: ${input.command}`,
    command: [input.command, ...input.args],
    reason,
  });
}

export function fakeExec(rules: readonly ExecRule[]): FakeExec {
  const calls: ExecInput[] = [];
  const served = new Map<ExecRule, number>();
  const run: Exec = (input) => {
    const words = [input.command, ...input.args];
    const rule = rules.find((candidate) => candidate.match.every((word, at) => words[at] === word));
    return op<{ errors: ExecError }>('fake-exec')(async (ctx) => {
      calls.push(input);
      if (rule === undefined) return ctx.fail(failure(input, 'not-installed'));
      if (rule.delay !== undefined) await ctx.sleep(rule.delay);
      if (rule.error !== undefined) return ctx.fail(failure(input, rule.error));
      const seen = (served.get(rule) ?? 0) + 1;
      served.set(rule, seen);
      const queued = rule.outputs?.[Math.min(seen, rule.outputs.length) - 1];
      return { ...NO_OUTPUT, ...(queued ?? rule.output) };
    });
  };
  return Object.assign(run, { calls });
}
