import { createQueue } from "../../../../shared/infrastructure/queue/job-queue";

export const deployQueue = createQueue("deploy", { keep: { completed: 50, failed: 20 } });
