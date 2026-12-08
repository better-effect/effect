export interface RuntimeVersions {
  readonly node: string;
  readonly v8: string;
}

export function commandLineArgs(): readonly string[] {
  throw notImplemented();
}

export function entryPath(): string | undefined {
  throw notImplemented();
}

export function workingDirectory(): string {
  throw notImplemented();
}

export function writeStderr(text: string): void {
  throw notImplemented(text);
}

export function runtimeVersions(): RuntimeVersions {
  throw notImplemented();
}
