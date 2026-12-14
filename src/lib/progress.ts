import type { CanvasNode, DivisionId, GroupId, State, Task } from "./types";

export type ProgressConfig = {
  pendingReview: number;
  linkedTaskShare: number;
  claimedTask: number;
  orphanTaskWeight: number;
  taskImportance: Record<Task["priority"], number>;
  active: number;
  blocked: number;
};

export const defaultProgressConfig: ProgressConfig = {
  pendingReview: 0.9,
  linkedTaskShare: 0.85,
  claimedTask: 0.35,
  orphanTaskWeight: 0.5,
  taskImportance: { high: 3, normal: 2, low: 1 },
  active: 0.4,
  blocked: 0.2,
};

export type ProgressSummary = {
  percent: number;
  totalWeight: number;
  segments: ProgressSegment[];
  completedMilestones: number;
  totalMilestones: number;
  completedTasks: number;
  totalTasks: number;
  pendingReview: number;
};

export type ProgressSegment = {
  id: string;
  name: string;
  color: string;
  percentOfTrack: number;
  ownPercent: number;
};

const taskProgress = (task: Task, claimedTask: number) => task.status === "done" ? 1 : task.assigneeIds.length ? claimedTask : 0;
const taskImportance = (task: Task, config: ProgressConfig) => config.taskImportance[task.priority] ?? config.taskImportance.normal;
const orphanWeight = (task: Task, config: ProgressConfig) => config.orphanTaskWeight * taskImportance(task, config) / 2;
const percent = (earned: number, weight: number) => weight ? Math.round(earned / weight * 100) : 0;
const round1 = (value: number) => Math.round(value * 10) / 10;
const nodeWeight = (node: CanvasNode) => Number.isInteger(node.data.weight) && node.data.weight! >= 1 && node.data.weight! <= 5 ? node.data.weight! : 1;
const nodeProgress = (node: CanvasNode, tasks: Task[], config: ProgressConfig) => {
  const status = node.data.status;
  if (status === "done") return 1;
  if (status === "pending_review") return config.pendingReview;
  if (tasks.length) {
    const importanceSum = tasks.reduce((sum, task) => sum + taskImportance(task, config), 0);
    const weightedSum = tasks.reduce((sum, task) => sum + taskImportance(task, config) * taskProgress(task, config.claimedTask), 0);
    return importanceSum > 0 ? config.linkedTaskShare * weightedSum / importanceSum : 0;
  }
  return status === "active" ? config.active : status === "blocked" ? config.blocked : 0;
};
const linkedTaskIds = (node: CanvasNode, taskById: Map<string, Task>) => [...new Set(node.data.linkedTaskIds ?? (node.data.linkedTaskId ? [node.data.linkedTaskId] : []))].filter((id) => taskById.has(id));

export type MemberContribution = {
  userId: string;
  overallPercentDelta: number;
  divisionSharePercent: number;
  potentialPercentDelta: number;
  earnedWeight: number;
  completedTasks: number;
  activeTasks: number;
  docsCount: number;
  filesCount: number;
  logsCount: number;
  knowledgeScore: number;
};

