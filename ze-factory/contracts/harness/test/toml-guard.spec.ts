import { describe, expect, it } from '@rstest/core';
import { ok, run } from '@better-effect/kernel';
import {
  holdsToml,
  isOwned,
  parseToml,
  rewriteProblem,
  rewriteRefusal,
  rewriteToml,
  stillThere,
  sameOwned,
  tomlAt,
  tomlText,
} from '../src/otel/index.ts';
import type { OwnedKeys } from '../src/otel/index.ts';
import { memorySystem } from '../src/testkit/index.ts';

const OWNED: OwnedKeys = [
  { path: ['otel'] },
  { path: ['skills', 'ignore'] },
  { path: ['list', 'entries'], entry: { texts: ['path'], fixed: { enabled: false } } },
];
const FILE = '/config.toml';
const CLASH = 'clashes with a setting of the director';
const LOST = 'lose or change an own setting';

function problem(before: string, after: string): string | undefined {
  return rewriteProblem({ before, after, owned: OWNED });
}

describe('toml guard: unit tests generated from this BDD description: Given the text of a harness config before and after a rewrite, When the guard compares them, Then an owned key may come, change and go (TGD-01), each spelling of the same value is equal (TGD-02), a lost, moved, changed or added own key is a problem (TGD-03), an old or new text that is no valid TOML is a problem that shows no text of the file (TGD-04), only whole entries of the director are owned in a list (TGD-05), a refused rewrite writes nothing (TGD-06), the test of the wanted keys reads values and not lines (TGD-07), and a text with hostile characters is escaped (TGD-08), and a value is found by its key path and a listed item only while it is there (TGD-09)', () => {
  it('[TGD-01] an owned key may come, change and go, with the table that only it filled (valid)', () => {
    const own = 'a = 1\n[skills]\npaths = []\n';
    expect(problem(own, `${own}ignore = ["x"]\n[otel]\nb = 1\n`)).toBeUndefined();
    expect(problem('[otel]\nb = 1', 'otel = { c = 2 }')).toBeUndefined();
    expect(problem('[skills]\nignore = []\n[otel.x]\na = 1', '')).toBeUndefined();
  });

  it('[TGD-02] dotted, quoted and inline keys, CRLF and the order make no difference (valid)', () => {
    const table = '[a]\nb = 1\n["c d"]\ne = [\n  "x", # note\n  "y",\n]\n';
    expect(problem(table, '"c d" = { e = ["x", "y"] }\na."b" = 1')).toBeUndefined();
    expect(problem(table, table.replaceAll('\n', '\r\n'))).toBeUndefined();
    expect(problem('a = 1\r', 'a = 1')).toBeUndefined();
  });

  it('[TGD-03] a lost, moved, changed or added own key is a problem (invalid)', () => {
    const cases = [
      ['model = "x"\n[otel]\na = 1', '[otel]\na = 1'],
      ['[plugins]\npaths = []', 'paths = []'],
      ['a = 1', 'a = 2'],
      ['a = 1', 'a = 1.0'],
      ['a = 9007199254740993', 'a = 9007199254740992'],
      ['a = """\nx\n# >>> mark\ny"""', 'a = """\nx\ny"""'],
      ['a = 1', 'a = 1\nb = 1'],
      ['[skills]\nignore = []\npaths = []', '[skills]\nignore = []'],
      ['skills = 1', ''],
    ] as const;
    for (const [before, after] of cases) expect(problem(before, after)).toContain(LOST);
  });

  it('[TGD-04] a text that is no valid TOML is a problem, and the message shows no text of the file (invalid, exceptional)', () => {
    expect(problem('a = 1\ntoken = "hidden', 'a = 1')).toBe('it is no valid TOML (line 2)');
    expect(problem('["otel"]\na = 1', '["otel"]\na = 1\n[otel]\nb = 1')).toContain(CLASH);
    expect(problem('list.entries = []', 'list.entries = []\n[[list.entries]]\na = 1')).toContain(
      CLASH,
    );
    expect(parseToml('a = 1\na = 2').kind).toBe('failure');
  });

  it('[TGD-05] an entry with an other key set or an other value belongs to the person (valid, invalid)', () => {
    const ours = '[[list.entries]]\npath = "/x"\nenabled = false\n';
    const mine = '[[list.entries]]\nname = "own"\n';
    expect(problem(`${ours}${mine}`, mine)).toBeUndefined();
    expect(problem(mine, `${mine}${ours}${ours}`)).toBeUndefined();
    expect(problem(ours, '')).toBeUndefined();
    expect(problem(`${ours}${mine}`, ours)).toContain(LOST);
    expect(problem(`${ours}extra = 1`, '')).toContain(LOST);
    expect(problem(ours.replace('false', 'true'), '')).toContain(LOST);
    expect(problem(ours.replace('"/x"', '1'), '')).toContain(LOST);
    expect(problem('list.entries = [1]', '')).toContain(LOST);
    expect(isOwned(['', '# note', '[skills]', 'ignore = []'], OWNED)).toBe(true);
    expect(isOwned(['[skills]', 'paths = []'], OWNED)).toBe(false);
    expect(isOwned(['ignore = ['], OWNED)).toBe(false);
  });

  it('[TGD-06] a refused rewrite writes nothing, and a good one writes once (valid, invalid)', async () => {
    const { system, files } = memorySystem({ [FILE]: 'a = 1' });
    const bad = { file: FILE, before: 'a = 1', after: '', owned: OWNED };
    expect(await run(rewriteToml(system, bad))).toStrictEqual(ok(false));
    expect(files.get(FILE)).toBe('a = 1');
    expect(rewriteRefusal('Kit', bad)).toContain(`Kit (${FILE} is left as it is: `);
    const good = { ...bad, after: 'a = 1\notel.b = 1' };
    expect(await run(rewriteToml(system, good))).toStrictEqual(ok(true));
    expect(files.get(FILE)).toBe(good.after);
    expect(rewriteRefusal('Kit', good)).toBeUndefined();
  });

  it('[TGD-07] the wanted keys count with their values and their table (valid, invalid)', () => {
    const wanted = '[x]\na = 1\nb = { c = "d" }';
    expect(holdsToml('x.b.c = "d"\nx.a = 1\nx.more = 2', wanted)).toBe(true);
    for (const text of ['', '[y]\na = 1\nb.c = "d"', '[x]\na = 1', '[x]\na = 1\na = 1', 'x = 1']) {
      expect(holdsToml(text, wanted)).toBe(false);
    }
  });

  it('[TGD-08] a text with hostile characters is escaped and reads back (valid, exceptional)', () => {
    expect(tomlText('a"b\\c\n\u007F')).toBe(String.raw`"a\"b\\c\n\u007F"`);
    expect(parseToml(`a = ${tomlText('a"b\\c\n\u007F')}`)).toMatchObject(
      ok({ a: 'a"b\\c\n\u007F' }),
    );
  });

  it('[TGD-09] a value is found by its key path, and only a missing item is dropped (valid, invalid)', () => {
    expect(tomlAt('a."b c" = [1]', ['a', 'b c'])).toStrictEqual([1n]);
    expect(tomlAt('a = 1', ['a', 'b'])).toBeUndefined();
    expect(tomlAt('a = ', ['a'])).toBeUndefined();
    const owned = [{ path: ['t', 'a'] }, { path: ['t', 'b'] }];
    expect(sameOwned('own = 1\n[t]\nc = 1', '', owned)).toBe(true);
    expect(sameOwned('[t]\na = 1', 't.a = 1', owned)).toBe(true);
    for (const text of ['t.a = 1', 't.b = 0', 't = '])
      expect(sameOwned(text, '', owned)).toBe(false);
    expect(sameOwned('', 't = ', owned)).toBe(false);
    const { system } = memorySystem({ '/x/one': '' });
    expect(stillThere(system, ['/x', '/x/one', '/x/two'])).toStrictEqual(['/x', '/x/one']);
  });
});
