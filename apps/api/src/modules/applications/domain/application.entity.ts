import { builtImage } from "../../../shared/domain/built-image";
import { DomainError } from "../../../shared/domain/errors";
import { assertValidVolume } from "./volume";

import type { ScalingPolicy } from "./autoscaling";

export interface ApplicationState {
  id: string;
  projectId: string;
  name: string;
  // Source
  sourceType: string;
  repositoryUrl: string | null;
  branch: string;
  /** Sealed, like every other secret here: see `SecretBox`. */
  sourceToken: string | null;
  rootDirectory: string | null;
  githubInstallationId: string | null;
  githubRepoId: number | null;
  githubRepoFullName: string | null;
  commitStatusEnabled: boolean;
  webhookSecret: string | null;
  // Build
  buildType: string;
  dockerfilePath: string | null;
  buildArgs: Record<string, string> | null;
  startCommand: string | null;
  // Runtime
  envVars: string | null;
  volumes: string[] | null;
  port: number | null;
  serverId: string | null;
  // Resources. Null is unlimited.
  cpuLimit: number | null;
  memoryLimit: number | null;
  replicas: number;
  autoscaleEnabled: boolean;
  autoscaleMin: number;
  autoscaleMax: number;
  autoscaleCpuTarget: number | null;
  autoscaleMemTarget: number | null;
  autoscaleCooldown: number;
  // Container
  status: string;
  containerId: string | null;
  containerImage: string | null;
  // Health check
  healthCheckType: string;
  healthCheckPath: string | null;
  healthCheckTimeout: number;
  healthCheckInterval: number;
  healthCheckRetries: number;
  healthCheckRequired: boolean;
  statusPageVisible: boolean;
  /** Null inherits the instance's default. */
  scanEnabled: boolean | null;
  // Pull request previews
  previewEnabled: boolean;
  previewDomain: string | null;
  isPreview: boolean;
  parentApplicationId: string | null;
  previewPrNumber: number | null;
  previewBranch: string | null;
  previewPrCommentId: number | null;
  // Maintenance
  maintenanceEnabled: boolean;
  maintenanceMessage: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What an operator may set directly. The rest changes through its own method. */
export type ApplicationSettings = Partial<
  Pick<
    ApplicationState,
    | "name"
    | "sourceType"
    | "repositoryUrl"
    | "branch"
    | "buildType"
    | "dockerfilePath"
    | "port"
    | "serverId"
    | "commitStatusEnabled"
    | "cpuLimit"
    | "memoryLimit"
    | "replicas"
    | "autoscaleEnabled"
    | "autoscaleMin"
    | "autoscaleMax"
    | "autoscaleCpuTarget"
    | "autoscaleMemTarget"
    | "autoscaleCooldown"
    | "healthCheckType"
    | "healthCheckPath"
    | "healthCheckTimeout"
    | "healthCheckInterval"
    | "healthCheckRetries"
    | "healthCheckRequired"
    | "previewEnabled"
    | "previewDomain"
    | "statusPageVisible"
    | "scanEnabled"
    | "rootDirectory"
    | "startCommand"
    | "volumes"
  >
>;

export type NewApplication = ApplicationSettings &
  Pick<ApplicationState, "projectId" | "name" | "sourceType">;

/** A repository reached through the instance's GitHub App. */
export interface ConnectedRepository {
  installationId: string;
  repoId: number;
  fullName: string;
  url: string;
  defaultBranch: string;
}

/** An application as clients see it: without its secrets, not even sealed. */
export type PublicApplication = Omit<
  ApplicationState,
  "sourceToken" | "webhookSecret" | "envVars"
> & {
  hasSourceToken: boolean;
  hasWebhookSecret: boolean;
};

const DEFAULT_BRANCH = "main";

/** Fit for a container's name. */
const slugify = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);

const withoutUndefined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

export class Application {
  constructor(private state: ApplicationState) {}

