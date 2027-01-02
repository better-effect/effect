import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { isRecord, isString } from '@better-effect/kernel/guards';
import { parseJson } from '@better-effect/tools-io';
import type { GateLog, GateSample } from '@better-effect/zf-job-contract';
import { HOME_FILES, tried } from '@better-effect/zf-model';
import type { JobPorts } from './job-kit.ts';

const BYTES_PER_MB = 1_048_576;

function sampleOf(row: Record<string, unknown>): GateSample | undefined {
  const { at, runId, detail } = row;
  if (!isString(at) || !isString(runId) || !isRecord(detail)) return undefined;
  const { gate, ms } = detail;
  if (
    !isString(gate) ||
    !/^[a-zA-Z0-9._:/-]+$/u.test(gate) ||
    typeof ms !== 'number' ||
    !Number.isSafeInteger(ms) ||
    ms < 0
  )
    return undefined;
  const instant = Date.parse(at);
  return Number.isFinite(instant) ? { at: instant, run: runId, gate, ms } : undefined;
}

export function samplesOf(text: string, since: number): GateLog {
  const samples: GateSample[] = [];
  let unread = false;
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const row = parseJson(line);
    if (row.kind !== 'ok' || !isRecord(row.value)) {
      unread = true;
      continue;
    }
    if (row.value['event'] !== 'gate-ran') continue;
    const detail = row.value['detail'];
    if (isRecord(detail) && detail['result'] !== 'ok') continue;
    const sample = sampleOf(row.value);
    if (sample === undefined) unread = true;
    else if (sample.at >= since) samples.push(sample);
  }
  return { samples, unread };
}

export function gateTimes(
  ports: Pick<JobPorts, 'files' | 'config' | 'facts'>,
  since: number,
): Op<GateLog> {
  return op('job-gate-times')(async (ctx) => {
    const samples: GateSample[] = [];
    let unread = false;
    const { eventsKeep, eventsRotateMb } = ports.facts.config.retention;
    for (let index = 0; index <= eventsKeep; index += 1) {
      const file = index === 0 ? HOME_FILES.events : `events.${String(index)}.jsonl`;
      const log = await ctx.use(
        tried(ports.files.runs.readSafe(ports.config.home, file, eventsRotateMb * BYTES_PER_MB)),
      );
      if (!log.ok || log.value.kind !== 'text') {
        if (!log.ok || log.value.kind === 'refused' || index === 0) unread = true;
        continue;
      }
      const part = samplesOf(log.value.text, since);
      unread ||= part.unread;
      for (const sample of part.samples) samples.push(sample);
    }
    return { samples, unread };
  });
}
