// oxfmt-ignore
export const cleaned = Effect.acquireUseRelease(makeTemp, (dir) => write(dir), (dir) => removeDir(dir).pipe(Effect.ignore));
