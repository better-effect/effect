export interface Border {
  readonly borders: readonly string[];
  readonly unreadable?: { readonly config: string; readonly reason: string };
}

export function findBorder(filename: string, cwd: string, airlockDirs: readonly string[]): Border {
  throw notImplemented(filename, cwd, airlockDirs);
}

export function isInBorder(filename: string, cwd: string, border: Border): boolean {
  throw notImplemented(filename, cwd, border);
}
