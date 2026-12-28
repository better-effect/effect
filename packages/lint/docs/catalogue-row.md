# CatalogueRow

One rule in the catalogue, with its presets, hosts, severity and messages.

```dts
export interface CatalogueRow {
    readonly id: string;
    readonly kind: RuleKind;
    readonly goal: string;
    readonly severity: 'error' | 'warn';
    readonly needs: RuleNeeds;
    readonly fix: RuleFix;
    readonly engine: RuleEngine;
    readonly presets: readonly PresetName[];
    readonly host: readonly LintHost[];
    readonly requires?: readonly CompilerFlagNeed[];
    readonly messages: Readonly<Record<string, CatalogueMessage>>;
    readonly status: 'built' | 'backlog';
    readonly renamedFrom?: string;
    readonly docRow: string;
}
```

## Examples

`CatalogueRow` describes one rule of the lint catalogue: its id, its severity, whether it has an automatic fix, and the messages it reports. Each message has two parts: `what` is wrong and how to `fix` it. Get a row with `rowOf`.

```ts
import { strict as assert } from 'node:assert';
import { rowOf } from '@better-effect/lint';
import type { CatalogueRow } from '@better-effect/lint';

const describeRow = (row: CatalogueRow): string =>
  `${row.id}: ${row.severity}, fix: ${row.fix}, status: ${row.status}`;

const row = rowOf('no-floating-op');
assert.ok(row !== undefined);

console.log(describeRow(row));
assert.equal(describeRow(row), 'no-floating-op: error, fix: fix, status: built');

for (const message of Object.values(row.messages)) {
  console.log(`${message.what}. Fix: ${message.fix}`);
}
assert.ok(Object.keys(row.messages).length > 0);
```
