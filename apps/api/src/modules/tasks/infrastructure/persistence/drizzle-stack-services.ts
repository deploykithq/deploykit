import { eq } from "drizzle-orm";

import { composeServices } from "../../../../db/schema/index";
import { listComposeServices } from "../../../compose/compose.api";

import type { DB } from "../../../../db/index";
import type { StackServices } from "../../domain/stack-services";

export class DrizzleStackServices implements StackServices {
  constructor(private readonly db: DB) {}

  async namesIn(stackId: string): Promise<string[] | null> {
    const stack = await this.db.query.composeServices.findFirst({
      where: eq(composeServices.id, stackId),
      columns: { composeFile: true },
    });
    return stack ? listComposeServices(stack.composeFile) : null;
  }
}
