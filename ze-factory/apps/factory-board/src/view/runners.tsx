import type { ReactNode } from 'react';
import type { CapReading } from '@better-effect/zf-process-rules';
import type { WorkItem, Workspace } from '../model/workflow.ts';
import { forecast } from '../model/forecast.ts';
import type { ForecastRow } from '../model/forecast.ts';
import { issueURL } from '../model/texts.ts';
import type { FactoryBoardState, RunnerCard, RunnerStop, SlotRow } from '../model/types.ts';
import { anchor, clip, elementKey, hhmm, link, list, sinceAt, table, untilAt } from './ui.tsx';

const NONE = '-';
const SLOT_HEADERS = Object.freeze([
  'slot',
  'harness',
  'model',
  'status',
  'item',
  'stage',
  'step',
  'head',
  'lease left',
  'run time',
]);

export { issueURL } from '../model/texts.ts';

export function cardKey(card: RunnerCard): string {
  return elementKey(`${card.login}_${card.machine ?? 'unknown'}`);
}

export function journeyLink(n: number): ReactNode {
  return (
    <a
      className="item-link"
      href={`?#/journey/${String(n)}`}
      aria-label={`Journey for #${String(n)}`}
    >
      Journey →
    </a>
  );
}
export function issueLink(issue: number): ReactNode {
  return (
    <>
      {link(issueURL(issue), `#${String(issue)}`)}
      {journeyLink(issue)}
    </>
  );
}

export function statusBadge(status: string): ReactNode {
  const name = status.toLowerCase().replaceAll(' ', '-');
  return <span className={`status ${name}`}>{status}</span>;
}

export function sinceSpan(iso: string, now: number): ReactNode {
  return sinceAt(Date.parse(iso), now);
}

export function untilSpan(iso: string, now: number): ReactNode {
  return untilAt(Date.parse(iso), now);
}

export function text(value: string | undefined): string {
  return value ?? NONE;
}

function itemView(row: SlotRow): ReactNode {
  const { issue, title, outcome, note } = row;
  if (row.status === 'JOB' && note !== undefined) {
    return note === 'no live job' ? note : `job ${note}`;
  }
  if (issue === undefined) return text(note);
  if (outcome !== undefined) {
    const at = row.lastAt === undefined ? '' : ` ${hhmm(row.lastAt)}`;
    return (
      <>
        last {issueLink(issue)} {outcome}
        {at}
      </>
    );
  }
  const named =
    title === undefined ? (
      issueLink(issue)
    ) : (
      <>
        {issueLink(issue)} {clip(title)}
      </>
    );
  return note === undefined ? (
    named
  ) : (
    <>
      {named} · {note}
    </>
  );
}

function runTimeView(row: SlotRow, now: number): ReactNode {
  if (row.runStartedAt === undefined) return NONE;
  const span = sinceAt(row.runStartedAt, now);
  return row.markerURL === undefined ? span : anchor(row.markerURL, span);
}

function slotCells(row: SlotRow, now: number): readonly ReactNode[] {
  return [
    row.slot,
    row.harness,
    row.model,
    statusBadge(row.status),
    itemView(row),
    text(row.stage),
    text(row.step),
    text(row.head),
    row.leaseUntil === undefined ? NONE : untilSpan(row.leaseUntil, now),
    runTimeView(row, now),
  ];
}

function metaLines(card: RunnerCard, now: number): readonly ReactNode[] {
  const { startedAt, startID, prefix, lastSign, stop } = card;
  const lines: ReactNode[] = [];
  if (startedAt !== undefined) {
    lines.push(
      <>
        since {sinceSpan(startedAt, now)} · prefix {text(prefix)} · start {text(startID)}
      </>,
    );
  }
  if (lastSign !== undefined) {
    lines.push(<>crashed or lost: last sign {sinceSpan(lastSign, now)} ago</>);
  }
  if (stop !== undefined) {
    const { reason, at, runs, outcomes } = stop;
    lines.push(
      `stopped at ${hhmm(at)}: reason ${reason}, runs ${String(runs)}, outcomes ${outcomes}`,
    );
  }
  if (card.status === 'NO START LINE') lines.push('old worker id');
  return lines;
}

