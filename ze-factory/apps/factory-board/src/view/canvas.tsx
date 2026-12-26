import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  Position,
  Handle,
  useReactFlow,
  ReactFlowProvider,
} from '@xyflow/react';
import type { Node, Edge, NodeProps } from '@xyflow/react';
import dagre from '@dagrejs/dagre';

export type Point = {
  id: string;
  title: string;
  subtitle?: string;
  hint?: string;
  href?: string;
  tone?: string;
  shape?: 'stage' | 'action' | 'decision' | 'outcome' | 'terminal';
};
export type Link = { from: string; to: string; label?: string; tone?: string };
type Diagram = { points: Point[]; links: Link[] };
type CardNode = Node<Point, 'card'>;

const Selection = createContext<((id: string) => void) | undefined>(undefined);
function Card({ data }: NodeProps<CardNode>) {
  const select = useContext(Selection);
  const info = (
    <>
      <b>
        {data.shape === 'decision' ? '◆ ' : ''}
        {data.title}
      </b>
      {data.subtitle && <small>{data.subtitle}</small>}
    </>
  );
  return (
    <>
      {Object.values(Position).flatMap((side) => [
        <Handle key={'t' + side} id={'t' + side} type="target" position={side} />,
        <Handle key={'s' + side} id={'s' + side} type="source" position={side} />,
      ])}
      {data.href ? (
        <a href={data.href} title={data.hint}>
          {info}
        </a>
      ) : select && data.id !== 'current' && !data.id.startsWith('to-') ? (
        <button
          type="button"
          aria-pressed={data.tone === 'now'}
          title={data.hint}
          onClick={() => select(data.id)}
        >
          {info}
        </button>
      ) : (
        <span title={data.hint}>{info}</span>
      )}
    </>
  );
}
const nodeTypes = { card: Card };
const tones: Readonly<Record<string, readonly [string, string]>> = {
  now: ['Selected', 'info'],
  current: ['In progress', 'blue'],
  past: ['Completed', 'ok'],
  observed: ['Recorded', 'ok'],
  waiting: ['Waiting', 'warn'],
  failed: ['Failed', 'bad'],
  recovery: ['Automatic repair', 'repair'],
};
export function arrange({ points, links }: Diagram): { nodes: CardNode[]; edges: Edge[] } {
  const graph = new dagre.graphlib.Graph()
    .setGraph({ rankdir: 'LR', ranksep: 54, nodesep: 16, marginx: 12, marginy: 12 })
    .setDefaultEdgeLabel(() => ({}));
  points.forEach((p) => graph.setNode(p.id, { width: 204, height: 76 }));
  links.forEach((l) => graph.setEdge(l.from, l.to));
  dagre.layout(graph);
  const linear = points.every((p, i) => p.id === String(i));
  const folded = linear && points.length >= 5;
  const director = points[0]?.id === 'refresh';
  const cols = Math.ceil(points.length / 2);
  // Fold long paths at the end of the first row to keep stage labels readable.
  const stations: Record<string, [number, number]> = {
    refresh: [0, 1],
    control: [1, 1],
    resume: [2, 1],
    pick: [3, 1],
    launch: [3, 2],
    finish: [0, 2],
    idle: [3, 0],
    drain: [1, 0],
  };
  function position(p: Point, i: number) {
    const pos = graph.node(p.id);
    if (director) {
      const [x, y] = stations[p.id]!;
      return { x: x * 250, y: y * 110 };
    }
    if (folded) return { x: (i < cols ? i : 2 * cols - i - 1) * 250, y: i < cols ? 0 : 130 };
    return { x: pos.x - 102, y: pos.y - 38 };
  }
  const nodes: CardNode[] = points.map((p, i) => ({
    id: p.id,
    type: 'card',
    data: p,
    className: ['map-card', p.shape ?? 'stage', p.tone].filter(Boolean).join(' '),
    position: position(p, i),
    ariaLabel: [p.title, p.shape, tones[p.tone ?? '']?.[0]].filter(Boolean).join(' · '),
  }));
  const edges: Edge[] = links.map((l, i) => {
    const color = 'var(--' + (tones[l.tone ?? '']?.[1] ?? 'mute') + ')';
    const a = nodes.find((n) => n.id === l.from)!.position;
    const b = nodes.find((n) => n.id === l.to)!.position;
    const [start, end] =
      a.x === b.x
        ? a.y < b.y
          ? ['bottom', 'top']
          : ['top', 'bottom']
        : a.x > b.x
          ? ['left', 'right']
          : ['right', 'left'];
    const feedback = l.from === 'idle' && l.to === 'refresh';
    return {
      id: 'edge-' + String(i),
      source: l.from,
      target: l.to,
      sourceHandle: 's' + (feedback ? 'top' : start),
      targetHandle: 't' + (feedback ? 'top' : end),
      type: feedback ? 'smoothstep' : 'default',
      style: {
        stroke: color,
        strokeWidth: l.tone ? 2.5 : 1.5,
        strokeDasharray: l.tone === 'recovery' || feedback ? '6 4' : undefined,
      },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 17, height: 17 },
      animated: l.tone === 'current',
    };
  });
  return { nodes, edges };
}
function Fit({ signature }: { signature: string }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void fitView({ padding: 0.09, maxZoom: 1.1 });
    });
    return () => cancelAnimationFrame(frame);
  }, [signature, fitView]);
  return null;
}
export function Canvas({
  data,
  choose,
  height = 365,
}: {
  data: Diagram;
  choose?: (id: string) => void;
  height?: number;
}): React.JSX.Element {
  const signature = JSON.stringify(data);
  const layoutKey = data.points.map((p) => p.id).join('|');
  const { nodes, edges } = useMemo(() => arrange(data), [signature]);
  return (
    <>
      <div className="map-frame" style={{ height }} role="group" aria-label="Interactive workflow">
        <Selection.Provider value={choose}>
          <ReactFlowProvider>
            <ReactFlow
              autoPanOnNodeFocus={false}
              nodes={nodes}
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
              <Fit signature={layoutKey} />
              <Background color="var(--line)" gap={18} />
              <Controls showInteractive={false} />
            </ReactFlow>
          </ReactFlowProvider>
        </Selection.Provider>
      </div>
      <div className="map-legend" aria-label="Diagram key">
        {[...new Set(data.points.map((p) => p.tone ?? ''))].map((t) => {
          const pair = tones[t];
          return pair ? (
            <span key={t} style={{ color: 'var(--' + pair[1] + ')' }}>
              ● {pair[0]}
            </span>
          ) : null;
        })}
      </div>
    </>
  );
}

