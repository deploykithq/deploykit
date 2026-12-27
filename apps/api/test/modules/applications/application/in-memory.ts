import { Application } from "../../../../src/modules/applications/domain/application.entity";
import { Deployment } from "../../../../src/modules/applications/domain/deployment.entity";

import type { ProjectRole } from "../../../../src/shared/domain/project-role";
import type { SecretBox } from "../../../../src/shared/domain/secret-box";
import type { ApplicationAccess } from "../../../../src/modules/applications/domain/application-access";
import type {
  ApplicationRuntime,
  DeploySpec,
  RunSpec,
} from "../../../../src/modules/applications/domain/application-runtime";
import type { ApplicationState } from "../../../../src/modules/applications/domain/application.entity";
import type { ApplicationRepository } from "../../../../src/modules/applications/domain/application.repository";
import type { DeploymentQueue } from "../../../../src/modules/applications/domain/deployment-queue";
import type { DeploymentState } from "../../../../src/modules/applications/domain/deployment.entity";
import type { DeploymentRepository } from "../../../../src/modules/applications/domain/deployment.repository";
import type { Domain } from "../../../../src/modules/applications/domain/domain";
import type { DomainRepository } from "../../../../src/modules/applications/domain/domain.repository";
import type { MaintenancePage } from "../../../../src/modules/applications/domain/maintenance-page";

/** The module's ports without a database, Docker or Redis, for unit tests. */

export class InMemoryApplicationRepository implements ApplicationRepository {
  readonly rows = new Map<string, ApplicationState>();

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? new Application(row) : null;
  }

  async findPreviewsOf(parentId: string) {
    return [...this.rows.values()]
      .filter((row) => row.isPreview && row.parentApplicationId === parentId)
      .map((row) => new Application(row));
  }

  async findAutoscaled() {
    return [...this.rows.values()]
      .filter((row) => row.autoscaleEnabled && row.status === "running")
      .map((row) => new Application(row));
  }

  async save(application: Application) {
    this.rows.set(application.id, application.toState());
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

export class InMemoryDeploymentRepository implements DeploymentRepository {
  readonly rows = new Map<string, DeploymentState>();

  async findById(id: string) {
    const row = this.rows.get(id);
    return row ? new Deployment(row) : null;
  }

  async save(deployment: Deployment) {
    this.rows.set(deployment.id, deployment.toState());
  }
}

export class InMemoryDomainRepository implements DomainRepository {
  readonly rows = new Map<string, Domain>();

  async findById(id: string) {
    return this.rows.get(id) ?? null;
  }

  async listByApplication(applicationId: string) {
    return [...this.rows.values()].filter((d) => d.applicationId === applicationId);
  }

  async add(domain: Domain) {
    this.rows.set(domain.id, domain);
  }

  async delete(id: string) {
    this.rows.delete(id);
  }
}

/** Everyone has the same role on every application. */
export class FixedApplicationAccess implements ApplicationAccess {
  constructor(private readonly role: ProjectRole | null) {}

  async roleIn() {
    return this.role;
  }

  async roleOn() {
    return this.role;
  }
}

/** "Seals" legibly, so a test can tell what was sealed. */
export const readableSecretBox: SecretBox = {
  seal: (secret) => `sealed(${secret})`,
  sealEnvironment: (variables) => JSON.stringify(variables),
  openEnvironment: (sealed) => JSON.parse(sealed) as Record<string, string>,
};

/** Notes what it is asked in `log`; what is listed in `failing` is refused. */
export class RecordingRuntime implements ApplicationRuntime {
  readonly log: string[] = [];
  readonly runs: RunSpec[] = [];

  constructor(private readonly failing: string[] = []) {}

  start = () => this.note("start");
  stop = () => this.note("stop");
  remove = () => this.note("remove");
  removeContainer = (_server: string | null, id: string) => this.note(`remove ${id}`);

  async isImageGone() {
    return false;
  }

  async run(spec: RunSpec) {
    this.runs.push(spec);
    await this.note("run");
    return "new-container";
  }

  pull = (_server: string | null, image: string) => this.note(`pull ${image}`);

  async deploy(spec: DeploySpec) {
    return this.run(spec);
  }

  async isLocal() {
    return true;
  }

  scale = (_application: unknown, replicas: number) => this.note(`scale ${replicas}`);

  async logs() {
    await this.note("logs");
    return "logs";
  }

  async stats() {
    return null;
  }

  async instances() {
    return [];
  }

  private async note(what: string) {
    this.log.push(what);
    if (this.failing.includes(what)) throw new Error(`cannot ${what}`);
  }
}

export class InMemoryDeploymentQueue implements DeploymentQueue {
  readonly jobs: { deploymentId: string; applicationId: string; branch?: string }[] = [];
  busy = false;
  locked = false;

  async add(job: { deploymentId: string; applicationId: string; branch?: string }) {
    this.jobs.push(job);
  }

  async isBusy() {
    return this.busy;
  }

  async tryLock() {
    if (this.locked) return null;
    this.locked = true;
    return {
      release: async () => {
        this.locked = false;
      },
    };
  }
}

/** Knows which domains the page answers on; null while there is no page. */
export class InMemoryMaintenancePage implements MaintenancePage {
  answersOn: string[] | null = null;

  async show(_application: Application, domains: Domain[]) {
    this.answersOn = domains.map((d) => d.domain);
  }

  async hide() {
    this.answersOn = null;
  }

  async sync(application: Application, domains: Domain[]) {
    if (application.toState().maintenanceEnabled) await this.show(application, domains);
  }
}
