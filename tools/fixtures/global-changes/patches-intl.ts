Reflect.set(Intl.Collator.prototype, 'resolvedOptions', function patchedResolvedOptions(): object {
  return {};
});
