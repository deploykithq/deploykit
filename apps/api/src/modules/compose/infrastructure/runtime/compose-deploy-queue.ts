import { createQueue } from "../../../../shared/infrastructure/queue/job-queue";

/**
 * Its own queue: a stack is pulled and started, with no image to build, so it
 * must not wait behind the builds of applications.
 */
export const composeDeployQueue = createQueue("compose-deploy", {
  keep: { completed: 50, failed: 20 },
});
