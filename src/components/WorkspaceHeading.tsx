import { ChevronDown, ArrowUpRight } from "lucide-react";
import type { ProgressSummary } from "@/lib/progress";
import type { ModuleId } from "./workspaces/shared";

const pages: Record<ModuleId, [string, string]> = {
  personal: ["iGEM · iZJU", "个人工作台"],
  canvas: ["01 / PROJECT MAP", "思维画布"],
  table: ["02 / TASKS", "多维任务表"],
  docs: ["03 / DOCUMENTS", "共享文档"],
  drive: ["04 / FILES", "共享云盘"],
  calendar: ["05 / CALENDAR", "共享日历"],
  journal: ["06 / PROJECT LOG", "项目进展"],
  notifications: ["07 / INBOX", "团队消息与回执"],
};

export function WorkspaceHeading({ page }: { page: ModuleId }) {
  const [index, title] = pages[page];
  return <h1 className="workspace-heading">
    <span aria-hidden="true">{index}</span>{title}
  </h1>;
}

// Both entry points show the same weighted total and the same breakdown.
export function ProgressReadout({ summary, label, open }: {
  summary: ProgressSummary; label: string; open?: boolean;
}) {
  return <span className="progress-readout">
    <strong>{summary.percent}<small>%</small></strong>
    <span className="progress-copy">{label}
      {open === undefined ? <ArrowUpRight size={14}/> : <ChevronDown size={14}/>}
    </span>
    <span className="progress-paint" role="progressbar" aria-label={label} aria-valuenow={summary.percent}>
      {summary.segments.map(segment => segment.percentOfTrack > 0 &&
        <i key={segment.id} style={{width: segment.percentOfTrack + "%", backgroundColor: segment.color}}
          title={segment.name + " · " + segment.percentOfTrack.toFixed(1) + "%"}/>)}
    </span>
  </span>;
}
