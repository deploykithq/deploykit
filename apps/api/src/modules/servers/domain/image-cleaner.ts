export interface CleanupOptions {
  /** How many images of each application's last deployments stay. */
  keep: number;
  dryRun: boolean;
}

/** Port: deletes the images that nothing runs and no rollback needs. */
export interface ImageCleaner<TResult = unknown> {
  /** Null is the local server. */
  clean(serverId: string | null, options: CleanupOptions): Promise<TResult>;
  cleanAll(options: CleanupOptions): Promise<TResult[]>;
}
