import { detailLevels, detailOf } from './detail.ts';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { lifecycle } from '../model/lifecycle.ts';
import type { ProcessEntry, ProcessStep } from '../model/lifecycle.ts';
import { BOARD_CONFIG } from '../config.ts';
import { Canvas, Sequence } from './canvas.tsx';
import type { Point } from './canvas.tsx';
import { link } from './ui.tsx';

const lookup: ReadonlyMap<string, ProcessEntry> = new Map(
  lifecycle.map((entry) => [entry.file, entry]),
);
export function url(params: Record<string, string>): string {
  return `?${new URLSearchParams(params).toString()}#/workflows`;
}
function source(file: string): string {
  return `https://github.com/${BOARD_CONFIG.repo}/blob/HEAD/${file}`;
}
export function entryLink(file: string): ReactNode {
  const entry = lookup.get(file);
  if (entry) return <a href={url({ process: file })}>{entry.title}</a>;
  const name = file.split('/').at(-1) ?? file;
  return link(source(file), `${name.replace(/\.md$/u, '').replaceAll('-', ' ')} ↗`);
}
export function isBranch({ category }: ProcessEntry): boolean {
  return category === 'Route' || category === 'Entry';
}
export function workflowTrail(kind = ''): ReactNode {
  return (
    <nav className="workflow-trail">
      <a href="?#/workflows">← All workflows</a>
      {kind !== '' && <span>{kind}</span>}
    </nav>
  );
}
function introOf(entry: ProcessEntry): string {
  if (isBranch(entry))
    return 'Check conditions in order. The first match decides what happens next.';
  return entry.category === 'Responsibility'
    ? 'Check when this applies before taking action.'
    : 'Follow the listed order. Conditional steps apply only when their requirements are met.';
}
interface StepsProps {
  readonly entry: ProcessEntry;
  readonly index: number;
  readonly select: (index: number) => void;
}
interface PageProps extends StepsProps {
  readonly offset: number;
  readonly limit: number;
}
const Pager = ({ entry, select, offset, limit }: PageProps): React.JSX.Element => {
  const total = entry.steps.length;
  return (
    <div className="bar">
      <span className="meta">
        {offset + 1}–{Math.min(offset + limit, total)} of {total}{' '}
        {isBranch(entry) ? 'conditions' : 'steps'}
      </span>
      {total > limit && (
        <div className="choices">
          <button
            disabled={offset === 0}
            onClick={() => {
              select(offset - limit);
            }}
          >
            ← Previous
          </button>
          <button
            disabled={offset + limit >= total}
            onClick={() => {
              select(offset + limit);
            }}
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
};
function pointsOf({ entry, index, offset, limit }: PageProps): readonly Point[] {
  const branch = isBranch(entry);
  return entry.steps.slice(offset, offset + limit).map((step, i): Point => ({
    id: String(i),
    title: step.title,
    subtitle: `${branch ? 'Condition' : 'Step'} ${String(offset + i + 1)}`,
    hint: step.body,
    tone: i + offset === index ? 'now' : '',
    shape: branch ? 'outcome' : 'action',
  }));
}
const StepMap = (props: PageProps): React.JSX.Element => {
  const { entry, select, offset } = props;
  const points = pointsOf(props);
  const choose = (id: string): void => {
    if (id !== 'current') select(offset + Number(id));
  };
  if (!isBranch(entry)) return <Sequence items={points} choose={choose} />;
  const start: Point = {
    id: 'current',
    title: entry.title,
    subtitle: 'First match wins',
    shape: 'decision',
  };
  return (
    <Canvas
      height={Math.min(410, 110 * points.length + 50)}
      choose={choose}
      data={{
        points: [start, ...points],
        links: points.map((p) => ({ from: 'current', to: p.id, tone: p.tone ?? '' })),
      }}
    />
  );
};
function stepCaption(step: ProcessStep, index: number): ReactNode {
  return (
    <div className="branch-caption" aria-live="polite">
      <b>
        {index + 1}. {step.title}
      </b>
      {step.body !== step.title && <p>{step.body}</p>}
      <div className="work-types">
        {[...new Set(step.targets)].map((path) => (
          <span key={path}>{entryLink(path)}</span>
        ))}
      </div>
    </div>
  );
}
const StepList = ({ entry, index, select }: StepsProps): React.JSX.Element => (
  <section>
    <h3>{isBranch(entry) ? 'Conditions in evaluation order' : 'All steps'}</h3>
    {entry.steps.map((step, i) => (
      <div className="process-step" key={i}>
        <button
          aria-pressed={index === i}
          onClick={() => {
            select(i);
          }}
        >
          {i + 1}. {step.title}
        </button>
        {step.title !== step.body && <p>{step.body}</p>}
        {step.targets.map((path, j) => (
          <div key={j}>{entryLink(path)}</div>
        ))}
      </div>
    ))}
  </section>
);
function linkGroup(title: string, files: readonly string[]): ReactNode {
  if (files.length === 0) return null;
  return (
    <>
      <h3>{title}</h3>
      {files.map((file) => (
        <p key={file}>{entryLink(file)}</p>
      ))}
    </>
  );
}
function connections({ file, related }: ProcessEntry): ReactNode {
  const upstream = lifecycle.filter((e) => e.steps.some((s) => s.targets.includes(file)));
  return (
    <section>
      <h3>Source and connections</h3>
      <code>{file}</code>
      {linkGroup(
        'Called from',
        upstream.map((e) => e.file),
      )}
      {linkGroup('Supporting instructions', related)}
    </section>
  );
}
interface ProcessDiagramProps {
  readonly entry: ProcessEntry;
  readonly params: URLSearchParams;
}
const ProcessDiagram = ({ entry, params }: ProcessDiagramProps): React.JSX.Element => {
  const { file, title, category, steps } = entry;
  const detail = detailOf(params) ?? 'Overview';
  const limit = isBranch(entry) ? 4 : 6;
  const [index, select] = useState(0);
  const offset = Math.floor(index / limit) * limit;
  const current = steps[index];
  const page = { entry, index, select, offset, limit };
  return (
    <>
      {workflowTrail(category)}
      <section className="box process-diagram">
        <div className="bar">
          <h2>{title}</h2>
          <nav aria-label="Workflow detail" className="choices">
            {detailLevels.map((d) => (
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
        <p>{introOf(entry)}</p>
        {current && (
          <>
            <Pager {...page} />
            <StepMap {...page} />
            {stepCaption(current, index)}
            {detail !== 'Overview' && <StepList entry={entry} index={index} select={select} />}
          </>
        )}
        {detail === 'Advanced' && connections(entry)}
        <p className="meta">
          AI SDLC · Build snapshot · {link(source(file), 'Open repository source ↗')}
        </p>
      </section>
    </>
  );
};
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
