import { detailLevels, detailOf } from './detail.ts';
import { useState, type ReactNode } from 'react';
import { lifecycle, type ProcessEntry } from '../model/lifecycle.ts';
import { FLOWS, KINDS, matchesKind, type WorkRow } from '../model/workflow.ts';
import { BOARD_CONFIG } from '../config.ts';
import { Canvas, Sequence, type Point } from './canvas.tsx';
import { link } from './ui.tsx';

const phases = [
  [
    'Requests & discovery',
    'Capture a request, research a question or agree on a missing process.',
    ['record-a-request', 'research-a-question', 'plan-a-task-for-an-unknown-request'],
  ],
  [
    'Decisions & specifications',
    'Resolve questions with the owner and bring names and specs into agreement.',
    ['run-the-question-desk', 'run-a-naming-pass', 'sync-the-specs'],
  ],
  [
    'Delivery & verification',
    'Take a work order, implement a change and review the pull request.',
    [
      'work-a-named-item',
      'work-a-work-order',
      'check-a-change-in-green',
      'check-the-special-parts-of-a-pr',
      'explain-a-blocked-pr',
    ],
  ],
  [
    'Operations & recovery',
    'Maintain the queue, monitor sessions and investigate recurring failures.',
    ['work-a-job-order', 'run-a-sweep', 'triage-the-backlog', 'watch-the-team', 'heal-the-process'],
  ],
  [
    'Process improvement',
    'Update instructions, check the process and learn from recorded runs.',
    ['maintain-the-process-docs', 'validate-the-process', 'polish-the-process'],
  ],
] as const;
const summaries = {
  Delivery: 'From intake to merge',
  Process: 'Workflow changes and checks',
  Decision: 'Review and owner approval',
  'System change': 'Protected changes and human merge',
  Tracking: 'Epics and linked tasks',
  Unclassified: 'Missing or unclear routing',
};
const url = (params: Record<string, string>) =>
  '?' + new URLSearchParams(params).toString() + '#/workflows';