const cycle = [
  [
    'refresh',
    'Refresh host',
    'Check local sessions',
    'Before asking for more work, the director checks the session host on this machine. It reads saved state, recovers unfinished reservations and checks whether each configured worker can run. A missing host can stop the run.',
  ],
  [
    'control',
    'Check limits',
    'Stop, drain or continue',
    'Read the stop file, team stop requests and signals. Check elapsed minutes, failure thresholds, total runs and per-worker counts. A cap stops new claims. Active work can finish until the configured drain timeout. An immediate stop starts cleanup right away.',
  ],
  [
    'resume',
    'Resume work',
    'Continue existing claims',
    'A reserved task can be preparing instructions, launching, running or finishing. Existing tasks go first. The director watches for a lost lease and checks the newest owner before continuing.',
  ],
  [
    'pick',
    'Pick for free slots',
    'Rank → check → reserve',
    'Free workers share a GitHub read. Each worker checks its own permissions, review restrictions, limits and cooldowns. The picker returns candidates. A competing claim sends the worker to the next candidate. If the result is uncertain, check ownership again before writing.',
  ],
  [
    'launch',
    'Prepare a run',
    'Isolate changes',
    'After a confirmed reservation, the director keeps the lease alive, prepares a separate Git worktree and gathers instructions and evidence for the selected step. The worker reads a text order and returns a proposed diff or a review. The director applies code changes and runs the checks. If a check fails, the worker gets the report and can send a correction.',
  ],
  [
    'finish',
    'Verify the result',
    'Release or hand off',
    'Read the worker result, check the required evidence, record the outcome and release ownership. A handoff can change stages. A failed or blocked attempt may leave the issue at the same stage. The director also runs scheduled jobs, reports activity and refreshes the runner heartbeat.',
  ],
  [
    'drain',
    'Drain & stop',
    'No new assignments',
    'Wait for active work to finish. At the cap drain deadline the director escalates to immediate stop. It releases remaining claims and job leases, reports any live claims, posts the end summary and ends the run. The local session host can keep sessions for reuse. Check the end reason before restarting.',
  ],
  [
    'idle',
    'Wait & retry',
    'No eligible candidate',
    'A free worker can have nothing it may review. Another worker may have reserved the task, checks may still be running, or a decision may be blocking it. After a successful pass the director can reconcile PR labels, even if a different slot claimed work. It checks again on a later pass.',
  ],
] as const;
export function Director(): React.JSX.Element {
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
      shape:
        id === 'control' || id === 'pick' ? 'decision' : id === 'drain' ? 'terminal' : 'action',
      tone: id === active ? 'now' : id === 'idle' ? 'waiting' : '',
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
            <button type="button" key={to} onClick={() => select(to)}>
              {to === 'drain'
                ? 'Stop requested or limit reached'
                : to === 'idle'
                  ? 'Nothing available'
                  : to === 'resume'
                    ? 'Allowed to continue'
                    : to === 'launch'
                      ? 'Claim confirmed'
                      : 'Next'}{' '}
              → {cycle.find((s) => s[0] === to)?.[1]}
            </button>
          ))}
      </div>
    </section>
  );
}

export function Sequence({
  items,
  choose,
}: {
  items: readonly Omit<Point, 'id'>[];
  choose?: (id: string) => void;
}): React.JSX.Element {
  const points = items.map((item, i) => ({ ...item, id: String(i) }));
  const links = points.slice(1).map((p, i) => ({ from: String(i), to: p.id, tone: p.tone ?? '' }));
  return (
    <Canvas
      data={{ points, links }}
      {...(choose ? { choose } : {})}
      height={points.length >= 5 ? 278 : 174}
    />
  );
}
