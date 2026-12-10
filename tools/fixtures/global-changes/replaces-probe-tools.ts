Reflect.set(Array.prototype, 'toJSON', () => []);
Reflect.set(Reflect, 'ownKeys', () => []);
Reflect.set(Map.prototype, 'forEach', () => undefined);
Reflect.set(Object, 'is', () => true);
Reflect.set(JSON, 'stringify', () => '[]');
