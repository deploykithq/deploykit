import { Worker, type Job } from "bullmq";

import { db } from "../db/index";
import { redis } from "../lib/redis";
import { DrizzleDatabaseRepository } from "../modules/databases/infrastructure/persistence/drizzle-database.repository";
import { LocalBackupFiles } from "../modules/databases/infrastructure/runtime/local-backup-files";
import { fireNotification } from "../services/notifier";

const databases = new DrizzleDatabaseRepository(db);
const files = new LocalBackupFiles();

interface BackupJobData {
  databaseId: string;
}

const startBackupWorker = () => {
  const worker = new Worker<BackupJobData>(
    "backup",
    async (job: Job<BackupJobData>) => {
      const { databaseId } = job.data;

      const database = await databases.findById(databaseId);
      if (!database) throw new Error("Database not found");

      console.log(`[backup] Starting backup for ${database.name} (${database.type})`);
      await files.create(database);
      await files.prune(database);
      console.log(`[backup] Backup completed for ${database.name}`);

      // Notify success
      fireNotification({
        event: "backup.completed",
        projectId: database.projectId,
        title: `Backup completed: ${database.name}`,
        message: `Database backup for "${database.name}" (${database.type}) completed successfully.`,
        meta: {
          databaseId: database.id,
          databaseName: database.name,
        },
      }).catch(() => {}); // fire-and-forget
    },
    {
      connection: redis,
      concurrency: 1,
    },
  );

  worker.on("failed", async (job, err) => {
    console.error(`[backup-worker] Job ${job?.id} failed:`, err.message);

    // Look up database to send failure notification
    if (job?.data?.databaseId) {
      try {
        const database = await databases.findById(job.data.databaseId);
        if (database) {
          fireNotification({
            event: "backup.failed",
            projectId: database.projectId,
            title: `Backup failed: ${database.name}`,
            message: `Database backup for "${database.name}" failed: ${err.message}`,
            meta: {
              databaseId: database.id,
              databaseName: database.name,
              error: err.message,
            },
          }).catch(() => {});
        }
      } catch {
        // Notification failure is non-fatal
      }
    }
  });

  console.log("[backup-worker] Worker started");
  return worker;
};

export { startBackupWorker };
