export interface JevLiveSystemRename {
  readonly previousDisplay: string;
  readonly display: string;
  readonly repo: string;
  readonly renameNote: string;
}
export declare const JEV_LIVE_SYSTEM_RENAMES: Readonly<Record<string, JevLiveSystemRename>>;
export declare function applyJevLiveSystemRenameRow<T extends { key: string }>(row: T): T & { rename_note?: string };
export declare function applyJevLiveRenames<T extends { systems: Array<{ key: string }> }>(artifact: T): T;
