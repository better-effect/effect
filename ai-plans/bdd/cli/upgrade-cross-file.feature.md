  Scenario: the multi-file sample: a layer factory provided from another module migrates to type-checking code (T-1189, T-1000 part 4)
    Given a real project where store.ts returns Layer.succeed(Store)(...) from makeStoreLayer and consumer.ts provides makeStoreLayer(f) to a program
    When upgrade runs the real pipeline
    Then the exit code is 0
    And store.ts returns the plain deps value { store: Store } and consumer.ts passes it to run as the deps

  Scenario: the multi-file sample: a memo exported by one module and read in another is read as the memoised function (T-1189)
    Given lookup.ts exports makeItemCache = Cache.makeWith(...) and consumer.ts imports it as itemCache and reads yield* itemCache
    When upgrade runs the real pipeline
    Then consumer.ts reads const cache = itemCache and no longer uses itemCache as an op
    And the op generic of consumer.ts names neither Deps<typeof itemCache> nor the body local cache (T-1261)
    And lookup.ts holds the memo construction
    And the exit code is 0 (T-1261)

  Scenario: the multi-file sample: a Cache.get on a memo local read in another module types the op from the memo (T-1275)
    Given lookup.ts exports makeItemCache = Cache.makeWith(...) and consumer.ts imports it as itemCache, reads const cache = yield* itemCache and then yield* Cache.get(cache, 'abc')
    When upgrade runs the real pipeline
    Then consumer.ts reads const cache = itemCache and calls use(cache('abc')) with no Cache.get left
    And the op generic of consumer.ts is op<{ errors: ErrorOf<ReturnType<typeof itemCache>>; deps: Deps<ReturnType<typeof itemCache>> }>('...') named after its binding
    And the exit code is 0

  Scenario: the multi-file sample without any importer that provides the factory keeps the thunk (T-1189)
    Given store.ts alone
    When upgrade runs the real pipeline
    Then store.ts keeps the factory thunk { store: () => Store }
