import { DomainError } from "../../../shared/domain/errors";
import { assertEnoughMemory } from "./game";

import type { Game } from "./game";
import type { Modpack } from "./mod";

export interface GamePort {
  name: string;
  protocol: "tcp" | "udp";
  containerPort: number;
  hostPort: number;
}

export interface GameServerState {
  id: string;
  projectId: string;
  /** Null is the local server, the only one supported so far. */
  serverId: string | null;
  name: string;
  gameId: string;
  gameName: string;
  specVersion: string;
  /** The definition as it was at creation: later edits do not change a server. */
  spec: Game;
  /** With its variables resolved. */
  image: string;
  config: Record<string, string>;
  /** Sealed: see `SecretBox`. */
  secretConfig: string | null;
  memoryMb: number;
  cpuMillicores: number | null;
  containerId: string | null;
  status: string;
  statusMessage: string | null;
  backupEnabled: boolean;
  backupCron: string | null;
  backupRetention: number;
  modpack: Modpack | null;
  /** The mods its container was built with, without API keys. */
  appliedModEnv: Record<string, string> | null;
  ports: GamePort[];
  createdAt: Date;
  updatedAt: Date;
}

export interface NewGameServer {
  projectId: string;
  serverId: string | null;
  name: string;
  game: Game;
  config: Record<string, string>;
  secretConfig: string | null;
  memoryMb: number;
  cpuMillicores: number | null;
  modpack: Modpack | null;
  ports: GamePort[];
  /** Whether it is about to be provisioned. */
  start: boolean;
}

export interface GameServerSettings {
  config?: Record<string, string>;
  secretConfig?: string | null;
  memoryMb?: number;
  cpuMillicores?: number | null;
  ports?: GamePort[];
}

export interface BackupPlan {
  enabled: boolean;
  cron: string | null;
  retention: number;
}

/** A queued job is already changing a server in one of these. */
const BUSY = ["provisioning", "restoring", "regenerating"];

/** The queued job is replacing the world's files. */
export const REPLACING_WORLD = ["restoring", "regenerating"];

/** One container built from a game's definition. Its ports belong to it. */
export class GameServer {
  constructor(private state: GameServerState) {}

  static create({ game, start, ...input }: NewGameServer): GameServer {
    assertEnoughMemory(game, input.memoryMb);
    const now = new Date();
    return new GameServer({
      ...input,
      id: crypto.randomUUID(),
      gameId: game.id,
      gameName: game.name,
      specVersion: game.version,
      spec: game,
      image: game.image,
      containerId: null,
      status: start ? "provisioning" : "idle",
      statusMessage: null,
      backupEnabled: false,
      backupCron: null,
      backupRetention: 7,
      appliedModEnv: null,
      createdAt: now,
      updatedAt: now,
    });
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

  get game(): Game {
    return this.state.spec;
  }

  get status(): string {
    return this.state.status;
  }

  get config(): Record<string, string> {
    return this.state.config;
  }

  get secretConfig(): string | null {
    return this.state.secretConfig;
  }

  get modpack(): Modpack | null {
    return this.state.modpack;
  }

  get ports(): GamePort[] {
    return this.state.ports;
  }

  /** Whether it can be told anything. */
  get hasConsole(): boolean {
    return this.game.console.method !== "none";
  }

  /** How many backups to keep. */
  get backupRetention(): number {
    return this.state.backupRetention;
  }

  /** Before its first start there is no container, no world and nothing to back up. */
  get isBuilt(): boolean {
    return this.state.containerId !== null;
  }

  /** What is left undefined stays as it is. */
  configure(settings: GameServerSettings): void {
    if (settings.memoryMb !== undefined) assertEnoughMemory(this.game, settings.memoryMb);
    const given = Object.entries(settings).filter(([, value]) => value !== undefined);
    this.change(Object.fromEntries(given));
  }

  /** The image its settings lead to. */
  useImage(image: string): void {
    this.change({ image });
  }

  /** Moves its definition to the image the game uses now, and to nothing else of it. */
  followImage(image: string): void {
    this.change({ spec: { ...this.game, image } });
  }

  chooseModpack(modpack: Modpack | null): void {
    this.change({ modpack });
  }

  planBackups({ enabled, cron, retention }: BackupPlan): void {
    if (enabled && !cron) throw new DomainError("BAD_REQUEST", "A schedule is required");
    this.change({ backupEnabled: enabled, backupCron: cron, backupRetention: retention });
  }

  assertNotBusy(): void {
    if (BUSY.includes(this.status)) throw this.busy();
  }

  /**
   * A game started on half-replaced files could ruin the world, and a server
   * deleted meanwhile would be built again by the job. `provisioning` is let
   * through: starting again is the way out of one that was cut short.
   */
  assertWorldInPlace(): void {
    if (REPLACING_WORLD.includes(this.status)) throw this.busy();
  }

  assertCanRestore(): void {
    if (this.status === "restoring") {
      throw new DomainError("CONFLICT", "A restore is already running");
    }
    if (this.status === "regenerating") {
      throw new DomainError("CONFLICT", "The world is being regenerated");
    }
  }

  assertSupportsMods(): void {
    if (!this.game.mods) {
      throw new DomainError("BAD_REQUEST", "This game does not support mods");
    }
  }

  copy(): GameServer {
    return new GameServer(this.toState());
  }

  toState(): GameServerState {
    return { ...this.state };
  }

  private busy(): DomainError {
    return new DomainError("CONFLICT", `The server is ${this.status}; try again when it is done`);
  }

  private change(changes: Partial<GameServerState>): void {
    this.state = { ...this.state, ...changes, updatedAt: new Date() };
  }
}