export function computeTeamProgress(state: Pick<State, "canvasNodes" | "tasks" | "groups">, config: ProgressConfig = defaultProgressConfig): { overall: ProgressSummary; divisions: Record<DivisionId, ProgressSummary> } {
  const divisions: DivisionId[] = ["wet", "dry", "hp"];
  type BucketKey = DivisionId | GroupId | "overall";
  type Bucket = { earned: number; weight: number; nodes: number; doneNodes: number; tasks: Set<string>; doneTasks: Set<string>; pending: number };
  const buckets = new Map<BucketKey, Bucket>();
  for (const key of ["overall", ...divisions, ...state.groups.map((group) => group.id)] as BucketKey[]) buckets.set(key, { earned: 0, weight: 0, nodes: 0, doneNodes: 0, tasks: new Set(), doneTasks: new Set(), pending: 0 });
  const taskById = new Map(state.tasks.map((task) => [task.id, task]));
  const linked = new Set<string>();
  const groupDivision = new Map(state.groups.map((group) => [group.id, group.division]));
  const add = (group: GroupId, progress: number, weight: number, taskIds: string[], done: boolean, pending: boolean) => {
    for (const key of ["overall", groupDivision.get(group), group].filter((item): item is BucketKey => Boolean(item) && buckets.has(item as BucketKey))) {
      const bucket = buckets.get(key)!;
      bucket.earned += progress * weight;
      bucket.weight += weight;
      bucket.doneNodes += Number(done);
      bucket.pending += Number(pending);
      for (const id of taskIds) { bucket.tasks.add(id); if (taskById.get(id)?.status === "done") bucket.doneTasks.add(id); }
    }
  };
  for (const node of state.canvasNodes) {
    const ids = linkedTaskIds(node, taskById);
    ids.forEach((id) => linked.add(id));
    const tasks = ids.map((id) => taskById.get(id)!);
    const status = node.data.status;
    const progress = nodeProgress(node, tasks, config);
    const weight = nodeWeight(node);
    add(node.data.group, progress, weight, ids, status === "done", status === "pending_review");
    for (const key of ["overall", groupDivision.get(node.data.group), node.data.group].filter((item): item is BucketKey => Boolean(item) && buckets.has(item as BucketKey))) buckets.get(key)!.nodes++;
  }
  for (const task of state.tasks) {
    if (linked.has(task.id)) continue;
    add(task.group, taskProgress(task, config.claimedTask), orphanWeight(task, config), [task.id], false, false);
  }
  const summary = (key: BucketKey): ProgressSummary => {
    const bucket = buckets.get(key)!;
    return { percent: percent(bucket.earned, bucket.weight), totalWeight: bucket.weight, segments: [], completedMilestones: bucket.doneNodes, totalMilestones: bucket.nodes, completedTasks: bucket.doneTasks.size, totalTasks: bucket.tasks.size, pendingReview: bucket.pending };
  };
  const segments = (key: BucketKey, items: { id: BucketKey; name: string; color: string }[]): ProgressSegment[] => {
    const parent = buckets.get(key)!;
    const result = items.map((item) => ({
      id: item.id,
      name: item.name,
      color: item.color,
      percentOfTrack: parent.weight > 0 ? round1(buckets.get(item.id)!.earned / parent.weight * 100) : 0,
      ownPercent: summary(item.id).percent,
    }));
    let remainingTenths = Math.round((summary(key).percent - result.reduce((sum, item) => sum + item.percentOfTrack, 0)) * 10);
    const order = result.map((_, position) => position).sort((left, right) => result[right].percentOfTrack - result[left].percentOfTrack);
    while (remainingTenths !== 0 && order.length) {
      let changed = false;
      for (const index of order) {
        const step = Math.sign(remainingTenths);
        if (step < 0 && result[index].percentOfTrack === 0) continue;
        result[index].percentOfTrack = round1(result[index].percentOfTrack + step / 10);
        remainingTenths -= step;
        changed = true;
        if (remainingTenths === 0) break;
      }
      if (!changed) break;
    }
    return result;
  };
  const divisionSummaries = Object.fromEntries(divisions.map((division) => [division, {
    ...summary(division),
    segments: segments(division, state.groups.filter((group) => group.division === division).map((group) => ({ id: group.id, name: group.name, color: group.color }))),
  }])) as Record<DivisionId, ProgressSummary>;
  const overall = {
    ...summary("overall"),
    segments: segments("overall", [
      { id: "wet", name: "湿组", color: "#0D9488" },
      { id: "dry", name: "干组", color: "#4F46E5" },
      { id: "hp", name: "HP 组", color: "#DB2777" },
    ]),
  };
  return { overall, divisions: divisionSummaries };
}

