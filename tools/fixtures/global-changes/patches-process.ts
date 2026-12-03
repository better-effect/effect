Reflect.set(process, 'emitWarning', function patchedWarning(): undefined {
  return undefined;
});
