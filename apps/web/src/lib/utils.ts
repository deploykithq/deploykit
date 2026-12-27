import { clsx, type ClassValue } from "clsx";

const cn = (...inputs: ClassValue[]) => {
  return clsx(inputs);
};

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

/** Whether a deployment has not ended yet. */
const isDeploying = ({ status }: { status: string }): boolean =>
  status === "queued" || status === "building" || status === "deploying";

const timeAgo = (date: string | Date): string => {
  const now = new Date();
  const d = new Date(date);
  const seconds = Math.floor((now.getTime() - d.getTime()) / 1000);

  if (seconds < 60) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
};

/**
 * Hand the user a file without a network round-trip. Revoking on the next tick
 * keeps Safari from cancelling the download.
 */
const downloadTextFile = (
  filename: string,
  contents: string,
  mimeType = "text/plain",
): void => {
  const url = URL.createObjectURL(new Blob([contents], { type: mimeType }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 0);
};

export { cn, formatBytes, isDeploying, timeAgo, downloadTextFile };
