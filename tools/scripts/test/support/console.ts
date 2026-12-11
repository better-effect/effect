import { afterEach, beforeEach, rs } from '@rstest/core';

export interface ConsoleCapture {
  readonly logs: string[];
  readonly errors: string[];
  readonly lines: string[];
}

export function useConsoleCapture(): ConsoleCapture {
  const capture: ConsoleCapture = { logs: [], errors: [], lines: [] };
  beforeEach(() => {
    capture.logs.splice(0);
    capture.errors.splice(0);
    capture.lines.splice(0);
    rs.spyOn(console, 'log').mockImplementation((...parts: readonly unknown[]) => {
      const line = parts.join(' ');
      capture.logs.push(line);
      capture.lines.push(line);
    });
    rs.spyOn(console, 'error').mockImplementation((...parts: readonly unknown[]) => {
      const line = parts.join(' ');
      capture.errors.push(line);
      capture.lines.push(line);
    });
  });
  afterEach(() => {
    rs.restoreAllMocks();
  });
  return capture;
}
