import { describe, expect, it } from '@rstest/core';

const SEARCH_FILE = '../src/lib/search.ts';
const TOGGLE_FILE = '../src/lib/nav-toggle.ts';
const INDEX_FILE = '../src/integrations/search-index.ts';
const NO_MATCH = 'No page matches your search.';
const NOT_AVAILABLE = 'The search is not available.';
const NO_INDEX = 'Pagefind returned no index.';
const FAILURE = 'the probe step failed';
const HTML_TITLE = '<b>Bold</b>';
const TITLES = 'Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa'.split(' ');
const SITE_FOLDER = '/site/dist';
const CREATE = 'createIndex';
const CLOSE = 'close';
const STEPS: readonly string[] = [
  CREATE,
  `addDirectory ${SITE_FOLDER}`,
  `writeFiles ${SITE_FOLDER}/pagefind`,
];

interface Step {
  readonly errors: readonly string[];
}

type AnyCall = (...values: readonly unknown[]) => unknown;

function isRecord(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function isCall(value: unknown): value is AnyCall {
  return typeof value === 'function';
}

async function exportOf(file: string, name: string): Promise<AnyCall> {
  const loaded: unknown = await import(file);
  const value: unknown = isRecord(loaded) ? Reflect.get(loaded, name) : undefined;
  return isCall(value) ? value : Promise.reject(new Error(`${file} exports no function ${name}`));
}

async function searchWith(loadScript: () => Promise<unknown>): Promise<AnyCall> {
  const createSearch = await exportOf(SEARCH_FILE, 'createSearch');
  const search = createSearch(loadScript);
  return isCall(search) ? search : Promise.reject(new Error('createSearch returns no function'));
}

const hitOf = (title: string) => ({ title, url: `/${title}/` });

const foundPages = (titles: readonly string[]) => ({
  results: titles.map((title) => ({
    data: async () => Promise.resolve({ url: `/${title}/`, meta: { title } }),
  })),
});

const scriptWith = (titles: readonly string[]) => ({
  search: async () => Promise.resolve(foundPages(titles)),
});

const rowOf = (hidden: boolean, textContent: string) => ({
  item: { hidden },
  link: { textContent, href: '' },
});

function pagefindWith(failing: string, failure: () => Promise<Step>, hasIndex = true) {
  const calls: string[] = [];
  const run = async (name: string): Promise<Step> => {
    calls.push(name);
    return name === failing ? failure() : Promise.resolve({ errors: [] });
  };
  const index = {
    addDirectory: async (options: { readonly path: string }) => run(`addDirectory ${options.path}`),
    writeFiles: async (options: { readonly outputPath: string }) =>
      run(`writeFiles ${options.outputPath}`),
  };
  const service = {
    createIndex: async () => {
      const step = await run(CREATE);
      return hasIndex ? { ...step, index } : step;
    },
    close: async () => run(CLOSE),
  };
  return { calls, service };
}

async function expectFailureAtEachStep(failure: () => Promise<Step>): Promise<void> {
  const writeSearchIndex = await exportOf(INDEX_FILE, 'writeSearchIndex');
  for (const [position, failing] of STEPS.entries()) {
    const { calls, service } = pagefindWith(failing, failure);
    await expect(writeSearchIndex(service, SITE_FOLDER), failing).rejects.toThrow(FAILURE);
    expect(calls).toEqual([...STEPS.slice(0, position + 1), CLOSE]);
  }
}

describe('website scripts', () => {
  it('[SS-01] a search gives the title and the link of the first eight results (valid)', async () => {
    const search = await searchWith(async () => Promise.resolve(scriptWith(TITLES)));
    expect(await search('word')).toEqual({ hits: TITLES.slice(0, 8).map(hitOf), message: '' });
  });

  it('[SS-02] a search with no match gives the line that says so (exceptional)', async () => {
    const search = await searchWith(async () => Promise.resolve(scriptWith([])));
    expect(await search('word')).toEqual({ hits: [], message: NO_MATCH });
  });

  it('[SS-03] a script that does not load, has no search or fails gives the line that says so (invalid)', async () => {
    const fails = async () => Promise.reject(new Error(FAILURE));
    const unloaded = await searchWith(fails);
    const empty = await searchWith(async () => Promise.resolve({}));
    const broken = await searchWith(async () => Promise.resolve({ search: fails }));
    expect(await unloaded('word')).toEqual({ hits: [], message: NOT_AVAILABLE });
    expect(await empty('word')).toEqual({ hits: [], message: NOT_AVAILABLE });
    expect(await broken('word')).toEqual({ hits: [], message: NOT_AVAILABLE });
  });

  it('[SS-04] an older query that answers after a newer one is dropped (exceptional)', async () => {
    const held = Promise.withResolvers<unknown>();
    const search = await searchWith(async () =>
      Promise.resolve({
        search: async (query: string) =>
          query === 'old' ? held.promise : Promise.resolve(foundPages(['New'])),
      }),
    );
    const older = search('old');
    const newer = await search('new');
    held.resolve(foundPages(['Old']));
    expect(newer).toEqual({ hits: [hitOf('New')], message: '' });
    expect(await older).toBeUndefined();
  });

  it('[SS-05] a title with HTML in it is written as plain text (hostile)', async () => {
    const showAnswer = await exportOf(SEARCH_FILE, 'showAnswer');
    const search = await searchWith(async () => Promise.resolve(scriptWith([HTML_TITLE])));
    const row = rowOf(true, '');
    showAnswer({ message: { textContent: '' }, rows: [row] }, await search('bold'));
    expect(row).toEqual({
      item: { hidden: false },
      link: { textContent: HTML_TITLE, href: `/${HTML_TITLE}/` },
    });
  });

  it('[SS-06] an answer with no hit hides the rows of the answer before it and writes its line', async () => {
    const showAnswer = await exportOf(SEARCH_FILE, 'showAnswer');
    const view = {
      message: { textContent: '' },
      rows: [rowOf(false, 'Old'), rowOf(false, 'Older')],
    };
    showAnswer(view, { hits: [], message: NO_MATCH });
    expect(view.message.textContent).toBe(NO_MATCH);
    expect(view.rows.map(({ item }) => item.hidden)).toEqual([true, true]);
  });

  it('[SS-12] an answer with fewer hits hides the rows of the answer before it that it does not use', async () => {
    const showAnswer = await exportOf(SEARCH_FILE, 'showAnswer');
    const view = {
      message: { textContent: NO_MATCH },
      rows: [rowOf(false, 'Old'), rowOf(false, 'Older')],
    };
    showAnswer(view, { hits: [hitOf('New')], message: '' });
    expect(view.message.textContent).toBe('');
    expect(view.rows.map(({ item }) => item.hidden)).toEqual([false, true]);
    expect(view.rows[0]?.link).toEqual({ textContent: 'New', href: '/New/' });
  });

  it('[SS-13] an older query that fails after a newer one is dropped (exceptional)', async () => {
    const held = Promise.withResolvers<unknown>();
    const search = await searchWith(async () =>
      Promise.resolve({
        search: async (query: string) =>
          query === 'old' ? held.promise : Promise.resolve(foundPages(['New'])),
      }),
    );
    const older = search('old');
    const newer = await search('new');
    held.reject(new Error(FAILURE));
    expect(newer).toEqual({ hits: [hitOf('New')], message: '' });
    expect(await older).toBeUndefined();
  });

  it('[SS-07] a click on the nav toggle shows the side nav and a second click hides it', async () => {
    const connectNavToggle = await exportOf(TOGGLE_FILE, 'connectNavToggle');
    const button = new Map([['aria-expanded', 'false']]);
    const listeners = new Map<string, () => void>();
    const nav = new Set<string>();
    connectNavToggle(
      {
        getAttribute: (name: string) => button.get(name) ?? null,
        setAttribute: (name: string, value: string) => button.set(name, value),
        addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      },
      {
        toggleAttribute: (name: string, force: boolean) =>
          force ? nav.add(name).has(name) : !nav.delete(name),
      },
    );
    expect([...nav]).toEqual([]);
    listeners.get('click')?.();
    expect(button.get('aria-expanded')).toBe('true');
    expect([...nav]).toEqual(['data-open']);
    listeners.get('click')?.();
    expect(button.get('aria-expanded')).toBe('false');
    expect([...nav]).toEqual([]);
  });

  it('[SS-08] the search index runs its steps in order and closes the service (valid)', async () => {
    const writeSearchIndex = await exportOf(INDEX_FILE, 'writeSearchIndex');
    const { calls, service } = pagefindWith('', async () => Promise.resolve({ errors: [] }));
    await writeSearchIndex(service, SITE_FOLDER);
    expect(calls).toEqual([...STEPS, CLOSE]);
  });

  it('[SS-09] a step with errors fails with their text, stops the steps and closes (invalid)', async () => {
    await expectFailureAtEachStep(async () => Promise.resolve({ errors: [FAILURE] }));
  });

  it('[SS-10] a step that rejects fails with its text, stops the steps and closes (exceptional)', async () => {
    await expectFailureAtEachStep(async () => Promise.reject(new Error(FAILURE)));
  });

  it('[SS-11] an answer with no index and no error fails and closes (exceptional)', async () => {
    const writeSearchIndex = await exportOf(INDEX_FILE, 'writeSearchIndex');
    const { calls, service } = pagefindWith('', async () => Promise.resolve({ errors: [] }), false);
    await expect(writeSearchIndex(service, SITE_FOLDER)).rejects.toThrow(NO_INDEX);
    expect(calls).toEqual([CREATE, CLOSE]);
  });
});
