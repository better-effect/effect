import { useState } from 'react';
import type { ReactNode } from 'react';
import { lifecycle } from '../model/lifecycle.ts';
import type { ProcessEntry } from '../model/lifecycle.ts';
import { FLOWS, KINDS } from '@better-effect/tools-pick/workflows';
import { matchesKind } from '../model/workflow.ts';
import type { Flow } from '@better-effect/tools-pick/workflows';
import type { WorkRow } from '../model/workflow.ts';
import { entryLink, isBranch, url } from './process-diagram.tsx';

export { processExplorer, workflowTrail } from './process-diagram.tsx';

type Phase = readonly [title: string, summary: string, tasks: readonly string[]];
const phases: readonly Phase[] = Object.freeze([
  Object.freeze([
    'Requests & discovery',
    'Capture a request, research a question or agree on a missing process.',
    Object.freeze([
      'record-a-request',
      'research-a-question',
      'plan-a-task-for-an-unknown-request',
    ] as const),
  ] as const),
  Object.freeze([
    'Decisions & specifications',
    'Resolve questions with the owner and bring names and specs into agreement.',
    Object.freeze(['run-the-question-desk', 'run-a-naming-pass', 'sync-the-specs'] as const),
  ] as const),
  Object.freeze([
    'Delivery & verification',
    'Take a work order, implement a change and review the pull request.',
    Object.freeze([
      'work-a-named-item',
      'work-a-work-order',
      'check-a-change-in-green',
      'check-the-special-parts-of-a-pr',
      'explain-a-blocked-pr',
    ] as const),
  ] as const),
  Object.freeze([
    'Operations & recovery',
    'Maintain the queue, monitor sessions and investigate recurring failures.',
    Object.freeze([
      'work-a-job-order',
      'run-a-sweep',
      'triage-the-backlog',
      'watch-the-team',
      'heal-the-process',
    ] as const),
  ] as const),
  Object.freeze([
    'Process improvement',
    'Update instructions, check the process and learn from recorded runs.',
    Object.freeze([
      'maintain-the-process-docs',
      'validate-the-process',
      'polish-the-process',
    ] as const),
  ] as const),
]);
const summaries: Readonly<Record<Flow, string>> = Object.freeze({
  Delivery: 'From intake to merge',
  Process: 'Workflow changes and checks',
  Decision: 'Review and owner approval',
  'System change': 'Protected changes and human merge',
  Tracking: 'Epics and linked tasks',
  Unclassified: 'Missing or unclear routing',
});
function guideLink(): ReactNode {
  const entry = lifecycle.find((e) => e.category === 'Entry');
  const title = 'How requests are routed →';
  return entry ? <a href={url({ process: entry.file })}>{title}</a> : <span>{title}</span>;
}
function taskLink(task: string): ReactNode {
  const words = task.replaceAll('-', ' ');
  const entry = lifecycle.find(
    (e) =>
      e.category === 'Task' && (e.file.endsWith(`/${task}.md`) || e.title.toLowerCase() === words),
  );
  return entry ? entryLink(entry.file) : <span>{words}</span>;
}
function matchesTerm(entry: ProcessEntry, term: string): boolean {
  const body = entry.steps.map((step) => `${step.title} ${step.body}`).join(' ');
  const words = `${entry.title} ${entry.file.replaceAll('-', ' ')} ${body}`;
  return words.toLowerCase().includes(term);
}
function categoryLabel(category: string): string {
  if (category === 'All') return 'All documents';
  if (category === 'Entry') return 'Entry point';
  return category === 'Responsibility' ? 'Responsibilities' : `${category}s`;
}
function categorySize(category: string): number {
  if (category === 'All') return lifecycle.length;
  return lifecycle.filter((e) => e.category === category).length;
}
function searchResults(hits: readonly ProcessEntry[]): ReactNode {
  return (
    <section className="box">
      <h3>{hits.length} matching documents</h3>
      {hits.map((e) => (
        <div key={e.file} className="process-result">
          {entryLink(e.file)}
          <small>
            {e.category} · {e.steps.length} {isBranch(e) ? 'conditions' : 'steps'}
          </small>
        </div>
      ))}
    </section>
  );
}
function directory(): ReactNode {
  return (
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
              {tasks.map((task) => (
                <div key={task}>{taskLink(task)}</div>
              ))}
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
  );
}
interface WorkflowHomeProps {
  readonly rows: readonly WorkRow[];
  readonly loaded: boolean;
}
const WorkflowHome = ({ rows, loaded }: WorkflowHomeProps): React.JSX.Element => {
  const [query, filter] = useState('');
  const [category, choose] = useState('All');
  const term = query.trim().toLowerCase();
  const hits = lifecycle.filter(
    (e) => (category === 'All' || category === e.category) && matchesTerm(e, term),
  );
  const search = term !== '' || category !== 'All';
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
        {guideLink()}
      </div>
      <div className="directory-search">
        <input
          aria-label="Search AI SDLC"
          type="search"
          placeholder="Find a task, role or rule in AI SDLC"
          value={query}
          onChange={(e) => {
            filter(e.target.value);
          }}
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
          <button
            type="button"
            key={k}
            aria-pressed={category === k}
            onClick={() => {
              choose(k);
            }}
          >
            {categoryLabel(k)} <small>{categorySize(k)}</small>
          </button>
        ))}
      </div>
      {search ? searchResults(hits) : directory()}
    </>
  );
};
export function workflowHome(rows: readonly WorkRow[], loaded: boolean): ReactNode {
  return <WorkflowHome rows={rows} loaded={loaded} />;
}
