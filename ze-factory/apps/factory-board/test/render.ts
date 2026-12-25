import type { ReactNode } from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup as markup } from 'react-dom/server';
import { Board } from '../src/view/app.tsx';
import { boardViewOf } from '../src/view/route.ts';
import type { BoardFrame } from '../src/airlocks/dom.ts';
export { markup };
export function rendered<T extends unknown[]>(
  fn: (...args: T) => ReactNode,
): (...args: T) => string {
  return (...args: T) => markup(fn(...args));
}
export function shell(frame: BoardFrame): string {
  return markup(createElement(Board, { ...frame, view: boardViewOf('#/prs', ''), scoped: true }));
}
export function renderOptions(items: readonly string[]): string {
  return ['', ...items]
    .map((v) => markup(createElement('option', { value: v }, v === '' ? 'all' : v)))
    .join('');
}
