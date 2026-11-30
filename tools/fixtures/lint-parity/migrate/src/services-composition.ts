export const build = (a: Layer.Layer<A, E>, x: Layer.Layer<B, never, C>): Layer.Layer<S, E> => Layer.mergeAll(x, y).pipe(Layer.provideMerge(a));