function cardView(card: RunnerCard, now: number): ReactNode {
  const machine = card.machine ?? 'machine unknown';
  const title = (
    <h3>
      {card.login} / {machine} {statusBadge(card.status)}
    </h3>
  );
  const meta = list(metaLines(card, now).map((line) => <p className="meta">{line}</p>));
  const slots = table(
    SLOT_HEADERS,
    card.rows.map((row) => slotCells(row, now)),
  );
  return (
    <section className="card" id={`card-${cardKey(card)}`}>
      {title}
      {meta}
      {slots}
    </section>
  );
}

export function renderRunners(runners: readonly RunnerCard[], now: number): ReactNode {
  return (
    <>
      <h2>RUNNERS</h2>
      {list(runners.map((card): ReactNode => cardView(card, now)))}
    </>
  );
}

const LIMIT_UNITS: Readonly<Record<string, string>> = Object.freeze({
  'max-minutes': 'minutes',
  'max-items-per-slot': 'runs for the least busy worker',
});
interface LimitReading extends CapReading {
  readonly measured: boolean;
}
function limitOf(card: RunnerCard, stop: RunnerStop, ws: Workspace): LimitReading | undefined {
  if (stop.cap) return { ...stop.cap, measured: true };
  const timer = ws.localTimer;
  if (!timer) return undefined;
  const elapsed = Date.parse(stop.at) - Date.parse(timer.startedAt);
  const current = timer.startId === card.startID ? Math.floor(elapsed / 60_000) : 0;
  return current >= timer.minutes
    ? { flag: 'max-minutes', current, configured: timer.minutes, measured: false }
    : undefined;
}
function readingOf(limit: LimitReading | undefined): ReactNode {
  if (!limit)
    return 'This older stop record omits the limit. Check the matching director state before changing any flags.';
  const unit = LIMIT_UNITS[limit.flag] ?? 'runs';
  return (
    <>
      <strong>
        --{limit.flag} · {String(limit.current)} / {String(limit.configured)} {unit}
      </strong>{' '}
      ·{' '}
      {limit.measured
        ? 'Measured when the director stopped taking new work.'
        : 'Elapsed at shutdown, from matching local state. The original trigger time was not recorded.'}
    </>
  );
}
export function limitAdvice(card: RunnerCard, ws: Workspace): ReactNode {
  const stop = card.stop;
  if (stop?.reason !== 'cap') return '';
  const limit = limitOf(card, stop, ws);
  return (
    <section className="restart">
      <h3>
        {card.login} / {card.machine ?? 'unknown'} · Limit reached
      </h3>
      <p>{readingOf(limit)}</p>
      <p>
        On that machine, use the same director home and run <code>pnpm contribute --status</code>.
        If stopped, rerun your previous <code>pnpm contribute</code> command
        {limit ? (
          <>
            {' '}
            with a higher <code>--{limit.flag}</code> value or omit the flag
          </>
        ) : (
          ''
        )}
        . Keep your other options. Confirm a fresh start appears here.
      </p>
    </section>
  );
}
interface PickerCheck {
  readonly failed: boolean;
  readonly rows: readonly ForecastRow[] | undefined;
}
function pickerCheck(state: FactoryBoardState, ws: Workspace): PickerCheck {
  const failed = ws.catalogError === true;
  const verified = ws.catalog?.verified === true && !failed;
  return { failed, rows: verified ? forecast(state, ws.catalog) : undefined };
}
function skipsOf(rows: readonly ForecastRow[]): string {
  const reasons = new Map<string, number>();
  for (const { skip: why = '' } of rows)
    if (why !== '') reasons.set(why, (reasons.get(why) ?? 0) + 1);
  return [...reasons]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([why, count]) => `${why} · ${String(count)}`)
    .join(' / ');
}
function matchOf(rows: readonly ForecastRow[], id: string): WorkItem | undefined {
  return rows.find(
    ({ issue, skip = '' }) =>
      skip === '' && issue?.checked === true && issue.eligible?.includes(id) === true,
  )?.issue;
}
function itemLink(issue: number): ReactNode {
  return <a href={`?#/journey/${String(issue)}`}>#{String(issue)}</a>;
}
function idleReason(slot: SlotRow, { failed, rows }: PickerCheck): ReactNode {
  if (slot.model === '' || slot.model === 'unknown')
    return 'Model unknown. The picker cannot check this worker.';
  if (failed) return 'Picker refresh failed. Retrying automatically.';
  if (!rows) return 'Waiting for the picker to check available work.';
  const match = matchOf(rows, slot.agentID);
  if (!match) return 'No match in the checked shortlist. Inspect skipped work in Picker.';
  return <>First match {itemLink(match.number)} · waiting for a claim</>;
}
function idleText(slot: SlotRow, check: PickerCheck, now: number): ReactNode {
  const { lastAt = '', outcome = 'released' } = slot;
  const reason = idleReason(slot, check);
  if (lastAt === '') return reason;
  const since = sinceAt(Date.parse(lastAt), now);
  return list([reason, ` Last result · ${outcome} · `, since, ' ago.']);
}
function worksText(slot: SlotRow, now: number): ReactNode {
  const { issue = 0, leaseUntil = '', runStartedAt } = slot;
  return (
    <>
      {issue !== 0 && <>{itemLink(issue)} · </>}
      {slot.step ?? slot.stage ?? 'Reserved'}
      {runStartedAt !== undefined && <> · started {sinceAt(runStartedAt, now)} ago</>}
      {leaseUntil !== '' && <> · lease {untilAt(Date.parse(leaseUntil), now)}</>}
    </>
  );
}
function stopText(reason: string): string {
  if (reason === 'cap') return 'Limit reached. See restart instructions above.';
  if (reason === 'once') return 'Single pass finished. Start another pass to continue.';
  return `Reason · ${reason}`;
}
function stoppedText(stop: RunnerStop | undefined, now: number): ReactNode {
  if (!stop) return 'No stop reason reported. Check the local director log.';
  const since = sinceAt(Date.parse(stop.at), now);
  const rest = ` ago after ${String(stop.runs)} runs · ${stopText(stop.reason)}`;
  return list(['Stopped ', since, rest]);
}
function slotText(card: RunnerCard, slot: SlotRow, check: PickerCheck, now: number): ReactNode {
  switch (slot.status) {
    case 'IDLE':
      return idleText(slot, check, now);
    case 'WORKS':
      return worksText(slot, now);
    case 'EXPIRED':
      return 'Lease expired. Check the newest claim and whether the runner is still reporting.';
    case 'STOPPED':
      return stoppedText(card.stop, now);
    case 'NOT STARTED':
      return 'No run reported yet. Check the local director and session host.';
    case 'JOB':
      return 'Running a background job. This slot is busy.';
  }
}
export function workerCheck(state: FactoryBoardState, ws: Workspace, now: number): ReactNode {
  const catalog = ws.catalog;
  const check = pickerCheck(state, ws);
  const blocks = skipsOf(check.rows ?? []);
  const limits = list(state.runners.map((card): ReactNode => limitAdvice(card, ws)));
  const rows = state.runners.flatMap((card) =>
    card.rows.map((slot) => (
      <div>
        <strong>{[card.login, card.machine, slot.slot].filter(Boolean).join(' / ')}</strong>
        {statusBadge(slot.status)}
        <span>{slotText(card, slot, check, now)}</span>
      </div>
    )),
  );
  return (
    <section className="box health">
      <div className="bar">
        <h3>Why is work waiting?</h3>
        <a href="?help=picker&amp;detail=Advanced#/picker">Inspect the picker →</a>
      </div>
      {limits}
      <p>
        Use the contributor filter to find your workers. Check the last successful read at the
        bottom first. If it is stale, the board may be behind GitHub.
      </p>
      {rows.length === 0 ? (
        <p>
          No worker slots reported for this view. Check the contributor filter and the runner
          startup record.
        </p>
      ) : (
        list(rows)
      )}
      {blocks !== '' ? (
        <p>
          <b>Common skips across the factory</b> · {blocks}
        </p>
      ) : (
        ''
      )}
      <p className="meta">
        {catalog ? (
          <>
            {'Picker snapshot '}
            {sinceAt(catalog.at, now)}
            {' ago · '}
          </>
        ) : (
          ''
        )}
        A match uses reported idle workers and their models. Local stage permissions, limits, pauses
        and cooldowns can still prevent a claim. If a match stays idle, check the director log on
        that machine. <a href="#/diagnostics">Check reported problems →</a>
      </p>
    </section>
  );
}
