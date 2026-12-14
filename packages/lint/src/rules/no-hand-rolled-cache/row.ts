import type { CatalogueRow } from '../../catalogue.ts';
import { defineRow } from '../../internal/define-row.ts';

export const row: CatalogueRow = Object.freeze(
  defineRow({
    id: 'no-hand-rolled-cache',
    kind: 'enforce',
    severity: 'error',
    needs: 'syntax',
    fix: 'none',
    engine: 'L1+L3',
    presets: ['recommended', 'strict', 'migrate-from-effect'],
    host: ['oxlint'],
    internal: [
      { gate: 'root', level: 'error' },
      { gate: 'changed', level: 'error' },
    ],
    status: 'built',
    goal: 'A value cached with an age limit comes from memo (DL-34, QG-11)',
    messages: {
      handRolledCache: {
        what: '`{{entry}}` is returned only while its stored time `{{time}}` is younger than the clock, so this op holds a hand-written time-to-live cache, which only a cache that other processes share (a file store) may keep, with an inline disable that gives the reason (DL-368)',
        fix: 'move the load into an op factory and wrap it in `memo` from `@better-effect/cache`: `const loadUser = memo((id: string) => fetchUser(id), { key: (id) => id, ttl: 60_000 })`, where `fetchUser` returns an op',
      },
    },
    docRow: 'D1 DL-34',
  }),
);
