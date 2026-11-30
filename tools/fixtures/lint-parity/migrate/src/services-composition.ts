const f = (a: Layer.Layer<A, E>): Layer.Layer<S, E> => x.pipe(Layer.provideMerge(a));
