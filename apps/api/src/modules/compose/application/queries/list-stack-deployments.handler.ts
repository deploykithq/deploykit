import { requireRole } from "@/modules/compose/application/find-stack";

import type { StackAccess } from "@/modules/compose/domain/stack-access";
import type { ListStackDeploymentsQuery } from "./list-stack-deployments.query";
import type { StackDetail, StackReadModel } from "./stack.read-model";

export class ListStackDeploymentsHandler<TDeployment> {
  constructor(
    private readonly access: StackAccess,
    private readonly views: StackReadModel<unknown, StackDetail, TDeployment>,
  ) {}

  async execute({ actor, stackId, limit }: ListStackDeploymentsQuery): Promise<TDeployment[]> {
    await requireRole(this.access, actor, stackId);
    return this.views.listDeployments(stackId, limit);
  }
}
