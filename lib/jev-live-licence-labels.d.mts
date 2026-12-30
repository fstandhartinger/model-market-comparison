export declare const JEV_LIVE_LICENCE_LABELS: Readonly<Record<string, { readonly model_pin: string; readonly licence: string; readonly repo: string }>>;
export declare function applyJevLiveLicenceLabels<T extends { systems: ReadonlyArray<{ key: string }> }>(artifact: T): T;
