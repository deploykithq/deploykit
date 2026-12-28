import { fireNotification } from "@/modules/notifications/notifications.api";
import { shortHash } from "@/shared/domain/built-image";

import type { Application } from "@/modules/applications/domain/application.entity";
import type {
  DeploymentNews,
  FinishedDeployment,
} from "@/modules/applications/domain/deployment-news";

const tell = (
  { id, name, projectId }: Application,
  { id: deploymentId, branch }: FinishedDeployment,
  event: "deploy.success" | "deploy.failed",
  text: { title: string; message: string },
  meta: object,
): void =>
  void fireNotification({
    event,
    projectId,
    ...text,
    meta: { applicationId: id, applicationName: name, deploymentId, branch, ...meta },
  }).catch(() => {});

export const notifierDeploymentNews: DeploymentNews = {
  succeeded(application, deployment) {
    const { name } = application;
    const commitHash = deployment.commitHash ? shortHash(deployment.commitHash) : undefined;
    const text = {
      title: `Deploy succeeded: ${name}`,
      message: `${name} deployed successfully${commitHash ? ` (${commitHash})` : ""}.`,
    };
    tell(application, deployment, "deploy.success", text, { commitHash });
  },

  failed(application, deployment, error) {
    const { name } = application;
    const text = {
      title: `Deploy failed: ${name}`,
      message: `Deployment of ${name} failed: ${error}`,
    };
    tell(application, deployment, "deploy.failed", text, { error });
  },
};
