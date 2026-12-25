import { z } from "zod";

const gameId = z.string().min(1).max(64);

export const gameDto = z.object({ id: gameId });
export const sourcesForGameDto = z.object({ gameId });
