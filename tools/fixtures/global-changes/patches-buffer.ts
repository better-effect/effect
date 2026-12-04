Reflect.set(Buffer.prototype, 'toJSON', function patchedToJson(): object {
  return {};
});
