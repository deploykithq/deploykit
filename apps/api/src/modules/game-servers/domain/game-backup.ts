import { DomainError } from "../../../shared/domain/errors";

/** Why it was made. Those that start with "pre" are safety backups. */
export type BackupTrigger =
  "manual" | "schedule" | "pre-restore" | "pre-mods" | "pre-regenerate" | "pre-image";

export interface GameBackup {
  id: string;
  gameServerId: string;
  /** Empty until it runs. */
  filename: string;
  sizeBytes: number | null;
  status: string;
  trigger: string;
  triggeredBy: string | null;
  error: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}

const backupNotFound = () => new DomainError("NOT_FOUND", "Backup not found");

export const createBackup = (
  gameServerId: string,
  trigger: BackupTrigger,
  triggeredBy: string | null,
): GameBackup => ({
  id: crypto.randomUUID(),
  gameServerId,
  filename: "",
  sizeBytes: null,
  status: "queued",
  trigger,
  triggeredBy,
  error: null,
  startedAt: new Date(),
  finishedAt: null,
});

/** Named after when it is made. */
export const beginBackup = (backup: GameBackup): GameBackup => {
  const startedAt = new Date();
  const filename = `${startedAt.toISOString().replace(/[:.]/g, "-")}.tar.gz`;
  return { ...backup, filename, status: "running", startedAt };
};

export const completeBackup = (backup: GameBackup, sizeBytes: number): GameBackup => ({
  ...backup,
  status: "success",
  sizeBytes,
  finishedAt: new Date(),
});

export const failBackup = (backup: GameBackup, error: string): GameBackup => ({
  ...backup,
  status: "failed",
  error,
  finishedAt: new Date(),
});

export function assertRestorable(backup: GameBackup | null): asserts backup is GameBackup {
  if (backup?.status !== "success") throw backupNotFound();
}

export function assertDeletable(backup: GameBackup | null): asserts backup is GameBackup {
  if (!backup) throw backupNotFound();
  if (backup.status === "running" || backup.status === "queued") {
    throw new DomainError("CONFLICT", "This backup is still in progress");
  }
}
