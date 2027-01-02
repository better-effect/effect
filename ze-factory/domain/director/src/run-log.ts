import { isNumber, isString } from '@better-effect/kernel/guards';
import type { RunRecord, SlotRecord } from '@better-effect/zf-model';
import type { Log, LogEvent } from '@better-effect/zf-ports';
import { slotOf } from '@better-effect/zf-state';
import type { StateCell } from '@better-effect/zf-state';

type RunRef = Pick<RunRecord, 'runId' | 'issue' | 'state'>;
type RunFields = Partial<Pick<LogEvent, 'runId' | 'issue' | 'state'>>;

const KEEP_RUNS = 200;

function detailFields(entry: LogEvent): RunFields {
  const issue = entry.detail?.['issue'];
  const state = entry.detail?.['state'];
  return {
    ...(isNumber(issue) ? { issue } : {}),
    ...(isString(state) ? { state } : {}),
  };
}

function ofAnotherItem(entry: LogEvent, run: RunRef): boolean {
  const issue = entry.detail?.['issue'];
  return isNumber(issue) && issue !== run.issue;
}

export function runLog(log: Log, cell: Pick<StateCell, 'get'>): Log {
  const seen = new Map<string, RunRef>();
  const remember = (run: RunRef): RunRef => {
    const ref = { runId: run.runId, issue: run.issue, state: run.state };
    seen.delete(ref.runId);
    seen.set(ref.runId, ref);
    const [oldest] = seen.keys();
    if (seen.size > KEEP_RUNS && oldest !== undefined) seen.delete(oldest);
    return ref;
  };
  const held = (record: SlotRecord, run: RunRef): RunRef => {
    const known = seen.has(run.runId);
    const ref = remember(run);
    if (!known) {
      const { slot, harness, model } = record;
      log.event({ slot, ...ref, event: 'run-started', detail: { harness, model } });
    }
    return ref;
  };
  const namedRun = (entry: LogEvent, runId: string): RunFields => {
    const live = cell.get().slots.find((record) => record.run?.runId === runId);
    if (live?.run) return held(live, live.run);
    const past = seen.get(runId);
    return past === undefined ? { ...detailFields(entry), runId } : remember(past);
  };
  const slotRun = (entry: LogEvent): RunFields => {
    const record = entry.slot === undefined ? undefined : slotOf(cell.get(), entry.slot);
    if (!record?.run || ofAnotherItem(entry, record.run)) return {};
    return held(record, record.run);
  };
  const fieldsOf = (entry: LogEvent): RunFields =>
    entry.runId === undefined ? slotRun(entry) : namedRun(entry, entry.runId);
  return {
    ...log,
    event: (entry) => {
      log.event({ ...entry, ...fieldsOf(entry) });
    },
  };
}
