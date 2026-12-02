type Queryable = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }> };
export declare const LATEST_TEXT_ELIGIBILITY: string;
export declare const PENDING_PAID_TEXT: string;
export declare const OWN_POOL_USED: string;
export declare const UNDISPATCHED_CHECKOUT: string;
export declare const TEXT_CAPACITY_MAX_AGE_MS: number;
export declare const TEXT_CAPACITY_CLOCK_SKEW_MS: number;
export declare function textCapacityLockKey(stripeMode: 'test' | 'live'): string;
export declare function lockTextCapacity(client: Queryable, stripeMode: 'test' | 'live'): Promise<void>;
export declare function checkTextCapacity(client: Queryable, stripeMode: 'test' | 'live', poolId: string): Promise<
  { ok: true; reason: 'ok'; used: number; pending: number; eligible: number } | { ok: false; reason: string }>;
