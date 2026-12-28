import type { GameServer } from "./game-server.entity";

export interface ImageCheck {
  current: string;
  /** What an update would run. */
  target: string;
  /** The image in the game's definition, if it is no longer the server's. */
  specImage: string | null;
  /** Whether the same tag has a new build. Null if it cannot be told. */
  newBuild: boolean | null;
  available: boolean;
}

export interface GameImages {
  check(server: GameServer): Promise<ImageCheck>;
  /** The image in the game's definition, if it is no longer the server's. */
  latestOf(server: GameServer): Promise<string | null>;
  /** Pulls the server's image, even if there is one by that name already. */
  pull(server: GameServer): Promise<void>;
}
