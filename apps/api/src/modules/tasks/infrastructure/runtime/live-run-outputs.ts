import { eq } from "drizzle-orm";

import { taskRuns } from "../../../../db/schema/index";
import { createOutputTail } from "./output-tail";
import { emitTaskLog } from "../../../../shared/infrastructure/realtime/socket";

import type { DB } from "../../../../db/index";
import type { RunOutput, RunOutputs } from "../../domain/run-output";
import type { PrintedOutput } from "../../domain/task-run.entity";

const STORE_EVERY_MS = 2000;

/** Over the socket at once, and in the database every so often. */
export class LiveRunOutputs implements RunOutputs {
  constructor(private readonly db: DB) {}

  open(runId: string): RunOutput {
    const tail = createOutputTail();
    const printed = (): PrintedOutput => ({
      output: tail.value(),
      outputTruncated: tail.truncated(),
    });
    const timer = setInterval(() => {
      this.db
        .update(taskRuns)
        .set(printed())
        .where(eq(taskRuns.id, runId))
        .catch(() => {});
    }, STORE_EVERY_MS);

    return {
      print(text) {
        tail.push(text);
        emitTaskLog(runId, text);
      },
      close() {
        clearInterval(timer);
        return printed();
      },
    };
  }
}
