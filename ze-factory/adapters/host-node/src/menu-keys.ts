export const MENU_HINT = '(up/down: move, space: mark, enter: done)';

const ESCAPE = '\u001B';
const ARROW_LENGTH = 3;
const UP: readonly string[] = Object.freeze([`${ESCAPE}[A`, 'k']);
const DOWN: readonly string[] = Object.freeze([`${ESCAPE}[B`, 'j']);
const DONE: readonly string[] = Object.freeze(['\r', '\n']);
const STOP: readonly string[] = Object.freeze(['\u0003', '\u0004']);

export interface MenuState {
  readonly at: number;
  readonly picked: readonly number[];
  readonly end: 'open' | 'done' | 'stopped';
}

export const MENU_START: MenuState = Object.freeze({
  at: 0,
  picked: Object.freeze([]),
  end: 'open',
});

const CLEAR_LINE = `${ESCAPE}[2K`;

export function canMenu(input: {
  readonly isTTY?: boolean;
  readonly setRawMode?: (mode: boolean) => unknown;
}): boolean {
  return input.isTTY === true && input.setRawMode !== undefined;
}

export function drawn(lines: readonly string[], again: boolean): string {
  const up = again ? `${ESCAPE}[${String(lines.length)}A` : '';
  return `${up}${lines.map((line) => `${CLEAR_LINE}${line}\n`).join('')}`;
}

export function keysOf(chunk: string): readonly string[] {
  const keys: string[] = [];
  let at = 0;
  while (at < chunk.length) {
    const arrow = chunk.startsWith(`${ESCAPE}[`, at) && at + ARROW_LENGTH <= chunk.length;
    const length = arrow ? ARROW_LENGTH : 1;
    keys.push(chunk.slice(at, at + length));
    at += length;
  }
  return keys;
}

function toggled(picked: readonly number[], at: number): readonly number[] {
  const next = picked.includes(at) ? picked.filter((each) => each !== at) : [...picked, at];
  return next.toSorted((left, right) => left - right);
}

export function menuStep(state: MenuState, key: string, size: number): MenuState {
  if (state.end !== 'open' || size < 1) return state;
  if (UP.includes(key)) return { ...state, at: (state.at + size - 1) % size };
  if (DOWN.includes(key)) return { ...state, at: (state.at + 1) % size };
  if (key === ' ') return { ...state, picked: toggled(state.picked, state.at) };
  if (DONE.includes(key)) return { ...state, end: 'done' };
  return STOP.includes(key) ? { ...state, end: 'stopped' } : state;
}

export function menuLines(
  question: string,
  options: readonly string[],
  state: MenuState,
  columns?: number,
): readonly string[] {
  const lines = [
    question,
    MENU_HINT,
    ...options.map((option, at) => {
      const pointer = at === state.at && state.end === 'open' ? '>' : ' ';
      const mark = state.picked.includes(at) ? 'x' : ' ';
      return `${pointer} [${mark}] ${option}`;
    }),
  ];
  const room = columns === undefined || columns < 2 ? Number.POSITIVE_INFINITY : columns - 1;
  return lines.map((line) => (line.length > room ? line.slice(0, room) : line));
}
