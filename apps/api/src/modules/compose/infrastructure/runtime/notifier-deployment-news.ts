import { fireNotification } from "@/modules/notifications/notifications.api";

import type { DeploymentNews } from "@/modules/compose/domain/deployment-news";
import type { Stack } from "@/modules/compose/domain/stack.entity";

const tell = (
  { id, name, projectId }: Stack,
  event: "deploy.success" | "deploy.failed",
  text: { title: string; message: string },
  meta: { deploymentId: string; error?: string },
): void =>
  void fireNotification({
    event,
    projectId,
    ...text,
    meta: { composeServiceId: id, composeServiceName: name, ...meta },
  }).catch(() => {});

export const notifierDeploymentNews: DeploymentNews = {
  succeeded(stack, deploymentId) {
    const { name } = stack;
    const text = {
      title: `Deploy succeeded: ${name}`,
      message: `Stack ${name} deployed successfully.`,
    };
    tell(stack, "deploy.success", text, { deploymentId });
  },
  failed(stack, deploymentId, error) {
    const { name } = stack;
    const text = {
      title: `Deploy failed: ${name}`,
      message: `Deployment of stack ${name} failed: ${error}`,
    };
    tell(stack, "deploy.failed", text, { deploymentId, error });
  },
};
