import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  Position,
  Handle,
  ReactFlowProvider,
} from '@xyflow/react';
import type { Node, Edge, NodeProps } from '@xyflow/react';
import dagre from '@dagrejs/dagre';

export interface Point {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly hint?: string;
  readonly href?: string;
  readonly tone?: string;
  readonly shape?: 'stage' | 'action' | 'decision' | 'outcome' | 'terminal';
}
export interface Link {
  readonly from: string;
  readonly to: string;
  readonly label?: string;
  readonly tone?: string;
}
interface Diagram {
  readonly points: readonly Point[];
  readonly links: readonly Link[];
}
interface Spot {
  readonly x: number;
  readonly y: number;
}
type CardNode = Node<
  { readonly point: Point; readonly choose?: ((id: string) => void) | undefined },
  'card'
>;

const CARD_WIDTH = 204;
const CARD_HEIGHT = 76;
const COLUMN_WIDTH = 250;
const STATION_HEIGHT = 110;
const FOLDED_ROW_HEIGHT = 130;
const FOLD_FROM = 5;

function filled(text: string | undefined): boolean {
  return text !== undefined && text !== '';
}
function contentOf({ point, choose }: CardNode['data']): React.JSX.Element {
  const info = (
    <>
      <b>
        {point.shape === 'decision' ? '◆ ' : ''}
        {point.title}
      </b>
      {filled(point.subtitle) && <small>{point.subtitle}</small>}
    </>
  );
  if (filled(point.href))
    return (
      <a href={point.href} title={point.hint}>
        {info}
      </a>
    );
  if (choose === undefined || point.id === 'current' || point.id.startsWith('to-'))
    return <span title={point.hint}>{info}</span>;
  return (
    <button
      type="button"
      aria-pressed={point.tone === 'now'}
      title={point.hint}
      onClick={() => {
        choose(point.id);
      }}
    >
      {info}
    </button>
  );
}
const Card = ({ data }: NodeProps<CardNode>): React.JSX.Element => (
  <>
    {Object.values(Position).flatMap((side) => [
      <Handle key={`t${side}`} id={`t${side}`} type="target" position={side} />,
      <Handle key={`s${side}`} id={`s${side}`} type="source" position={side} />,
    ])}
    {contentOf(data)}
  </>
);
const nodeTypes = Object.freeze({ card: Card });
const tones: Readonly<Record<string, readonly [string, string]>> = Object.freeze({
  now: Object.freeze(['Selected', 'info'] as const),
  current: Object.freeze(['In progress', 'blue'] as const),
  past: Object.freeze(['Completed', 'ok'] as const),
  observed: Object.freeze(['Recorded', 'ok'] as const),
  waiting: Object.freeze(['Waiting', 'warn'] as const),
  failed: Object.freeze(['Failed', 'bad'] as const),
  recovery: Object.freeze(['Automatic repair', 'repair'] as const),
});
function toneOf(tone: string | undefined): readonly [string, string] | undefined {
  return tones[tone ?? ''];
}
function colorOf(tone: string | undefined): string {
  return `var(--${toneOf(tone)?.[1] ?? 'mute'})`;
}
type Station = readonly [column: number, row: number];
const stations: ReadonlyMap<string, Station> = new Map<string, Station>([
  ['refresh', [0, 1]],
  ['control', [1, 1]],
  ['resume', [2, 1]],
  ['pick', [3, 1]],
  ['launch', [3, 2]],
  ['finish', [0, 2]],
  ['idle', [3, 0]],
  ['drain', [1, 0]],
]);
function isSpot(value: unknown): value is Spot {
  return (
    typeof value === 'object' &&
    value !== null &&
    'x' in value &&
    'y' in value &&
    Number.isFinite(value.x) &&
    Number.isFinite(value.y)
  );
}
function cornerOf(center: unknown): Spot {
  if (!isSpot(center)) return { x: 0, y: 0 };
  return { x: center.x - CARD_WIDTH / 2, y: center.y - CARD_HEIGHT / 2 };
}
function foldedSpot(index: number, columns: number): Spot {
  if (index < columns) return { x: index * COLUMN_WIDTH, y: 0 };
  return { x: (2 * columns - index - 1) * COLUMN_WIDTH, y: FOLDED_ROW_HEIGHT };
}
function centersOf({ points, links }: Diagram): (id: string) => unknown {
  const graph = new dagre.graphlib.Graph()
    .setGraph({ rankdir: 'LR', ranksep: 54, nodesep: 16, marginx: 12, marginy: 12 })
    .setDefaultEdgeLabel(() => ({}));
  const ids = new Set(points.map((point) => point.id));
  for (const id of ids) graph.setNode(id, { width: CARD_WIDTH, height: CARD_HEIGHT });
  for (const { from, to } of links) if (ids.has(from) && ids.has(to)) graph.setEdge(from, to);
  dagre.layout(graph);
  return (id): unknown => graph.node(id);
}
function spotsOf(diagram: Diagram): (point: Point, index: number) => Spot {
  const { points } = diagram;
  const centerOf = centersOf(diagram);
  const columns = Math.ceil(points.length / 2);
  const folded =
    points.length >= FOLD_FROM && points.every((point, index) => point.id === String(index));
  const director = points[0]?.id === 'refresh';
  return ({ id }, index) => {
    const station = director ? stations.get(id) : undefined;
    if (station) return { x: station[0] * COLUMN_WIDTH, y: station[1] * STATION_HEIGHT };
    return folded ? foldedSpot(index, columns) : cornerOf(centerOf(id));
  };
}
function sidesOf(source: Spot, target: Spot): readonly [string, string] {
  if (source.x > target.x) return ['left', 'right'];
  if (source.x < target.x) return ['right', 'left'];
  return source.y < target.y ? ['bottom', 'top'] : ['top', 'bottom'];
}
function edgeOf(link: Link, index: number, [start, end]: readonly [string, string]): Edge {
  const feedback = link.from === 'idle' && link.to === 'refresh';
  const color = colorOf(link.tone);
  return {
    id: `edge-${String(index)}`,
    source: link.from,
    target: link.to,
    sourceHandle: `s${feedback ? 'top' : start}`,
    targetHandle: `t${feedback ? 'top' : end}`,
    type: feedback ? 'smoothstep' : 'default',
    style: {
      stroke: color,
      strokeWidth: filled(link.tone) ? 2.5 : 1.5,
      strokeDasharray: link.tone === 'recovery' || feedback ? '6 4' : undefined,
    },
    markerEnd: { type: MarkerType.ArrowClosed, color, width: 17, height: 17 },
    animated: link.tone === 'current',
  };
}
export function arrange({ points, links }: Diagram): { nodes: CardNode[]; edges: Edge[] } {
  const spotOf = spotsOf({ points, links });
  const nodes = points.map((point, index): CardNode => ({
    id: point.id,
    type: 'card',
    data: { point },
    className: ['map-card', point.shape ?? 'stage', point.tone].filter(Boolean).join(' '),
    position: spotOf(point, index),
    ariaLabel: [point.title, point.shape, toneOf(point.tone)?.[0]].filter(Boolean).join(' · '),
  }));
  const edges = links.flatMap((link, index): Edge[] => {
    const source = nodes.find((node) => node.id === link.from)?.position;
    const target = nodes.find((node) => node.id === link.to)?.position;
    return source && target ? [edgeOf(link, index, sidesOf(source, target))] : [];
  });
  return { nodes, edges };
}
interface CanvasProps {
  readonly data: Diagram;
  readonly choose?: ((id: string) => void) | undefined;
  readonly height?: number;
}
export const Canvas = ({ data, choose, height = 365 }: CanvasProps): React.JSX.Element => {
  const signature = JSON.stringify(data);
  const layoutKey = data.points.map((point) => point.id).join('|');
  const { nodes, edges } = useMemo(() => arrange(data), [signature]);
  const newest = useRef(choose);
  useEffect(() => {
    newest.current = choose;
  }, [choose]);
  const selectable = choose !== undefined;
  const cards = useMemo(() => {
    if (!selectable) return nodes;
    const select = (id: string): void => {
      newest.current?.(id);
    };
    return nodes.map((node): CardNode => ({ ...node, data: { ...node.data, choose: select } }));
  }, [nodes, selectable]);
  return (
    <>
      <div className="map-frame" style={{ height }} role="group" aria-label="Interactive workflow">
        <ReactFlowProvider key={layoutKey}>
          <ReactFlow
            autoPanOnNodeFocus={false}
            nodes={cards}
            edges={edges}
            nodeTypes={nodeTypes}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            zoomOnScroll={false}
            preventScrolling={false}
            fitView
            fitViewOptions={{ padding: 0.09, maxZoom: 1.1 }}
            minZoom={0.12}
            maxZoom={2}
            nodesFocusable={false}
            edgesFocusable={false}
          >
            <Background color="var(--line)" gap={18} />
            <Controls showInteractive={false} />
          </ReactFlow>
        </ReactFlowProvider>
      </div>
      <div className="map-legend" aria-label="Diagram key">
        {[...new Set(data.points.map((point) => point.tone ?? ''))].map((tone) => {
          const pair = toneOf(tone);
          return pair ? (
            <span key={tone} style={{ color: colorOf(tone) }}>
              ● {pair[0]}
            </span>
          ) : null;
        })}
      </div>
    </>
  );
};

