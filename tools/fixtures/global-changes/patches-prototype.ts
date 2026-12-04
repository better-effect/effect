Reflect.set(Array.prototype, 'at', function patchedAt(this: unknown[], index: number): unknown {
  return this[index];
});