export function computeContributions(
  state: Pick<State, "users" | "groups" | "canvasNodes" | "tasks" | "docs" | "files" | "logs">,
  config: ProgressConfig = defaultProgressConfig,
): Record<string, MemberContribution> {
  const overallTotalWeight = computeTeamProgress(state, config).overall.totalWeight;
  const groupDivision = new Map(state.groups.map((group) => [group.id, group.division]));
  const divisionEarnedWeight: Record<DivisionId, number> = { wet: 0, dry: 0, hp: 0 };
  const contributions: Record<string, MemberContribution> = Object.fromEntries(state.users.map((user) => [user.id, {
    userId: user.id, overallPercentDelta: 0, divisionSharePercent: 0, potentialPercentDelta: 0,
    earnedWeight: 0, completedTasks: 0, activeTasks: 0, docsCount: 0, filesCount: 0, logsCount: 0, knowledgeScore: 0,
  }]));
  const potentialWeight: Record<string, number> = Object.fromEntries(state.users.map((user) => [user.id, 0]));
  const taskById = new Map(state.tasks.map((task) => [task.id, task]));
  const linked = new Set<string>();

  for (const node of state.canvasNodes) {
    const ids = linkedTaskIds(node, taskById);
    ids.forEach((id) => linked.add(id));
    const tasks = ids.map((id) => taskById.get(id)!);
    const weight = nodeWeight(node);
    const earned = nodeProgress(node, tasks, config) * weight;
    const division = groupDivision.get(node.data.group);
    if (division) divisionEarnedWeight[division] += earned;
    const taskSum = tasks.reduce((sum, task) => sum + (task.assigneeIds.length ? taskImportance(task, config) * taskProgress(task, config.claimedTask) : 0), 0);
    if (taskSum > 0) {
      for (const task of tasks) {
        if (!task.assigneeIds.length) continue;
        const perAssignee = earned * taskImportance(task, config) * taskProgress(task, config.claimedTask) / taskSum / task.assigneeIds.length;
        for (const userId of task.assigneeIds) {
          if (contributions[userId]) contributions[userId].earnedWeight += perAssignee;
        }
      }
    }
    const importanceSum = tasks.reduce((sum, task) => sum + taskImportance(task, config), 0);
    for (const task of tasks) {
      if (task.status !== "open" || !task.assigneeIds.length) continue;
      const perAssignee = importanceSum > 0 ? weight * config.linkedTaskShare * (1 - config.claimedTask) * taskImportance(task, config) / importanceSum / task.assigneeIds.length : 0;
      for (const userId of task.assigneeIds) {
        if (userId in potentialWeight) potentialWeight[userId] += perAssignee;
      }
    }
  }

  for (const task of state.tasks) {
    if (!linked.has(task.id)) {
      const weight = orphanWeight(task, config);
      const earned = taskProgress(task, config.claimedTask) * weight;
      const division = groupDivision.get(task.group);
      if (division) divisionEarnedWeight[division] += earned;
      if (task.assigneeIds.length) {
        const perAssignee = earned / task.assigneeIds.length;
        const potentialPerAssignee = task.status === "open" ? weight * (1 - config.claimedTask) / task.assigneeIds.length : 0;
        for (const userId of task.assigneeIds) {
          if (contributions[userId]) contributions[userId].earnedWeight += perAssignee;
          if (userId in potentialWeight) potentialWeight[userId] += potentialPerAssignee;
        }
      }
    }
    for (const userId of task.assigneeIds) {
      const contribution = contributions[userId];
      if (!contribution) continue;
      if (task.status === "done") contribution.completedTasks++;
      else contribution.activeTasks++;
    }
    for (const entry of task.progressLog ?? []) {
      if (contributions[entry.authorId]) contributions[entry.authorId].logsCount++;
    }
  }

  for (const doc of state.docs) {
    if (contributions[doc.authorId]) contributions[doc.authorId].docsCount++;
  }
  for (const file of state.files) {
    if (contributions[file.uploaderId]) contributions[file.uploaderId].filesCount++;
  }
  for (const log of state.logs) {
    if (contributions[log.authorId]) contributions[log.authorId].logsCount++;
  }
  for (const node of state.canvasNodes) {
    for (const entry of node.data.progressLog ?? []) {
      if (contributions[entry.authorId]) contributions[entry.authorId].logsCount++;
    }
  }
  for (const user of state.users) {
    const contribution = contributions[user.id];
    const division = user.group ? groupDivision.get(user.group) : undefined;
    contribution.overallPercentDelta = overallTotalWeight > 0 ? round1(contribution.earnedWeight / overallTotalWeight * 100) : 0;
    contribution.potentialPercentDelta = overallTotalWeight > 0 ? round1(potentialWeight[user.id] / overallTotalWeight * 100) : 0;
    contribution.divisionSharePercent = division && divisionEarnedWeight[division] > 0 ? Math.min(100, Math.round(contribution.earnedWeight / divisionEarnedWeight[division] * 100)) : 0;
    contribution.knowledgeScore = contribution.docsCount * 2 + contribution.filesCount + contribution.logsCount;
  }
  return contributions;
}
