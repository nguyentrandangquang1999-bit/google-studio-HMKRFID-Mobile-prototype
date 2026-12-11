/**
 * Deterministic Deep Clone & Deep Freeze Utilities for Foundation Prototype State Isolation.
 * Uses native structuredClone when available so callers and read-only validators
 * can never retain mutable references to internal repository or scanner state.
 */
export function deepClone<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (typeof globalThis.structuredClone === 'function') {
    return globalThis.structuredClone(value);
  }

  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Recursively freezes an object graph so read-only observers (such as extension validators)
 * cannot mutate nested entities or collections at runtime.
 */
export function deepFreeze<T>(value: T, visited = new WeakSet<object>()): Readonly<T> {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  const obj = value as unknown as object;
  if (visited.has(obj)) {
    return value;
  }
  visited.add(obj);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      deepFreeze(value[i], visited);
    }
  } else {
    const keys = Reflect.ownKeys(obj);
    for (const key of keys) {
      const prop = (value as Record<PropertyKey, unknown>)[key];
      if (prop !== null && typeof prop === 'object') {
        deepFreeze(prop, visited);
      }
    }
  }

  return Object.freeze(value);
}
