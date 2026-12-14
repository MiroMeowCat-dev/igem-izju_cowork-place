import type { DivisionId, GroupId, State, User, UserApiToken } from "@/lib/types";

export type WorkspaceState = State & { currentUser: User; myTokens?: Omit<UserApiToken, "hash">[] };
export type WorkspaceProps = {
  state: WorkspaceState;
  actorId: string;
  request: <T>(path: string, method: string, body?: unknown) => Promise<T>;
  runAction: <T>(name: string, payload: Record<string, unknown>) => Promise<T | null>;
  openDoc: (id: string) => void;
  openModule: (module: ModuleId) => void;
  notify: (message: string) => void;
};
export type ModuleId = "canvas" | "personal" | "docs" | "table" | "drive" | "calendar" | "journal" | "notifications";
export const DIVISIONS: { id: DivisionId; name: string }[] = [
  { id: "wet", name: "湿组" },
  { id: "dry", name: "干组" },
  { id: "hp", name: "HP 组" },
];
export const downloadHref = (id: string) => `/api/drive/${encodeURIComponent(id)}/download`;
export const groupName = (state: State, group: GroupId) => state.groups.find((item) => item.id === group)?.name ?? group;
export const groupFullName = (state: State, group: GroupId) => {
  const item = state.groups.find((entry) => entry.id === group);
  if (!item) return group;
  return item.division === "wet" ? item.name : `${item.divisionName} · ${item.name}`;
};
export const targetGroupLabel = (state: State, target: GroupId | DivisionId | "all") => {
  if (target === "all") return "全员";
  const div = DIVISIONS.find((d) => d.id === target);
  if (div) return `${div.name}（全部）`;
  return groupFullName(state, target as GroupId);
};
export const matchesGroupFilter = (state: State, itemGroup: GroupId, filter: string) => {
  if (filter === "all") return true;
  if (filter.startsWith("div:")) {
    const divId = filter.slice(4);
    return state.groups.find((g) => g.id === itemGroup)?.division === divId;
  }
  return itemGroup === filter;
};
export const fileSize = (size: number) => size < 1024 ? `${size} B` : size < 1048576 ? `${(size / 1024).toFixed(1)} KB` : `${(size / 1048576).toFixed(1)} MB`;
export const dateLabel = (value: string) => new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(value));

