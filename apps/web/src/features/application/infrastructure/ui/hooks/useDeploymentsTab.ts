import { useEffect, useMemo, useState } from "react";

import { useDeployLogs } from "@lib/socket";
import { trpc } from "@lib/trpc";
import { isDeploying } from "@lib/utils";

import { DEPLOYING_REFETCH_MS } from "@application/infrastructure/ui/constants/application.constants";

export const useDeploymentsTab = (applicationId: string) => {
  const utils = trpc.useUtils();

  const { data: app } = trpc.application.byId.useQuery({ id: applicationId });
  const { data: deploymentsList } = trpc.application.deployments.useQuery(
    { id: applicationId },
    {
      // Mientras haya un despliegue en curso se sondea; el resto, no.
      refetchInterval: (query) =>
        query.state.data?.some(isDeploying) ? DEPLOYING_REFETCH_MS : false,
    },
  );

  // La cabecera muestra el estado de la aplicación, que cambia con el suyo.
  const latestStatus = deploymentsList?.[0]?.status;
  useEffect(() => {
    if (latestStatus) utils.application.byId.invalidate({ id: applicationId });
  }, [latestStatus, applicationId, utils]);

  const [selectedDeployId, setSelectedDeployId] = useState<string | null>(null);
  const [rollbackTarget, setRollbackTarget] = useState<string | null>(null);

  const { logs: liveLogs, status: liveStatus } = useDeployLogs(selectedDeployId);

  const rollbackMutation = trpc.application.rollback.useMutation({
    onSuccess: (newDeploy) => {
      utils.application.byId.invalidate({ id: applicationId });
      utils.application.deployments.invalidate({ id: applicationId });
      setRollbackTarget(null);
      setSelectedDeployId(newDeploy.id);
    },
    onError: (err) => {
      utils.application.byId.invalidate({ id: applicationId });
      utils.application.deployments.invalidate({ id: applicationId });
      setRollbackTarget(null);
      alert(`Rollback failed: ${err.message}`);
    },
  });

  const currentDeployId = useMemo(
    () => deploymentsList?.find((d) => d.status === "success")?.id,
    [deploymentsList],
  );

  return {
    app,
    deploymentsList,
    selectedDeployId,
    setSelectedDeployId,
    rollbackTarget,
    setRollbackTarget,
    liveLogs,
    liveStatus,
    currentDeployId,
    rollingBack: rollbackMutation.isPending,
    rollback: (deploymentId: string) =>
      rollbackMutation.mutate({ applicationId, deploymentId }),
  };
};
