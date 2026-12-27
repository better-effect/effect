import type { JSONValue } from '@better-effect/zf-model';

export const TOP_NAMES = 30;

interface Row {
  count: number;
  ms: number;
}
export interface OpTally {
  readonly add: (name: string, ms: number) => void;
  readonly take: () => Readonly<Record<string, JSONValue>> | undefined;
}

function tenths(value: number): number {
  return Math.round(value * 10) / 10;
}

export function opTally(): OpTally {
  let rows = new Map<string, Row>();
  return {
    add: (name, ms) => {
      const row = rows.get(name);
      if (row === undefined) {
        rows.set(name, { count: 1, ms });
        return;
      }
      row.count += 1;
      row.ms += ms;
    },
    take: () => {
      if (rows.size === 0) return undefined;
      const listed = [...rows].toSorted(([, a], [, b]) => b.count - a.count);
      rows = new Map();
      return {
        ops: listed.reduce((sum, [, row]) => sum + row.count, 0),
        names: listed.length,
        top: listed.slice(0, TOP_NAMES).map(([name, row]) => [name, row.count, tenths(row.ms)]),
      };
    },
  };
}
