import { GameServer } from "@/modules/game-servers/domain/game-server.entity";

import type { GameServerPortT, GameServerT } from "@/db/schema/index";
import type { GamePort } from "@/modules/game-servers/domain/game-server.entity";

export const toDomain = (row: GameServerT & { ports: GameServerPortT[] }): GameServer =>
  new GameServer({
    ...row,
    ports: row.ports.map(({ name, protocol, containerPort, hostPort }) => ({
      name,
      protocol,
      containerPort,
      hostPort,
    })),
  });

/**
 * Same names on both sides. A column the entity lacks is a type error here,
 * but for `spec`: the domain types only what it reads of a definition, though
 * it always holds the whole one the catalogue gave it.
 */
export const toRow = (server: GameServer): GameServerT => {
  const { ports: _ports, spec, ...columns } = server.toState();
  return { ...columns, spec: spec as GameServerT["spec"] };
};

export const toPortRows = (gameServerId: string, ports: GamePort[]) =>
  ports.map((port) => ({ ...port, gameServerId }));
