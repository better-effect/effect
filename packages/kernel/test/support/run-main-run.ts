import { join } from 'node:path';
import { runNode } from './node-child.ts';

const CHILD_PATH = join(import.meta.dirname, 'run-main-child.ts');

export type MainEvent = Readonly<Record<string, unknown>>;

export interface MainRun {
  readonly status: number | null;
  readonly events: readonly MainEvent[];
  readonly names: readonly string[];
  readonly printed: readonly string[];
  readonly stderr: string;
}

function isEvent(value: unknown): value is MainEvent {
  return typeof value === 'object' && value !== null;
}

function printedOf(events: readonly MainEvent[]): readonly string[] {
  const printed: unknown = events.find((event) => event['event'] === 'exit')?.['printed'];
  return Array.isArray(printed) ? printed.map((line) => String(line)) : [];
}

export function runScenario(scenario: string, argument = '', timeoutMs = 20000): MainRun {
  const child = runNode([CHILD_PATH, scenario, argument], { timeoutMs });
  const events = child.stdout
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line): unknown => JSON.parse(line))
    .filter(isEvent);
  return {
    status: child.status,
    events,
    names: events.map((event) => String(event['event'])),
    printed: printedOf(events),
    stderr: child.stderr,
  };
}

export function eventsNamed(run: MainRun, name: string): readonly MainEvent[] {
  return run.events.filter((event) => event['event'] === name);
}
