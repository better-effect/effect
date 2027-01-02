import type { ReactNode } from 'react';
import { DAY_MS } from '../config.ts';
import type { ReviewAnalytics } from '../model/review-analytics.ts';
import { table, link, list, digits } from './ui.tsx';

function mean(total: number, n: number): string {
  return n === 0 ? '—' : (total / n).toFixed(1);
}
function throughput(a: ReviewAnalytics): ReactNode {
  const f = a.flow;
  if (!f) return <p>Issue counts unavailable for this read.</p>;
  const delta = f.opened - f.closed;
  const age = f.oldest
    ? Math.floor((Date.parse(f.since) + DAY_MS - Date.parse(f.oldest)) / DAY_MS)
    : undefined;
  return (
    <>
      <div className="review-flow">
        <div>
          <small>Opened</small>
          <strong>{digits(f.opened)}</strong>
        </div>
        <div>
          <small>Closed</small>
          <strong>{digits(f.closed)}</strong>
        </div>
        <div>
          <small>Opened minus closed</small>
          <strong>
            {delta > 0 ? '+' : ''}
            {delta}
          </strong>
        </div>
        <div>
          <small>Open P3</small>
          <strong>{f.p3}</strong>
          <span>{age === undefined ? '' : `Oldest issue · ${String(age)}d`}</span>
        </div>
      </div>
      <p>Since {f.since} · All contributors. Reopenings can change the backlog independently.</p>
      {table(
        ['Per completed issue', 'Observed average', 'Coverage'],
        [
          [
            'Follow-ups',
            mean(a.filings, f.completed.length),
            `${String(f.completed.length)} of ${String(f.totalCompleted)} completed issues`,
          ],
          [
            'Tokens',
            mean(a.tokens, a.metered),
            `${String(a.metered)} metered · ${String(a.completedWithTrace)} with traces · ${String(f.completed.length - a.completedWithTrace)} without`,
          ],
        ],
      )}
      <p>
        Only filings and traces visible in this window count. Cost for work before the window is
        missing.
      </p>
    </>
  );
}
function chart({ hourly }: ReviewAnalytics): ReactNode {
  const peak = Math.max(1, ...hourly.map((h) => h.approved + h.requested));
  return (
    <figure className="review-chart">
      <figcaption>
        Verdicts by hour · oldest to newest · <b>approved</b> / <em>changes requested</em>
      </figcaption>
      <div>
        {hourly.map(({ approved, requested }, index) => {
          const label = `${String(24 - index)}h ago · ${String(approved)} approved · ${String(requested)} changes requested`;
          return (
            <div key={label} role="img" aria-label={label} title={label}>
              <em style={{ height: `${String((100 * requested) / peak)}%` }} />
              <b style={{ height: `${String((100 * approved) / peak)}%` }} />
            </div>
          );
        })}
      </div>
    </figure>
  );
}
export function reviewPanel(a: ReviewAnalytics | undefined): ReactNode {
  if (!a) return null;
  return (
    <section className="review-analytics">
      <h2>BACKLOG · LAST 24 HOURS</h2>
      {a.truncated ? (
        <p role="status">
          Partial comment history. Review, filing and token counts may be incomplete.
        </p>
      ) : null}
      {throughput(a)}
      <h2>PRODUCTION REVIEWS</h2>
      {chart(a)}
      <p>
        One observation per issue or unlinked PR and stage. Times run from the first observed author
        handoff to approval.
      </p>
      {a.cohorts.length === 0 ? (
        <p>No trusted review verdicts in the current window.</p>
      ) : (
        table(
          [
            'Stage',
            'Author prompt',
            'Round one approved',
            'Avg rounds to approval',
            'Avg minutes',
            'Missing first round',
          ],
          a.cohorts.map((r) => [
            r.stage,
            <code title={r.revision}>{r.revision.slice(0, 12)}</code>,
            `${String(r.first)} / ${String(r.firstSeen)}`,
            `${mean(r.rounds, r.approved)} (n=${String(r.approved)})`,
            `${mean(r.minutes, r.timed)} (n=${String(r.timed)})`,
            r.incomplete,
          ]),
        )
      )}
      <h2>FINDING HISTORY</h2>
      <p>
        {a.findings.length} findings · {a.gaps} incomplete records · {a.regressions.length} reported
        post-merge regressions
      </p>
      {list(
        a.regressions.map((r) => link(r.url, 'Regression evidence')),
        ' · ',
      )}
      {a.findings.length > 0
        ? table(
            ['Finding', 'Stage', 'Severity', 'Latest state', 'Evidence in order'],
            a.findings.map((f) => [
              f.id,
              f.stage,
              f.severity,
              f.status,
              list(
                f.events.map((e) => link(e.url, e.line.split(' ')[0] ?? 'Evidence')),
                ' → ',
              ),
            ]),
          )
        : null}
      <h2>HISTORICAL REPLAY</h2>
      <p>Replay results are historical comparisons. Production outcomes appear above.</p>
      {a.reports.length === 0 ? (
        <p>No learning reports in this window.</p>
      ) : (
        table(
          ['Report', 'Evidence or exclusion'],
          a.reports.map((r) => [link(r.url, `#${String(r.issue)} · ${r.createdAt}`), r.evidence]),
        )
      )}
      {a.causes.length > 0 ? table(['Reported cause', 'Occurrences'], a.causes) : null}
    </section>
  );
}
