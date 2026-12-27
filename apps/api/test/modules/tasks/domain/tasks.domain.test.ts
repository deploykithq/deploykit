import { describe, expect, it } from "vitest";

import { Task } from "../../../../src/modules/tasks/domain/task.entity";
import { TaskRun } from "../../../../src/modules/tasks/domain/task-run.entity";
import { ownerOf, targetOf } from "../../../../src/modules/tasks/domain/task-target";

import type { TaskTarget } from "../../../../src/modules/tasks/domain/task-target";

const target: TaskTarget = { kind: "compose", id: "s", serviceName: "web" };
const create = () =>
  Task.create({
    target,
    name: "n",
    command: "c",
    timezone: "UTC",
    enabled: true,
    timeoutSeconds: 9,
  });

it.each<TaskTarget>([{ kind: "application", id: "a" }, target, { kind: "database", id: "d" }])(
  "$kind owns through one column",
  (owner) => {
    const { serviceName: _, ...ids } = ownerOf(owner);
    expect(Object.values(ids).filter(Boolean)).toEqual([owner.id]);
    expect(targetOf(ownerOf(owner))).toEqual(owner);
  },
);

describe("Task", () => {
  it("tells a cron taken away from one left alone", () => {
    const task = create();
    task.change({ cron: "daily" });
    task.change({ cron: undefined, name: "m" });
    expect(task.toState()).toMatchObject({ cron: "daily", name: "m", command: "c" });
    task.change({ cron: null });
    expect(task.cron).toBeNull();
  });
});

describe("TaskRun", () => {
  it("does not change with its task", () => {
    const task = create();
    const run = TaskRun.ofTask(task, null);
    task.change({ command: "other", timeoutSeconds: 1, name: "m" });
    expect(run.toState()).toMatchObject({
      command: "c",
      timeoutSeconds: 9,
      taskName: "n",
      trigger: "schedule",
      serviceName: "web",
    });
    expect(TaskRun.ofTask(task, "u").toState()).toMatchObject({
      trigger: "manual",
      triggeredBy: "u",
    });
  });

  it.each([
    [0, false, "success"],
    [1, false, "failed"],
    [null, false, "failed"],
    [0, true, "timed_out"],
  ])("exit code %s, timed out: %s", (exitCode, timedOut, status) => {
    const run = TaskRun.ofCommand(target, "c", 1, "u");
    run.finish(
      { exitCode, timedOut, containerId: null },
      { output: "", outputTruncated: false },
      5,
    );
    expect(run.status).toBe(status);
    expect(run.succeeded).toBe(status === "success");
  });
});
