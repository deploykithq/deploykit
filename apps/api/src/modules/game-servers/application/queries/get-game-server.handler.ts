import { DomainError } from "@/shared/domain/errors";
import { canViewSecrets } from "@/shared/domain/project-role";

import type { ProjectRole } from "@/shared/domain/project-role";
import type { SecretBox } from "@/shared/domain/secret-box";
import type { HostAddress } from "@/modules/game-servers/domain/host-address";
import type { GameServerFinder } from "@/modules/game-servers/application/game-server-finder";
import type { GameServerDetail, GameServerReadModel } from "./game-server.read-model";
import type { GetGameServerQuery } from "./get-game-server.query";

const MASK = "••••••••";

export type GameServerView<TDetail> = Omit<TDetail, "secretConfig"> & {
  /** Every setting; the secret ones masked for those who may not see them. */
  values: Record<string, string>;
  /** Where players connect. */
  connect: { name: string; protocol: "tcp" | "udp"; port: number; address: string | null }[];
  projectRole: ProjectRole;
  canViewSecrets: boolean;
};

export class GetGameServerHandler<TDetail extends GameServerDetail> {
  constructor(
    private readonly finder: GameServerFinder,
    private readonly views: GameServerReadModel<unknown, TDetail>,
    private readonly secretBox: SecretBox,
    private readonly address: HostAddress,
  ) {}

  async execute({ actor, serverId }: GetGameServerQuery): Promise<GameServerView<TDetail>> {
    const { role } = await this.finder.find(actor, serverId, "view");
    const detail = await this.views.find(serverId);
    if (!detail) throw new DomainError("NOT_FOUND", "Game server not found");

    const { secretConfig, ...server } = detail;
    const showSecrets = canViewSecrets(role);
    const secrets = secretConfig ? this.secretBox.openEnvironment(secretConfig) : {};
    const host = await this.address.find();
    return {
      ...server,
      values: {
        ...detail.config,
        ...Object.fromEntries(
          Object.entries(secrets).map(([key, value]) => [key, showSecrets ? value : MASK]),
        ),
      },
      connect: detail.ports.map(({ name, protocol, hostPort }) => ({
        name,
        protocol,
        port: hostPort,
        address: host ? `${host}:${hostPort}` : null,
      })),
      projectRole: role,
      canViewSecrets: showSecrets,
    };
  }
}
