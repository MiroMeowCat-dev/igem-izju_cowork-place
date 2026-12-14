import type { DivisionId, GroupId } from "@/lib/types";

export type IrisActionKind =
  | "reply_schedule_plan"
  | "reply_notification"
  | "approve_and_archive"
  | "create_task"
  | "send_notification"
  | "create_calendar_event"
  | "add_personal_plan"
  | "append_node_progress";

export type IrisActionOption = {
  id: string;
  label: string;
  kind: IrisActionKind;
  primary?: boolean;
  payload: Record<string, unknown>;
};

export type IrisProposalCard = {
  id: string;
  category: "notice_combo" | "review_archive" | "anomaly_recheck" | "ddl_alert" | "parsed_intent";
  title: string;
  summary: string;
  source: "ai" | "rule";
  options: IrisActionOption[];
};

export type IrisGroupHint = {
  id: GroupId;
  name: string;
  division: DivisionId;
  divisionName: string;
};