  static create(input: NewApplication): Application {
    const now = new Date();
    input.volumes?.forEach(assertValidVolume);
    return new Application({
      id: crypto.randomUUID(),
      repositoryUrl: null,
      branch: DEFAULT_BRANCH,
      sourceToken: null,
      rootDirectory: null,
      githubInstallationId: null,
      githubRepoId: null,
      githubRepoFullName: null,
      commitStatusEnabled: true,
      webhookSecret: null,
      buildType: "nixpacks",
      dockerfilePath: "./Dockerfile",
      buildArgs: null,
      startCommand: null,
      envVars: null,
      port: null,
      serverId: null,
      cpuLimit: null,
      memoryLimit: null,
      replicas: 1,
      autoscaleEnabled: false,
      autoscaleMin: 1,
      autoscaleMax: 3,
      autoscaleCpuTarget: null,
      autoscaleMemTarget: null,
      autoscaleCooldown: 180,
      status: "idle",
      containerId: null,
      containerImage: null,
      healthCheckType: "http",
      healthCheckPath: "/",
      healthCheckTimeout: 5,
      healthCheckInterval: 10,
      healthCheckRetries: 6,
      healthCheckRequired: false,
      statusPageVisible: false,
      scanEnabled: null,
      previewEnabled: false,
      previewDomain: null,
      isPreview: false,
      parentApplicationId: null,
      previewPrNumber: null,
      previewBranch: null,
      previewPrCommentId: null,
      maintenanceEnabled: false,
      maintenanceMessage: null,
      ...withoutUndefined(input),
      volumes: input.volumes?.length ? input.volumes : null,
      createdAt: now,
      updatedAt: now,
    });
  }

  /**
   * The same application at the branch of a pull request: one replica, without
   * volumes, so that it cannot touch the real one's data.
   */
  static previewOf(parent: Application, number: number, branch: string): Application {
    const from = parent.state;
    const preview = Application.create({
      projectId: from.projectId,
      name: slugify(`${from.name}-pr${number}`),
      sourceType: from.sourceType,
      repositoryUrl: from.repositoryUrl,
      branch,
      commitStatusEnabled: from.commitStatusEnabled,
      rootDirectory: from.rootDirectory,
      buildType: from.buildType,
      dockerfilePath: from.dockerfilePath,
      port: from.port,
      serverId: from.serverId,
      healthCheckType: from.healthCheckType,
      healthCheckPath: from.healthCheckPath,
      healthCheckTimeout: from.healthCheckTimeout,
      healthCheckInterval: from.healthCheckInterval,
      healthCheckRetries: from.healthCheckRetries,
    });
    preview.change({
      envVars: from.envVars,
      githubInstallationId: from.githubInstallationId,
      githubRepoId: from.githubRepoId,
      githubRepoFullName: from.githubRepoFullName,
      // Connected, it needs no secret of its own.
      sourceToken: from.githubInstallationId ? null : from.sourceToken,
      isPreview: true,
      parentApplicationId: from.id,
      previewPrNumber: number,
      previewBranch: branch,
    });
    return preview;
  }

  get id(): string {
    return this.state.id;
  }

  get projectId(): string {
    return this.state.projectId;
  }

  get name(): string {
    return this.state.name;
  }

  get serverId(): string | null {
    return this.state.serverId;
  }

  /** Null until its first deployment. */
  get containerId(): string | null {
    return this.state.containerId;
  }

  get branch(): string {
    return this.state.branch || DEFAULT_BRANCH;
  }

  /** The image it runs if it is not built from a repository. */
  get publishedImage(): string | null {
    return this.state.sourceType === "docker_image" ? (this.state.repositoryUrl ?? "") : null;
  }

  /** Null to do as the instance does. */
  get wantsScan(): boolean | null {
    return this.state.scanEnabled;
  }

  /** The one its container was started from. */
  get runningImage(): string | null {
    return this.state.containerImage;
  }

  imageOf(commitHash: string): string {
    return builtImage(this.state.name, commitHash);
  }

