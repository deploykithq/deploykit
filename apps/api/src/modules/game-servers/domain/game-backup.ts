import { DomainError } from "../../../shared/domain/errors";

/** Whoever asks for a backup is told why it was made. */
export type BackupTrigger = "manual" | "pre-restore" | "pre-mods" | "pre-regenerate" | "pre-image";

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
  triggeredBy: string,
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

export function assertRestorable(backup: GameBackup | null): asserts backup is GameBackup {
  if (backup?.status !== "success") throw backupNotFound();
}

export function assertDeletable(backup: GameBackup | null): asserts backup is GameBackup {
  if (!backup) throw backupNotFound();
  if (backup.status === "running" || backup.status === "queued") {
    throw new DomainError("CONFLICT", "This backup is still in progress");
  }
}
