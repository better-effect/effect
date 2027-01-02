export const INDEXED_DB_CALLS: readonly (readonly [string, string])[] = [
  ['[NLC-5758-1] the global factory opens a database (valid)', "indexedDB.open('db');"],
  [
    '[NLC-5758-2] the global holder supplies the factory (valid)',
    "globalThis.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-3] a parameter supplies the factory (valid)',
    "export const a = (host: Host) => host.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-4] the store captures its host across callbacks (valid)',
    "import { airlockSync } from '@better-effect/kernel'; export function store(port: Host) { return airlockSync(() => { const opened = async () => port.indexedDB.open(DATABASE, VERSION); return opened; }, classify); }",
  ],
  [
    '[NLC-5758-5] a literal computed key selects the factory (valid)',
    "export const a = (port: Host) => port['indexedDB']['open']('db');",
  ],
  [
    '[NLC-5758-6] optional calls preserve the parameter binding (valid)',
    "export const a = (port?: Host) => port?.indexedDB?.open?.('db');",
  ],
  [
    '[NLC-5758-7] wrappers preserve the host, factory and method (valid)',
    "export const a = (port: Host) => (((port as Host)!.indexedDB satisfies IDBFactory)!.open!)('db');",
  ],
  [
    '[NLC-5758-8] one IDB method suffices in a mixed file (valid)',
    "export const a = (port: Host) => [port.fetch(), port.indexedDB.deleteDatabase('db')];",
  ],
  [
    '[NLC-5758-9] a comment separates the holder and member (valid)',
    "void self/**/['indexedDB'].open('db');",
  ],
  [
    '[NLC-5758-10] a nested and repeated method call qualifies (valid)',
    "export const a = (h: Host) => [h.indexedDB.cmp(h.indexedDB.open('db'), 1), h.indexedDB.open('b')];",
  ],
  [
    '[NLC-5758-11] a static template key selects the factory (valid)',
    "export const a = (port: Host) => port[`indexedDB`].open('db');",
  ],
  [
    '[NLC-5758-42] a default value keeps the parameter injectable (valid)',
    "export const a = (host: Host = globalThis) => host.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-43] a destructured host with a default stays a parameter (valid)',
    "export const a = ({ host = globalThis }: Deps) => host.indexedDB.open('db');",
  ],
  [
    '[NLC-5758-44] a write to an inner namesake leaves the parameter alone (valid)',
    "export function a(host: Host) { { let host = 1; host = 2; } return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-45] a write to another member keeps the injected factory (valid)',
    "export function a(host: Host) { host.label = 'x'; return host.indexedDB.open('db'); }",
  ],
  [
    '[NLC-5758-46] a constructor parameter property supplies the factory (valid)',
    "export class A { constructor(private host: Host) { host.indexedDB.open('db'); } }",
  ],
];
