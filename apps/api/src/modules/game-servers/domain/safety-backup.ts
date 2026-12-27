import type { GameBackup } from "./game-backup";

/** That there was no world yet is no failure: there is nothing to lose. */
const NOTHING_TO_BACK_UP = /^Nothing to back up yet/;

type Result = Pick<GameBackup, "status" | "error">;

/**
 * Why a job must not go on, given the backup that was made ahead of it, or
 * null if it may. `outcome` ends the sentence: "the world was not deleted".
 */
export const refusalAfter = ({ status, error }: Result, outcome: string): string | null =>
  status === "success" || NOTHING_TO_BACK_UP.test(error ?? "")
    ? null
    : `The safety backup failed, so ${outcome}: ${error ?? "unknown error"}`;
