import type { Priority, SlaDisplay, Status } from "../api/types";
import { PRIORITY_LABELS, SLA_LABELS, STATUS_LABELS, priorityTone, slaTone, statusTone } from "../utils/format";

export const StatusBadge = ({ status }: { status: Status }) => <span className={`badge ${statusTone(status)}`}>{STATUS_LABELS[status]}</span>;
export const PriorityBadge = ({ priority }: { priority: Priority }) => <span className={`badge ${priorityTone(priority)}`}>{PRIORITY_LABELS[priority]}</span>;
export const SlaBadge = ({ state }: { state: SlaDisplay }) => <span className={`badge ${slaTone(state)}`}>{SLA_LABELS[state]}</span>;
