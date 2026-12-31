import { startBoard as start } from '../src/airlocks/dom.ts';
import type { BoardHost, BoardFrame, HostRegion } from '../src/airlocks/dom.ts';
import { renderOptions, shell, markup } from './render.ts';
import { renderBoard, renderTabs } from '../src/view/page.tsx';
export function startBoard(
  host: BoardHost,
  store: Parameters<typeof start>[1],
): ReturnType<typeof start> {
  const root = host.document.body;
  const shown = new Map<string, string>();
  const fill = (id: string, values: readonly string[], selected: string): void => {
    const select = root.querySelector(`#${id}`);
    if (!(select instanceof host.HTMLSelectElement)) return;
    const all = selected === '' || values.includes(selected) ? values : [...values, selected];
    const key = all.join('\n');
    if (key !== shown.get(id)) {
      Object.assign(select, { innerHTML: renderOptions(all) });
      shown.set(id, key);
    }
    select.value = selected;
  };

  const focusedID = (region: HostRegion): string | undefined => {
    const active = host.document.activeElement;
    if (!(active instanceof host.HTMLElement) || active.id === '') return undefined;
    return region.querySelector(`#${active.id}`) === active ? active.id : undefined;
  };

  let lastDataURL = '';

  const updateHTML = (id: string, region: HostRegion, html: string): void => {
    const currentURL = host.location.search + host.location.hash;
    const expanded = new Map<string, boolean>();
    if (id === 'data' && lastDataURL === currentURL) {
      for (const [i, cell] of Array.from(region.querySelectorAll('details')).entries()) {
        if ('open' in cell)
          expanded.set(cell.getAttribute('data-lesson') ?? String(i), cell.open === true);
      }
    }
    if (id === 'data') lastDataURL = currentURL;
    Object.assign(region, { innerHTML: html });
    const restore = () => {
      if (expanded.size > 0) {
        for (const [i, cell] of Array.from(region.querySelectorAll('details')).entries()) {
          const open = expanded.get(cell.getAttribute('data-lesson') ?? String(i));
          if ('open' in cell && open !== undefined) cell.open = open;
        }
      }
    };
    restore();
  };
  const replaceRegion = (id: string, html: string): HostRegion | undefined => {
    const region = root.querySelector(`#${id}`);
    if (!(region instanceof host.HTMLElement)) return undefined;
    if (html === shown.get(id)) return region;
    shown.set(id, html);
    const offsets = Array.from(region.querySelectorAll('.scroll'), (cell) => cell.scrollLeft);
    const focused = focusedID(region);
    updateHTML(id, region, html);
    const again = focused === undefined ? undefined : region.querySelector(`#${focused}`);
    if (again instanceof host.HTMLElement) again.focus({ preventScroll: true });
    for (const [index, cell] of Array.from(region.querySelectorAll('.scroll')).entries()) {
      cell.scrollLeft = offsets[index] ?? 0;
    }
    return region;
  };

  let first = true;
  function paint(frame: BoardFrame) {
    const { all, state, chosen, view, scoped, ws, time, status } = frame;
    if (first) {
      Object.assign(root, { innerHTML: shell(frame) });
      first = false;
    }
    const unique = (values: readonly string[]): readonly string[] =>
      [...new Set(values)].toSorted();
    {
      fill('contributor', state.contributors, chosen);
      fill('stage', unique(all.pulls.map((pull) => pull.stage)), view.pulls.stage);
      fill('author', unique(all.pulls.map((pull) => pull.author)), view.pulls.author);
      const lists = root.querySelector('#pr-lists');
      if (lists instanceof host.HTMLElement) lists.hidden = view.route.tab !== 'prs';
      replaceRegion('tabs', markup(renderTabs(state, view.route, ws)));
    }

    replaceRegion('data', markup(renderBoard(scoped ? state : all, status, time, view, ws)));
  }
  return start(host, store, undefined, { paint, stop: () => {} });
}
