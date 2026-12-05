export interface Border {
  readonly borders: readonly string[];
  readonly unreadable?: { readonly config: string; readonly reason: string };
}

export function findBorder(filename: string, cwd: string, airlockDirs: readonly string[]): Border {
  throw new TypeError(`not implemented: ${filename} ${cwd} ${airlockDirs.join(',')}`);
}

export function isInBorder(filename: string, cwd: string, border: Border): boolean {
  throw new TypeError(`not implemented: ${filename} ${cwd} ${border.borders.join(',')}`);
}
