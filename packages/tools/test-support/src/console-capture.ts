import { afterEach, beforeEach, rs } from '@rstest/core';

export interface ConsoleLines {
  readonly lines: string[];
}

const CONSOLE_METHODS = Object.freeze(['log', 'error', 'warn'] as const);

export function useConsoleCapture(): ConsoleLines {
  const capture: ConsoleLines = { lines: [] };
  beforeEach(() => {
    capture.lines.splice(0);
    for (const method of CONSOLE_METHODS) {
      rs.spyOn(console, method).mockImplementation((...parts: readonly unknown[]) => {
        capture.lines.push(parts.map(String).join(' '));
      });
    }
  });
  afterEach(() => {
    rs.restoreAllMocks();
  });
  return capture;
}
