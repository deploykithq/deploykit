import { DomainError } from "../../../shared/domain/errors";

/** What the image scanner found. */
export interface ScanResults {
  summary: Record<"critical" | "high" | "medium" | "low" | "unknown" | "total", number>;
  top: Record<"id" | "pkg" | "severity" | "installed" | "fixed" | "title" | "url", string>[];
  scannedAt: number;
}

export interface DeploymentState {
  id: string;
  /** Null when it is a Compose stack's. */
  applicationId: string | null;
  composeServiceId: string | null;
  commitHash: string | null;
  commitMessage: string | null;
  status: string;
  buildLogs: string | null;
  deployLogs: string | null;
  errorMessage: string | null;
  imageName: string | null;
  scanStatus: string | null;
  scanResults: ScanResults | null;
  scanFinishedAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
}

export interface Commit {
  hash: string;
  message: string;
}

/** Nothing else may reach the shell that clones the repository. */
const BRANCH_REGEX = /^[a-zA-Z0-9._\-\/]+$/;

const NEW: Omit<DeploymentState, "id" | "applicationId" | "createdAt"> = {
  composeServiceId: null,
  commitHash: null,
  commitMessage: null,
  status: "queued",
  buildLogs: null,
  deployLogs: null,
  errorMessage: null,
  imageName: null,
  scanStatus: null,
  scanResults: null,
  scanFinishedAt: null,
  startedAt: null,
  finishedAt: null,
};

export class Deployment {
  constructor(private state: DeploymentState) {}

  /** Of the application's own branch, or of another one, once. */
  static queue(applicationId: string, branch?: string): Deployment {
    if (branch !== undefined && !BRANCH_REGEX.test(branch)) {
      throw new DomainError("BAD_REQUEST", "Invalid branch name");
    }
    return Deployment.create(applicationId, {
      commitMessage: branch === undefined ? null : `Manual deploy from branch: ${branch}`,
    });
  }

  static ofCommit(applicationId: string, { hash, message }: Commit): Deployment {
    return Deployment.create(applicationId, { commitHash: hash, commitMessage: message });
  }

  /** Runs the image of an earlier deployment again. */
  static rollback(applicationId: string, target: Deployment): Deployment {
    const { id, commitHash, imageName } = target.state;
    return Deployment.create(applicationId, {
      status: "deploying",
      commitHash,
      commitMessage: `Rollback to ${commitHash || id.slice(0, 8)}`,
      imageName,
      startedAt: new Date(),
    });
  }

  private static create(applicationId: string, state: Partial<DeploymentState>): Deployment {
    return new Deployment({
      ...NEW,
      ...state,
      id: crypto.randomUUID(),
      applicationId,
      createdAt: new Date(),
    });
  }

  get id(): string {
    return this.state.id;
  }

  belongsTo(applicationId: string): boolean {
    return this.state.applicationId === applicationId;
  }

  /** Null until it is cloned, and for an image that is not built here. */
  get commitHash(): string | null {
    return this.state.commitHash;
  }

  /** Null before it is built, and after its image is cleaned up. */
  get imageName(): string | null {
    return this.state.imageName;
  }

  start(): void {
    this.state = { ...this.state, status: "building", startedAt: new Date() };
  }

  buildFrom({ hash, message }: Commit): void {
    this.state = { ...this.state, commitHash: hash, commitMessage: message };
  }

  /** Results are for good; without them it is still going on, or never will. */
  recordScan(
    scanStatus: "scanning" | "skipped" | "passed" | "error",
    scanResults: ScanResults | null = null,
  ): void {
    const isOver = scanStatus === "passed" || scanStatus === "error";
    const scanFinishedAt = isOver ? new Date() : null;
    this.state = { ...this.state, scanStatus, scanResults, scanFinishedAt };
  }

  /** Its image is ready to run. */
  launch(): void {
    this.state = { ...this.state, status: "deploying" };
  }

  succeed(imageName = this.state.imageName): void {
    this.state = { ...this.state, status: "success", imageName, finishedAt: new Date() };
  }

  fail(errorMessage: string): void {
    this.state = { ...this.state, status: "failed", errorMessage, finishedAt: new Date() };
  }

  toState(): DeploymentState {
    return { ...this.state };
  }
}

/** For people and image tags. What is not a whole hash is left as it is. */
export const shortHash = (hash: string, length = 7): string =>
  /^[0-9a-f]{40}$/i.test(hash) ? hash.slice(0, length) : hash;
