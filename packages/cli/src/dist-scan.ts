// The internal scan of the built files (step 7 of `better-effect check`): no top-level await, no `using`
// left in the output, one real side-effect file.
import type { Fs } from './ports.ts';

export interface DistFinding {
  readonly id: string;
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

/** What a path is: a regular file, a folder, something else (socket, device, FIFO), or nothing. */
export type EntryKind = 'file' | 'directory' | 'other' | 'missing';

/**
 * The file-system calls the scan needs. `entryKind` is the only inspection call: it follows symlinks, gives
 * `'missing'` only for a missing path, and rejects on any other failure. `realpath` resolves symlinks; it is
 * required here, unlike `Fs.realpath`, because the walk and the manifest check depend on it.
 */
export interface DistFs extends Pick<Fs, 'list' | 'readText'> {
  readonly realpath: (path: string) => Promise<string>;
  readonly entryKind: (path: string) => Promise<EntryKind>;
}

export const scanBuiltText: (file: string, text: string) => readonly DistFinding[] = () => {
  throw new Error('not implemented');
};

export const checkSideEffects: (file: string, manifest: unknown) => readonly DistFinding[] = () => {
  throw new Error('not implemented');
};

export const scanDist: (packageDir: string, fs: DistFs) => Promise<readonly DistFinding[]> = () => {
  throw new Error('not implemented');
};
