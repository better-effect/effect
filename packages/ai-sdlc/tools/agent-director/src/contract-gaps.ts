import { map, timeout } from '@better-effect/core';
import type { Op, TimeoutLimitError } from '@better-effect/kernel';
import { isArray, isRecord } from '@better-effect/kernel/guards';
import { HERDR_FIELD_NAMES, HERDR_METHODS } from './herdr-decode.ts';
import type { HerdrError } from './errors.ts';
import { CHECK_LIMIT_MS } from './model.ts';
import type { HerdrPort } from './ports.ts';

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

export function contractGaps(
  schema: unknown,
  methods: readonly string[],
  fields: readonly string[],
): ContractGaps {
  const seen = walk(schema);
  return {
    methods: methods.filter((name) => !seen.keys.has(name) && !seen.values.has(name)),
    fields: fields.filter((name) => !seen.keys.has(name)),
  };
}

export function checkHerdr(herdr: HerdrPort): Op<ContractGaps, HerdrError | TimeoutLimitError> {
  return timeout(
    map(herdr.schema(), (schema) => contractGaps(schema, HERDR_METHODS, HERDR_FIELD_NAMES)),
    CHECK_LIMIT_MS,
  );
}
