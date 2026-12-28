import path from 'node:path';
import { causeOf, op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { errorMessage } from '@better-effect/kernel/guards';
import { writeFile } from '@better-effect/tools-io';
import { sendOtlp } from '@better-effect/tools-otel-report';
import { isoOf, tried } from '@better-effect/zf-model';
import type { Flags } from '@better-effect/zf-model';
import { logSpans, otlpRequests, parseEvents } from '@better-effect/zf-run-report';
import { DONE } from './cli-types.ts';
import type { ContributeDeps, ContributeEnd, SpanOut } from './cli-types.ts';
import { eventsRead, LOOK_BACK_MS, sinceOf } from './report-run.ts';

export const SPAN_OUT: SpanOut = Object.freeze({
  send: (bodies: readonly string[]) => sendOtlp(bodies),
  save: (file: string, text: string) => writeFile(file, text),
});

interface Outcome {
  readonly ok: boolean;
  readonly line: string;
}

function savedTo(deps: ContributeDeps, file: string, bodies: readonly string[]): Op<Outcome> {
  return op('spans-save')(async (ctx) => {
    if (await ctx.use(deps.files.exists(file))) {
      return { ok: false, line: `${file} exists already, so nothing was written` };
    }
    const saved = deps.spans.save(file, bodies.map((body) => `${body}\n`).join(''));
    return saved.kind === 'ok'
      ? { ok: true, line: `written to ${file}` }
      : { ok: false, line: `cannot write ${file}: ${errorMessage(causeOf(saved))}` };
  });
}

function sentTo(deps: ContributeDeps, bodies: readonly string[]): Op<Outcome> {
  return op('spans-send')(async (ctx) => {
    const sent = await ctx.use(tried(deps.spans.send(bodies)));
    return sent.ok
      ? { ok: true, line: `sent to ${sent.value}` }
      : { ok: false, line: sent.error.message };
  });
}

export function spansRun(flags: Flags, deps: ContributeDeps): Op<ContributeEnd> {
  return op('spans-run')(async (ctx) => {
    const now = deps.now();
    const from = flags.fromAt ?? sinceOf(flags.sinceHours, now);
    const to = flags.toAt ?? now;
    const { text, problem } = await ctx.use(eventsRead(deps, from - LOOK_BACK_MS));
    if (text === undefined) {
      deps.prompter.say(problem ?? 'report: no event log');
      return { kind: 'done', code: 1 };
    }
    const { events, unreadable } = parseEvents(text, from - LOOK_BACK_MS);
    const { spans, traces, open, live } = logSpans({
      events,
      from,
      to,
      all: flags.otlpAll === true,
    });
    const bodies = otlpRequests(spans);
    const { otlpFile } = flags;
    const { ok, line } = await ctx.use(
      otlpFile === undefined
        ? sentTo(deps, bodies)
        : savedTo(deps, path.resolve(deps.cwd, otlpFile), bodies),
    );
    const facts = [
      `${isoOf(from)} to ${isoOf(to)}`,
      `${String(spans.length)} spans in ${String(traces)} traces`,
      `${String(open)} traces with no end yet`,
      `${String(live)} traces left out because the director sent them live`,
      `unreadable: ${String(unreadable)}`,
    ];
    deps.prompter.say(`report spans: ${facts.join(', ')}; ${line}`);
    return ok ? DONE : { kind: 'done', code: 1 };
  });
}
