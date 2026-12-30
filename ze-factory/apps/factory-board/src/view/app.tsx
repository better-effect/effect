import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { renderBoard, renderTabs, titleOf } from './page.tsx';
import { pulse } from './workspace.tsx';
import { BOARD_CONFIG } from '../config.ts';
import type { BoardFrame } from '../airlocks/dom.ts';

interface FilterProps {
  readonly id: string;
  readonly items: readonly string[];
  readonly value: string;
  readonly label: string;
}
const Filter = ({ id, items, value, label }: FilterProps): React.JSX.Element => (
  <label>
    {label}{' '}
    <select id={id} key={value} defaultValue={value}>
      <option value="">all</option>
      {[...new Set([...items, value])]
        .filter(Boolean)
        .toSorted()
        .map((v) => (
          <option key={v}>{v}</option>
        ))}
    </select>
  </label>
);
export const Board = (frame: BoardFrame): React.JSX.Element => {
  const { all, state, chosen, view, scoped, ws, time, status } = frame;
  const tab = view.route.tab;
  return (
    <>
      <aside>
        <div className="brand">
          <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
            <path fill="#a88fff" d="M2 8 16 1l14 7-14 7z" />
            <path fill="#7653ef" d="m2 12 14 7 14-7v6l-14 7-14-7z" />
            <path fill="#5837cc" d="m2 21 14 7 14-7v4l-14 7-14-7z" />
          </svg>{' '}
          ze-factory
        </div>
        <nav id="tabs">{renderTabs(state, view.route, ws, all)}</nav>
      </aside>
      <div className="surface">
        <header>
          <button id="menu" aria-label="Toggle navigation" aria-controls="tabs">
            ☰
          </button>
          <h1>ze-factory · {BOARD_CONFIG.repo}</h1>
          <button id="theme" aria-label="Switch theme" />
        </header>
        <div id="pulse">
          {pulse(all, ws, all.head.openPulls !== undefined, Boolean(status.failure))}
        </div>
        <article>
          <div id="title" className="bar">
            <h2>
              {titleOf(tab)}
              {tab === 'runs' ? ` · ${String(state.runs.length)}` : ''}
            </h2>
            {tab !== 'how-it-works' && <a href={`?#/how-it-works/${tab}`}>How it works →</a>}
          </div>
          {scoped && (
            <p>
              <Filter
                id="contributor"
                label="Contributor"
                items={state.contributors}
                value={chosen}
              />{' '}
              {tab === 'prs' && (
                <span id="pr-lists">
                  <Filter
                    id="stage"
                    label="PR stage"
                    items={all.pulls.map((p) => p.stage)}
                    value={view.pulls.stage}
                  />{' '}
                  <Filter
                    id="author"
                    label="PR author"
                    items={all.pulls.map((p) => p.author)}
                    value={view.pulls.author}
                  />
                </span>
              )}{' '}
              <span className="meta">Times in UTC</span>
            </p>
          )}
          <div id="data" data-page={tab} key={`${tab}${view.route.card}`}>
            {renderBoard(scoped ? state : all, status, time, view, ws)}
          </div>
        </article>
      </div>
    </>
  );
};
export function mountBoard(element: HTMLElement): {
  paint: (frame: BoardFrame) => void;
  stop: () => void;
} {
  const root = createRoot(element);
  return {
    paint: (frame) => {
      flushSync(() => {
        root.render(<Board {...frame} />);
      });
    },
    stop: () => {
      root.unmount();
    },
  };
}
