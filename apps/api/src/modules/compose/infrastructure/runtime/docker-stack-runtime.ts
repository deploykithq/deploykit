import { transformCompose } from "./compose-file";
import { getDockerForServer } from "@/shared/infrastructure/docker/docker-for-server";
import { getComposeRunnerForServer } from "@/shared/infrastructure/compose/compose-for-server";

import type {
  StackContainer,
  StackLaunch,
  StackRuntime,
} from "@/modules/compose/domain/stack-runtime";
import type { Stack } from "@/modules/compose/domain/stack.entity";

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

  async deploy(
    stack: Stack,
    { domains, environment, mode }: StackLaunch,
    print: (text: string) => void,
  ): Promise<void> {
    const { runner, isRemote } = await getComposeRunnerForServer(stack.serverId);
    if (isRemote) print("Deploying to remote server...\n");
    if (!(await runner.available())) {
      throw new Error(
        "The `docker compose` plugin is not available on the target host. " +
          "Install docker-compose-plugin (Alpine: docker-cli-compose) and try again.",
      );
    }

    print("Preparing Compose file...\n");
    const composeFile = transformCompose({
      composeServiceId: stack.id,
      projectId: stack.projectId,
      stackName: stack.name,
      composeFile: stack.composeFile,
      domains,
    });
    const mounts = stack.toState().mounts ?? [];
    if (mounts.length > 0) print(`Writing ${mounts.length} configuration file(s)...\n`);
    await runner.writeStack({ stackId: stack.id, composeFile, env: environment, mounts });

    print("\n── Starting stack ─────────────────────────────\n");
    const again = mode === "redeploy";
    await runner.up({ ...refOf(stack), onLog: print, forceRecreate: again, pull: again });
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
