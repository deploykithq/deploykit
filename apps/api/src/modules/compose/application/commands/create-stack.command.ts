import type { Actor } from "@/shared/application/actor";
import type { NewStack } from "@/modules/compose/domain/stack.entity";

export class CreateStackCommand {
  constructor(
    public readonly actor: Actor,
    public readonly input: NewStack,
  ) {}
}
