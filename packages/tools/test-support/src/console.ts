import { afterEach, beforeEach, rs } from '@rstest/core';

export interface ConsoleCapture {
  readonly logs: string[];
  readonly errors: string[];
  readonly lines: string[];
}

function capturing(capture: ConsoleCapture, method: 'log' | 'error', target: string[]): void {
  rs.spyOn(console, method).mockImplementation((...parts: readonly unknown[]) => {
    const line = parts.join(' ');
    target.push(line);
    capture.lines.push(line);
  });
}

export function useConsoleCapture(): ConsoleCapture {
  const capture: ConsoleCapture = { logs: [], errors: [], lines: [] };
  beforeEach(() => {
    capture.logs.splice(0);
    capture.errors.splice(0);
    capture.lines.splice(0);
    capturing(capture, 'log', capture.logs);
    capturing(capture, 'error', capture.errors);
  });
  afterEach(() => {
    rs.restoreAllMocks();
  });
  return capture;
}
