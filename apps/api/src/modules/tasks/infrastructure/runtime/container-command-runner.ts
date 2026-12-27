import { eq } from "drizzle-orm";

import { applications, composeServices, databases } from "../../../../db/schema/index";
import { decrypt, decryptEnvVars } from "../../../../shared/infrastructure/security/encryption";
import { listComposeServices } from "../../../compose/compose.api";
import { getDockerForServer } from "../../../../shared/infrastructure/docker/docker-for-server";
import { getComposeRunnerForServer } from "../../../../shared/infrastructure/compose/compose-for-server";
import { targetOf } from "../../domain/task-target";
import { buildOneOffSpec, oneOffName } from "./one-off-spec";

import type { DB } from "../../../../db/index";
import type { CommandRunner } from "../../domain/command-runner";
import type { CommandResult, TaskRun } from "../../domain/task-run.entity";

type Print = (text: string) => void;

/** On the server its service is on, locally or over SSH. */
export class ContainerCommandRunner implements CommandRunner {
  constructor(private readonly db: DB) {}

  run(run: TaskRun, print: Print): Promise<CommandResult> {
    const { kind, id } = targetOf(run.toState());
    if (kind === "application") return this.runInApplication(run, id, print);
    return kind === "compose"
      ? this.runInStack(run, id, print)
      : this.runNextToDatabase(run, id, print);
  }

  /** Not in a stack: Compose picks the name of its containers. */
  async abandon(run: TaskRun): Promise<void> {
    const { kind, id } = targetOf(run.toState());
    if (kind === "compose") return;
    try {
      const { query } = this.db;
      const columns = { serverId: true } as const;
      const service = await (kind === "application"
        ? query.applications.findFirst({ where: eq(applications.id, id), columns })
        : query.databases.findFirst({ where: eq(databases.id, id), columns }));
      const { docker } = await getDockerForServer(service?.serverId);
      await docker.stopAndRemove(oneOffName(run.id));
    } catch {
      // It had ended, or its server is out of reach.
    }
  }

  private async runInApplication(run: TaskRun, id: string, print: Print): Promise<CommandResult> {
    const app = await this.db.query.applications.findFirst({ where: eq(applications.id, id) });
    if (!app) throw new Error("Application was deleted");

    const { command, timeoutSeconds } = run.toState();
    const spec = buildOneOffSpec({
      kind: "application",
      runId: run.id,
      command,
      timeoutSeconds,
      app,
      env: app.envVars ? decryptEnvVars(app.envVars) : {},
    });
    const { docker } = await getDockerForServer(app.serverId);
    return docker.runOneOff(spec, print);
  }

  private async runNextToDatabase(run: TaskRun, id: string, print: Print): Promise<CommandResult> {
    const database = await this.db.query.databases.findFirst({ where: eq(databases.id, id) });
    if (!database) throw new Error("Database was deleted");

    const { command, timeoutSeconds } = run.toState();
    const spec = buildOneOffSpec({
      kind: "database",
      runId: run.id,
      command,
      timeoutSeconds,
      database,
      password: database.dbPassword ? decrypt(database.dbPassword) : "",
    });
    const { docker } = await getDockerForServer(database.serverId);
    return docker.runOneOff(spec, print);
  }

  private async runInStack(run: TaskRun, id: string, print: Print): Promise<CommandResult> {
    const stack = await this.db.query.composeServices.findFirst({
      where: eq(composeServices.id, id),
    });
    if (!stack) throw new Error("Stack was deleted");

    const { command, serviceName, timeoutSeconds } = run.toState();
    if (!serviceName) throw new Error("Run has no Compose service name");
    // The file may have changed since the task was saved.
    const services = listComposeServices(stack.composeFile);
    if (!services.includes(serviceName)) {
      throw new Error(
        `This stack has no service named "${serviceName}". Available: ${services.join(", ")}`,
      );
    }
    const { runner } = await getComposeRunnerForServer(stack.serverId);
    return runner.runOneOff({
      stackId: stack.id,
      stackName: stack.name,
      serviceName,
      command,
      timeoutMs: timeoutSeconds * 1000,
      onLog: print,
    });
  }
}