  get scalingPolicy(): ScalingPolicy {
    const { autoscaleMin, autoscaleMax, autoscaleCooldown } = this.state;
    const min = Math.max(1, autoscaleMin);
    return {
      min,
      max: Math.max(min, autoscaleMax),
      cpuTarget: this.state.autoscaleCpuTarget,
      memoryTarget: this.state.autoscaleMemTarget,
      cooldownMs: autoscaleCooldown * 1000,
    };
  }

  /** Percent of what each replica may use, from percent of one core. */
  shareOfCpu(cpu: number): number {
    return this.state.cpuLimit ? cpu / (this.state.cpuLimit / 1000) : cpu;
  }

  /** Of the pull request it is a preview of. */
  get previewNumber(): number | null {
    return this.state.previewPrNumber;
  }

  followPreviewBranch(branch: string): void {
    this.change({ branch, previewBranch: branch });
  }

  /** Changes only what it is given. An empty directory, command or list unsets it. */
  updateSettings(settings: ApplicationSettings): void {
    const { rootDirectory, startCommand, volumes, ...rest } = settings;
    volumes?.forEach(assertValidVolume);
    this.change({
      ...withoutUndefined(rest),
      ...(rootDirectory !== undefined && { rootDirectory: rootDirectory || null }),
      ...(startCommand !== undefined && { startCommand: startCommand || null }),
      ...(volumes !== undefined && { volumes: volumes?.length ? volumes : null }),
    });
  }

  /** From now on it authenticates through the App, so any token it had is dropped. */
  connectRepository(repository: ConnectedRepository): void {
    this.change({
      githubInstallationId: repository.installationId,
      githubRepoId: repository.repoId,
      githubRepoFullName: repository.fullName,
      repositoryUrl: repository.url,
      sourceToken: null,
    });
  }

  /** A branch left at the default follows the repository's. */
  followDefaultBranch(repository: ConnectedRepository): void {
    if (!this.state.branch || this.state.branch === DEFAULT_BRANCH) {
      this.change({ branch: repository.defaultBranch });
    }
  }

  /** Keeps the URL and token it has. */
  disconnectRepository(): void {
    this.change({ githubInstallationId: null, githubRepoId: null, githubRepoFullName: null });
  }

  replaceSourceToken(sealed: string | null): void {
    this.change({ sourceToken: sealed });
  }

  replaceWebhookSecret(sealed: string | null): void {
    this.change({ webhookSecret: sealed });
  }

  replaceEnvironment(sealed: string): void {
    this.change({ envVars: sealed });
  }

  assertHasRepository(): void {
    if (!this.state.repositoryUrl) {
      throw new DomainError("BAD_REQUEST", "Application has no repository URL configured");
    }
  }

  changeStatus(status: "building" | "deploying" | "running" | "stopped" | "error"): void {
    this.change({ status });
  }

  scaleTo(replicas: number): void {
    this.change({ replicas });
  }

  /** It now runs in this container. */
  runIn(containerId: string, image: string): void {
    this.change({ containerId, containerImage: image, status: "running" });
  }

  /** While closed, a maintenance page answers on every domain instead of it. */
  close(message: string | undefined, domainCount: number): void {
    if (domainCount === 0) {
      throw new DomainError(
        "BAD_REQUEST",
        "Add a domain first — maintenance mode answers on the app's domains",
      );
    }
    this.change({ maintenanceEnabled: true, maintenanceMessage: message || null });
  }

  /** Keeps the message for the next time. */
  reopen(): void {
    this.change({ maintenanceEnabled: false });
  }

  toState(): ApplicationState {
    return { ...this.state };
  }

  toPublic(): PublicApplication {
    const { sourceToken, webhookSecret, envVars: _envVars, ...rest } = this.state;
    return { ...rest, hasSourceToken: !!sourceToken, hasWebhookSecret: !!webhookSecret };
  }

  private change(changes: Partial<ApplicationState>): void {
    this.state = { ...this.state, ...changes, updatedAt: new Date() };
  }
}
