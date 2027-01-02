import type { ReactNode } from 'react';
import { list } from './ui.tsx';
import type { FactoryBoardState } from '../model/types.ts';
import type { Workspace } from '../model/workflow.ts';
import { forecast } from '../model/forecast.ts';
import { issueURL } from '../model/texts.ts';
import type { RunnerCard, SlotRow } from '../model/types.ts';
import { anchor, clip, elementKey, hhmm, link, sinceAt, table, untilAt } from './ui.tsx';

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
  return value === undefined ? NONE : value;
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
  const machine = card.machine === undefined ? 'machine unknown' : card.machine;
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
      {list(runners.map((card) => cardView(card, now)))}
    </>
  );
}

export function limitAdvice(card: RunnerCard, ws: Workspace): ReactNode {
  const stop = card.stop;
  if (!stop || stop.reason !== 'cap') return '';
  const timer = ws.localTimer;
  const elapsed =
    timer && timer.startId === card.startID
      ? Math.floor((Date.parse(stop.at) - Date.parse(timer.startedAt)) / 60000)
      : 0;
  const legacy = !stop.cap && timer && elapsed >= timer.minutes;
  const cap =
    stop.cap ??
    (legacy ? { flag: 'max-minutes', current: elapsed, configured: timer.minutes } : undefined);
  const label =
    cap?.flag === 'max-minutes'
      ? 'minutes'
      : cap?.flag === 'max-items-per-slot'
        ? 'runs for the least busy worker'
        : 'runs';
  const reading = cap ? (
    <>
      <strong>
        --{cap.flag} · {String(cap.current)} / {String(cap.configured)} {label}
      </strong>{' '}
      ·{' '}
      {legacy
        ? 'Elapsed at shutdown, from matching local state. The original trigger time was not recorded.'
        : 'Measured when the director stopped taking new work.'}
    </>
  ) : (
    'This older stop record omits the limit. Check the matching director state before changing any flags.'
  );
  return (
    <section className="restart">
      <h3>
        {card.login} / {card.machine ?? 'unknown'} · Limit reached
      </h3>
      <p>{reading}</p>
      <p>
        On that machine, use the same director home and run <code>pnpm contribute --status</code>.
        If stopped, rerun your previous <code>pnpm contribute</code> command
        {cap ? (
          <>
            {' '}
            with a higher <code>--{cap.flag}</code> value or omit the flag
          </>
        ) : (
          ''
        )}
        . Keep your other options. Confirm a fresh start appears here.
      </p>
    </section>
  );
}
export function workerCheck(state: FactoryBoardState, ws: Workspace, now: number): ReactNode {
  const catalog = ws.catalog;
  const verified = catalog?.verified && !ws.catalogError;
  const checks = verified && catalog ? forecast(state, catalog) : [];
  const reasons = new Map<string, number>();
  for (const row of checks) if (row.skip) reasons.set(row.skip, (reasons.get(row.skip) ?? 0) + 1);
  const blocks = [...reasons]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([why, count]) => why + ' · ' + String(count))
    .join(' / ');
  const limits = list(state.runners.map((c) => limitAdvice(c, ws)));
  const rows = state.runners.flatMap((card) =>
    card.rows.map((slot) => {
      let detail: ReactNode = '';
      const id = slot.agentID;
      const match = checks.find(
        (r) => !r.skip && r.issue?.checked && r.issue.eligible?.includes(id),
      )?.issue;
      switch (slot.status) {
        case 'IDLE':
          detail =
            !slot.model || slot.model === 'unknown' ? (
              'Model unknown. The picker cannot check this worker.'
            ) : ws.catalogError ? (
              'Picker refresh failed. Retrying automatically.'
            ) : !verified ? (
              'Waiting for the picker to check available work.'
            ) : match ? (
              <>
                First match{' '}
                <a href={`?#/journey/${String(match.number)}`}>#{String(match.number)}</a> · waiting
                for a claim
              </>
            ) : (
              'No match in the checked shortlist. Inspect skipped work in Picker.'
            );
          break;
        case 'WORKS':
          detail = (
            <>
              {slot.issue ? (
                <>
                  <a href={`?#/journey/${String(slot.issue)}`}>#{String(slot.issue)}</a> ·{' '}
                </>
              ) : (
                ''
              )}
              {slot.step ?? slot.stage ?? 'Reserved'}
              {slot.runStartedAt !== undefined ? (
                <>
                  {' · started '}
                  {sinceAt(slot.runStartedAt, now)}
                  {' ago'}
                </>
              ) : (
                ''
              )}
              {slot.leaseUntil ? (
                <>
                  {' · lease '}
                  {untilAt(Date.parse(slot.leaseUntil), now)}
                </>
              ) : (
                ''
              )}
            </>
          );
          break;
        case 'EXPIRED':
          detail =
            'Lease expired. Check the newest claim and whether the runner is still reporting.';
          break;
        case 'STOPPED':
          detail = card.stop ? (
            <>
              {'Stopped '}
              {sinceAt(Date.parse(card.stop.at), now)}
              {' ago after '}
              {String(card.stop.runs)}
              {' runs · '}
              {card.stop.reason === 'cap'
                ? 'Limit reached. See restart instructions above.'
                : card.stop.reason === 'once'
                  ? 'Single pass finished. Start another pass to continue.'
                  : 'Reason · ' + card.stop.reason}
            </>
          ) : (
            'No stop reason reported. Check the local director log.'
          );
          break;
        case 'NOT STARTED':
          detail = 'No run reported yet. Check the local director and session host.';
          break;
        case 'JOB':
          detail = 'Running a background job. This slot is busy.';
          break;
      }
      if (slot.status === 'IDLE' && slot.lastAt) {
        detail = (
          <>
            {detail}
            {' Last result · '}
            {slot.outcome ?? 'released'}
            {' · '}
            {sinceAt(Date.parse(slot.lastAt), now)}
            {' ago.'}
          </>
        );
      }
      return (
        <div>
          <strong>{[card.login, card.machine, slot.slot].filter(Boolean).join(' / ')}</strong>
          {statusBadge(slot.status)}
          <span>{detail}</span>
        </div>
      );
    }),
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
      {list(rows) || (
        <p>
          No worker slots reported for this view. Check the contributor filter and the runner
          startup record.
        </p>
      )}
      {blocks ? (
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
