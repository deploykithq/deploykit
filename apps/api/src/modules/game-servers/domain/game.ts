import { DomainError } from "../../../shared/domain/errors";

import type { ModSource } from "./mod";

/** A value as the form sends it. */
export type GameValue = string | number | boolean | null | undefined;

/** What the rules here read of a game's definition; it holds more. */
export interface Game {
  id: string;
  name: string;
  version: string;
  /** May reference variables: `craft:1-${flavour}`. */
  image: string;
  variables: { key: string; secret: boolean }[];
  resources: { memoryMb: { min: number } };
  console: { method: string };
  /** Console commands that go around a backup, and how long the first ones take. */
  backup: { preCommands: string[]; postCommands: string[]; settleSeconds: number };
  mods?: {
    sources: { source: ModSource }[];
    /** Folders whose files are mods, installed by the image or by hand. */
    directories: { volume: string; path: string }[];
  };
}

/** Secret values are stored sealed, apart from the others. */
export const splitSecrets = (
  game: Pick<Game, "variables">,
  values: Record<string, string>,
): { config: Record<string, string>; secrets: Record<string, string> } => {
  const secretKeys = new Set(game.variables.filter((v) => v.secret).map((v) => v.key));
  const config: Record<string, string> = {};
  const secrets: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    (secretKeys.has(key) ? secrets : config)[key] = value;
  }
  return { config, secrets };
};

export const assertEnoughMemory = (game: Game, memoryMb: number): void => {
  const { min } = game.resources.memoryMb;
  if (memoryMb < min) {
    throw new DomainError("BAD_REQUEST", `${game.name} needs at least ${min} MB of memory`);
  }
};
