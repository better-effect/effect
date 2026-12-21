import { map, timeout } from '@better-effect/core';
import type { Op, TimeoutLimitError } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { CHECK_LIMIT_MS } from '@better-effect/zf-model';
import { HERDR_GENERATION } from './herdr-profile.ts';
import { CORE_FIELDS, CORE_METHODS } from './core-decode.ts';
import type { CoreError } from '@better-effect/zf-model';
import type { HostGap } from '@better-effect/zf-session-host-contract';
import type { CoreContract, HerdrPort } from './herdr-port.ts';

export const MAX_NODES = 100_000;

export interface ContractGaps {
  readonly methods: readonly string[];
  readonly fields: readonly string[];
}

interface Seen {
  readonly keys: ReadonlySet<string>;
  readonly values: ReadonlySet<string>;
}

function walk(root: unknown): Seen {
  const keys = new Set<string>();
  const values = new Set<string>();
  const stack: unknown[] = [root];
  let nodes = 0;
  while (stack.length > 0 && nodes < MAX_NODES) {
    const node = stack.pop();
    nodes += 1;
    if (typeof node === 'string') {
      values.add(node);
    } else if (isArray(node)) {
      for (const child of node) stack.push(child);
    } else if (isRecord(node)) {
      for (const [key, child] of Object.entries(node)) {
        keys.add(key);
        stack.push(child);
      }
    }
  }
  return { keys, values };
}

export interface CoreGaps extends ContractGaps {
  readonly generation: number | undefined;
}

export function coreGaps(contract: CoreContract): CoreGaps {
  const seen = walk(contract.doc);
  const offered = new Set(contract.methods);
  return {
    methods: CORE_METHODS.filter(
      (name) => !offered.has(name) || (!seen.keys.has(name) && !seen.values.has(name)),
    ),
    fields: CORE_FIELDS.filter((name) => !seen.keys.has(name)),
    generation: contract.generation === HERDR_GENERATION ? undefined : (contract.generation ?? 0),
  };
}

export function gapsOf(gaps: CoreGaps): readonly HostGap[] {
  return [
    ...(gaps.methods.length === 0
      ? []
      : [
          {
            summary: `missing methods: ${gaps.methods.join(', ')}`,
            lines: gaps.methods.map((method) => `missing method ${method}`),
          },
        ]),
    ...(gaps.fields.length === 0
      ? []
      : [
          {
            summary: `missing fields: ${gaps.fields.join(', ')}`,
            lines: gaps.fields.map((field) => `missing field ${field}`),
          },
        ]),
    ...(gaps.generation === undefined
      ? []
      : [
          {
            summary: `generation ${String(gaps.generation)}`,
            lines: [
              `generation ${String(gaps.generation)} is not generation ${String(HERDR_GENERATION)}`,
            ],
          },
        ]),
  ];
}

export function checkCore(
  core: Pick<HerdrPort, 'contract'>,
): Op<CoreGaps, CoreError | TimeoutLimitError> {
  return timeout(map(core.contract(), coreGaps), CHECK_LIMIT_MS);
}
