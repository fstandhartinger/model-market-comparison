// Build-time memo for the v1.7.0 to v1.8.7 release readers (the later readers carry the same memo inline, CR-729).
// Each reader re-validates its whole predecessor chain, so one live board validated these releases several hundred times.
// Inside `next build` only (NEXT_PHASE), the fully validated release is kept per root and per worker process and every
// caller gets a deep copy; the raw `bytes` are shared. Without NEXT_PHASE every call validates from disk as before.
export function releaseBuildMemo(readUncached) {
  const cache = new Map();
  return async (root) => {
    if (process.env.NEXT_PHASE !== 'phase-production-build') return readUncached(root);
    const key = String(root);
    if (!cache.has(key)) {
      const pending = readUncached(root);
      cache.set(key, pending);
      pending.catch(() => cache.delete(key));
    }
    const release = await cache.get(key);
    if (!release) return release;
    const { bytes, ...rest } = release;
    const copy = structuredClone(rest);
    // Same key order as the uncached reader, so a serialized release is byte-identical either way.
    return Object.fromEntries(Object.keys(release).map((field) => [field, field === 'bytes' ? bytes : copy[field]]));
  };
}