const cycle = Object.freeze([
  Object.freeze([
    'refresh',
    'Refresh host',
    'Check local sessions',
    'Before asking for more work, the director checks the session host on this machine. It reads saved state, recovers unfinished reservations and checks whether each configured worker can run. A missing host can stop the run.',
  ] as const),
  Object.freeze([
    'control',
    'Check limits',
    'Stop, drain or continue',
    'Read the stop file, team stop requests and signals. Check elapsed minutes, failure thresholds, total runs and per-worker counts. A cap stops new claims. Active work can finish until the configured drain timeout. An immediate stop starts cleanup right away.',
  ] as const),
  Object.freeze([
    'resume',
    'Resume work',
    'Continue existing claims',
    'A reserved task can be preparing instructions, launching, running or finishing. Existing tasks go first. The director watches for a lost lease and checks the newest owner before continuing.',
  ] as const),
  Object.freeze([
    'pick',
    'Pick for free slots',
    'Rank → check → reserve',
    'Free workers share a GitHub read. Each worker checks its own permissions, review restrictions, limits and cooldowns. The picker returns candidates. A competing claim sends the worker to the next candidate. If the result is uncertain, check ownership again before writing.',
  ] as const),
  Object.freeze([
    'launch',
    'Prepare a run',
    'Isolate changes',
    'After a confirmed reservation, the director keeps the lease alive, prepares a separate Git worktree and gathers instructions and evidence for the selected step. The worker reads a text order and returns a proposed diff or a review. The director applies code changes and runs the checks. If a check fails, the worker gets the report and can send a correction.',
  ] as const),
  Object.freeze([
    'finish',
    'Verify the result',
    'Release or hand off',
    'Read the worker result, check the required evidence, record the outcome and release ownership. A handoff can change stages. A failed or blocked attempt may leave the issue at the same stage. The director also runs scheduled jobs, reports activity and refreshes the runner heartbeat.',
  ] as const),
  Object.freeze([
    'drain',
    'Drain & stop',
    'No new assignments',
    'Wait for active work to finish. At the cap drain deadline the director escalates to immediate stop. It releases remaining claims and job leases, reports any live claims, posts the end summary and ends the run. The local session host can keep sessions for reuse. Check the end reason before restarting.',
  ] as const),
  Object.freeze([
    'idle',
    'Wait & retry',
    'No eligible candidate',
    'A free worker can have nothing it may review. Another worker may have reserved the task, checks may still be running, or a decision may be blocking it. After a successful pass the director can reconcile PR labels, even if a different slot claimed work. It checks again on a later pass.',
  ] as const),
] as const);
const branchTexts: Readonly<Record<string, string>> = Object.freeze({
  drain: 'Stop requested or limit reached',
  idle: 'Nothing available',
  resume: 'Allowed to continue',
  launch: 'Claim confirmed',
});
function stepShape(id: string): 'action' | 'decision' | 'terminal' {
  if (id === 'control' || id === 'pick') return 'decision';
  return id === 'drain' ? 'terminal' : 'action';
}
function stepTone(id: string, active: string): string {
  if (id === active) return 'now';
  return id === 'idle' ? 'waiting' : '';
}
export const Director = (): React.JSX.Element => {
  const [active, select] = useState('control');
  const step = cycle.find((s) => s[0] === active) ?? cycle[0];
  const links = [
    ['refresh', 'control'],
    ['control', 'resume'],
    ['control', 'drain'],
    ['resume', 'pick'],
    ['pick', 'idle'],
    ['pick', 'launch'],
    ['launch', 'finish'],
    ['finish', 'refresh'],
    ['idle', 'refresh'],
  ] as const;
  const data = {
    points: cycle.map(([id, title, subtitle]): Point => ({
      id,
      title,
      subtitle,
      shape: stepShape(id),
      tone: stepTone(id, active),
    })),
    links: links.map(([from, to]) => ({ from, to, tone: from === active ? 'now' : '' })),
  };
  return (
    <section className="director-explorer">
      <h3>Agent director loop</h3>
      <p>
        Select a step to see what the director does on one machine. Each machine repeats this loop
        independently.
      </p>
      <Canvas data={data} choose={select} height={350} />
      <div className="explain-step" aria-live="polite">
        <b>{step[1]}</b>
        <p>{step[3]}</p>
        {links
          .filter(([from]) => from === active)
          .map(([, to]) => (
            <button
              type="button"
              key={to}
              onClick={() => {
                select(to);
              }}
            >
              {branchTexts[to] ?? 'Next'} → {cycle.find((s) => s[0] === to)?.[1]}
            </button>
          ))}
      </div>
    </section>
  );
};

interface SequenceProps {
  readonly items: readonly Omit<Point, 'id'>[];
  readonly choose?: (id: string) => void;
}
export const Sequence = ({ items, choose }: SequenceProps): React.JSX.Element => {
  const points = items.map((item, i) => ({ ...item, id: String(i) }));
  const links = points.slice(1).map((p, i) => ({ from: String(i), to: p.id, tone: p.tone ?? '' }));
  return (
    <Canvas
      data={{ points, links }}
      choose={choose}
      height={points.length >= FOLD_FROM ? 278 : 174}
    />
  );
};
