import { getComposeRunnerForServer, getDockerForServer } from "../../../../services/docker-factory";

import type { StackContainer, StackRuntime } from "../../domain/stack-runtime";
import type { Stack } from "../../domain/stack.entity";

const refOf = (stack: Stack) => ({ stackId: stack.id, stackName: stack.name });

const composeOn = async (stack: Stack) => (await getComposeRunnerForServer(stack.serverId)).runner;
const dockerOn = async (stack: Stack) => (await getDockerForServer(stack.serverId)).docker;

export class DockerStackRuntime implements StackRuntime {
  /** Found by the label every deployment puts on them. */
  async containersOf(stack: Stack): Promise<StackContainer[]> {
    return (await dockerOn(stack)).listServiceContainers(stack.id);
  }

  async logsOf(stack: Stack, containerId: string, tail: number): Promise<string> {
    return (await dockerOn(stack)).getLogs(containerId, tail);
  }

  async stop(stack: Stack): Promise<void> {
    await (await composeOn(stack)).stop(refOf(stack));
  }

  async start(stack: Stack): Promise<void> {
    await (await composeOn(stack)).start(refOf(stack));
  }

  async restart(stack: Stack): Promise<void> {
    await (await composeOn(stack)).restart(refOf(stack));
  }

  async remove(stack: Stack): Promise<void> {
    const compose = await composeOn(stack);
    await compose.down({ ...refOf(stack), removeVolumes: true });
    await compose.removeStack(stack.id);
  }
}
