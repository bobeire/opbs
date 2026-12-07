/**
 * A small recency-ordered cache for parsed browse sessions.
 *
 * One NTFS browse session holds every parsed MFT record of a partition, which
 * runs into hundreds of megabytes on a large volume. The Browse view shows a
 * single partition at a time, so keeping every partition opened during a
 * visit alive (what a plain Map did) let memory grow with navigation alone.
 * Windows' RADAR_PRE_LEAK_64 diagnostic flagged that growth in issue #12.
 * Once `limit` entries are held, the least recently used one is evicted.
 *
 * Eviction only drops a reference: a session owns no handle of its own, and
 * the image file descriptors are closed by the browse-close path.
 */
export class BrowseSessionCache<T> {
  private readonly entries = new Map<string, T>();

  constructor(private readonly limit = 1) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error(`BrowseSessionCache limit must be a positive integer (got ${limit})`);
    }
  }

  /** Number of sessions currently retained. */
  get size(): number {
    return this.entries.size;
  }

  get(key: string): T | undefined {
    const value = this.entries.get(key);
    if (value === undefined) return undefined;
    // Re-insert so recency order follows use, not just insertion.
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  set(key: string, value: T): void {
    this.entries.delete(key);
    this.entries.set(key, value);
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next();
      if (oldest.done) break;
      this.entries.delete(oldest.value);
    }
  }

  delete(key: string): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}