const source = (file: string) => 'https://github.com/' + BOARD_CONFIG.repo + '/blob/HEAD/' + file;
const lookup = new Map(lifecycle.map((entry) => [entry.file, entry]));
function entryLink(file: string): ReactNode {
  const entry = lookup.get(file);
  const title =
    entry?.title ?? file.split('/').at(-1)?.replace(/\.md$/u, '').replaceAll('-', ' ') ?? file;
  return entry ? <a href={url({ process: file })}>{title}</a> : link(source(file), title + ' ↗');
}
export function workflowHome(rows: readonly WorkRow[], loaded: boolean): ReactNode {
  return <WorkflowHome rows={rows} loaded={loaded} />;
}
function WorkflowHome({ rows, loaded }: { rows: readonly WorkRow[]; loaded: boolean }) {
  const [query, filter] = useState('');
  const [category, choose] = useState('All');
  const term = query.trim().toLowerCase();
  const hits = lifecycle.filter(
    (e) =>
      (category === 'All' || category === e.category) &&
      (!term ||
        (
          e.title +
          ' ' +
          e.file.replaceAll('-', ' ') +
          ' ' +
          e.steps.map((s) => s.title + ' ' + s.body).join(' ')
        )
          .toLowerCase()
          .includes(term)),
  );
  const search = Boolean(term) || category !== 'All';
  return (
    <>
      <div className="bar">
        <h3>Live workflows</h3>
        <span className="meta">Open issues and PRs</span>
      </div>
      <div className="live-routes">
        {FLOWS.map((f) => (
          <a key={f} href={url({ flow: f })}>
            <b>{f}</b>
            <strong>{loaded ? rows.filter((r) => r.flow === f).length : '…'}</strong>
            <span>{summaries[f]}</span>
          </a>
        ))}
      </div>
      <div className="work-types">
        {KINDS.map((k) => (
          <a key={k} href={url({ kind: k })}>
            {k} <b>{loaded ? rows.filter((r) => matchesKind(r, k)).length : '…'}</b>
          </a>
        ))}
      </div>
      <div className="bar">
        <h3>AI SDLC · From request to improvement</h3>
        <a href={url({ process: 'AGENTS.md' })}>How requests are routed →</a>
      </div>
      <div className="directory-search">
        <input
          aria-label="Search AI SDLC"
          type="search"
          placeholder="Find a task, role or rule in AI SDLC"
          value={query}
          onChange={(e) => filter(e.target.value)}
        />
        {search && (
          <button
            onClick={() => {
              choose('All');
              filter('');
            }}
          >
            Clear
          </button>
        )}
      </div>
      <div className="directory-filter">
        {['All', ...new Set(lifecycle.map((e) => e.category))].map((k) => (
          <button type="button" key={k} aria-pressed={category === k} onClick={() => choose(k)}>
            {k === 'All'
              ? 'All documents'
              : k === 'Entry'
                ? 'Entry point'
                : k === 'Responsibility'
                  ? 'Responsibilities'
                  : k + 's'}{' '}
            <small>
              {k === 'All' ? lifecycle.length : lifecycle.filter((e) => e.category === k).length}
            </small>
          </button>
        ))}
      </div>
      {search ? (
        <section className="box">
          <h3>{hits.length} matching documents</h3>
          {hits.map((e) => (
            <div key={e.file} className="process-result">
              {entryLink(e.file)}
              <small>
                {e.category} · {e.steps.length}{' '}
                {e.category === 'Route' || e.category === 'Entry' ? 'conditions' : 'steps'}
              </small>
            </div>
          ))}
        </section>
      ) : (
        <>
          <div className="phases">
            {phases.map(([title, summary, tasks], i) => (
              <section key={title}>
                <div>
                  <small>0{i + 1}</small>
                  <div>
                    <h3>{title}</h3>
                    <p>{summary}</p>
                  </div>
                </div>
                <div>
                  {tasks.map((task) => {
                    const file = 'ai-sdlc/tasks/' + task + '.md';
                    return <div key={file}>{entryLink(file)}</div>;
                  })}
                </div>
              </section>
            ))}
          </div>
          <div className="bar">
            <h3>Running the factory</h3>
          </div>
          <nav className="work-types">
            <a href="?#/director">Director</a>
            <a href="?#/picker">Picker</a>
            <a href="?#/claims">Claims</a>
            <a href="?#/jobs">Jobs</a>
            <a href="?#/runs">Runs</a>
            <a href="?#/diagnostics">Diagnostics</a>
          </nav>
        </>
      )}
    </>
  );
}
export function workflowTrail(kind?: string): ReactNode {
  return (
    <nav className="workflow-trail">
      <a href="?#/workflows">← All workflows</a>
      {kind && <span>{kind}</span>}
    </nav>
  );
}
export function processExplorer(file: string, params: URLSearchParams): ReactNode {
  const entry = lookup.get(file);
  if (!entry)
    return (
      <>
        {workflowTrail()}
        <p>This document is unavailable in this build.</p>
      </>
    );
  return <ProcessDiagram key={file} entry={entry} params={params} />;
}
function ProcessDiagram({ entry, params }: { entry: ProcessEntry; params: URLSearchParams }) {
  const { file, title, category, steps, related } = entry;
  const branch = category === 'Route' || category === 'Entry';
  const modes = detailLevels;
  const detail = detailOf(params) ?? 'Overview';
  const limit = branch ? 4 : 6;
  const [index, select] = useState(0);
  const offset = Math.floor(index / limit) * limit;
  const part = steps.slice(offset, offset + limit);
  const current = steps[index];
  const points: Point[] = part.map((step, i) => ({
    id: String(i),
    title: step.title,
    subtitle: (branch ? 'Condition ' : 'Step ') + String(offset + i + 1),
    hint: step.body,
    tone: i + offset === index ? 'now' : '',
    shape: branch ? 'outcome' : 'action',
  }));
  const choose = (id: string) => {
    if (id !== 'current') select(offset + Number(id));
  };
  const checks = branch ? 'conditions' : 'steps';
  const upstream = lifecycle.filter((e) => e.steps.some((s) => s.targets.includes(file)));
  return (
    <>
      {workflowTrail(category)}
      <section className="box process-diagram">
        <div className="bar">
          <h2>{title}</h2>
          <nav aria-label="Workflow detail" className="choices">
            {modes.map((d) => (
              <a
                key={d}
                className={d === detail ? 'on' : ''}
                aria-current={d === detail ? 'page' : undefined}
                href={url({ process: file, detail: d })}
              >
                {d}
              </a>
            ))}
          </nav>
        </div>
        <p>
          {branch
            ? 'Check conditions in order. The first match decides what happens next.'
            : category === 'Responsibility'
              ? 'Check when this applies before taking action.'
              : 'Follow the listed order. Conditional steps apply only when their requirements are met.'}
        </p>
        {current && (
          <>
            <div className="bar">
              <span className="meta">
                {offset + 1}–{offset + part.length} of {steps.length} {checks}
              </span>
              {steps.length > limit && (
                <div className="choices">
                  <button disabled={offset === 0} onClick={() => select(offset - limit)}>
                    ← Previous
                  </button>
                  <button
                    disabled={offset + limit >= steps.length}
                    onClick={() => select(offset + limit)}
                  >
                    Next →
                  </button>
                </div>
              )}
            </div>
            {branch ? (
              <Canvas
                height={Math.min(410, 110 * part.length + 50)}
                choose={choose}
                data={{
                  points: [
                    { id: 'current', title, subtitle: 'First match wins', shape: 'decision' },
                    ...points,
                  ],
                  links: points.map((p) => ({ from: 'current', to: p.id, tone: p.tone ?? '' })),
                }}
              />
            ) : (
              <Sequence items={points} choose={choose} />
            )}
            <div className="branch-caption" aria-live="polite">
              <b>
                {index + 1}. {current.title}
              </b>
              {current.body !== current.title && <p>{current.body}</p>}
              <div className="work-types">
                {[...new Set(current.targets)].map((path) => (
                  <span key={path}>{entryLink(path)}</span>
                ))}
              </div>
            </div>
            {detail !== 'Overview' && (
              <section>
                <h3>{branch ? 'Conditions in evaluation order' : 'All steps'}</h3>
                {steps.map((step, i) => (
                  <div className="process-step" key={i}>
                    <button aria-pressed={index === i} onClick={() => select(i)}>
                      {i + 1}. {step.title}
                    </button>
                    {step.title !== step.body && <p>{step.body}</p>}
                    {step.targets.map((path, j) => (
                      <div key={j}>{entryLink(path)}</div>
                    ))}
                  </div>
                ))}
              </section>
            )}
          </>
        )}
        {detail === 'Advanced' && (
          <section>
            <h3>Source and connections</h3>
            <code>{file}</code>
            {upstream.length > 0 && (
              <>
                <h3>Called from</h3>
                {upstream.map((e) => (
                  <p key={e.file}>{entryLink(e.file)}</p>
                ))}
              </>
            )}
            {related.length > 0 && (
              <>
                <h3>Supporting instructions</h3>
                {related.map((path) => (
                  <p key={path}>{entryLink(path)}</p>
                ))}
              </>
            )}
          </section>
        )}
        <p className="meta">
          AI SDLC · Build snapshot · {link(source(file), 'Open repository source ↗')}
        </p>
      </section>
    </>
  );
}
