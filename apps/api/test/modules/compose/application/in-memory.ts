import { FixedProjectAccess } from "../../../shared/application/in-memory";
import { DomainError } from "../../../../src/shared/domain/errors";
import { Stack } from "../../../../src/modules/compose/domain/stack.entity";

import type { ProjectRole } from "../../../../src/shared/domain/project-role";
import type { SecretBox } from "../../../../src/shared/domain/secret-box";
import type { ComposeFiles } from "../../../../src/modules/compose/domain/compose-files";
import type { StackAccess } from "../../../../src/modules/compose/domain/stack-access";
import type { DeployMode, StackDeployments } from "../../../../src/modules/compose/domain/stack-deployments";
import type { StackDomain } from "../../../../src/modules/compose/domain/stack-domain";
import type { StackDomainRepository } from "../../../../src/modules/compose/domain/stack-domain.repository";
import type { StackLaunch, StackRuntime } from "../../../../src/modules/compose/domain/stack-runtime";
import type { StackState } from "../../../../src/modules/compose/domain/stack.entity";
import type { StackRepository } from "../../../../src/modules/compose/domain/stack.repository";

/** The module's ports without a database, Docker or Redis, for unit tests. */

export class InMemoryStackRepository implements StackRepository {
  readonly rows = new Map<string, StackState>();

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? new Stack(row) : null;
  }

  async save(stack: Stack) {
    this.rows.set(stack.id, stack.toState());
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

export class InMemoryStackDomainRepository implements StackDomainRepository {
  readonly rows = new Map<string, StackDomain>();

  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }

  async listOf(stackId: string) {
    return [...this.rows.values()].filter((row) => row.composeServiceId === stackId);
  }

  async add(domains: StackDomain[]) {
    for (const domain of domains) this.rows.set(domain.id, domain);
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

/** Everyone has the same role on every stack. */
export class FixedStackAccess extends FixedProjectAccess implements StackAccess {
  constructor(private readonly stackRole: ProjectRole | null) {
    super(stackRole);
  }

  async roleOn() {
    return this.stackRole;
  }
}

/** Remembers what it was asked. Set `error` to make every call fail. */
export class RecordingStackRuntime implements StackRuntime {
  readonly calls: string[] = [];
  error: Error | null = null;

  async containersOf() {
    this.record("containers");
    return [{ id: "c1", name: "web", state: "running" }];
  }

  async logsOf(_stack: Stack, containerId: string, tail: number) {
    this.record(`logs ${containerId} ${tail}`);
    return "logs";
  }

  async deploy(_stack: Stack, { mode }: StackLaunch) {
    this.record(`deploy ${mode}`);
  }

  async stop() {
    this.record("stop");
  }

  async start() {
    this.record("start");
  }

  async restart() {
    this.record("restart");
  }

  async remove() {
    this.record("remove");
  }

  private record(call: string) {
    this.calls.push(call);
    if (this.error) throw this.error;
  }
}

export class InMemoryStackDeployments implements StackDeployments {
  readonly queued: { stackId: string; mode: DeployMode }[] = [];

  async isBusy(stackId: string) {
    return this.queued.some((deployment) => deployment.stackId === stackId);
  }

  async queue(stackId: string, mode: DeployMode) {
    return `deployment-${this.queued.push({ stackId, mode })}`;
  }
}

/** A file is a comma-separated list of services. */
export const listFiles: ComposeFiles = {
  servicesOf(composeFile) {
    if (composeFile === "broken") throw new DomainError("BAD_REQUEST", "Invalid YAML");
    return composeFile.split(",");
  },
};

/** Seals so that a test can read it. */
export const readableEnvironment: SecretBox = {
  seal: (secret) => `sealed(${secret})`,
  sealEnvironment: (variables) => JSON.stringify(variables),
  openEnvironment: (sealed) => JSON.parse(sealed),
};
