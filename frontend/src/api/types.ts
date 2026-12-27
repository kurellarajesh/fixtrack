// Shapes returned by the FixTrack API (see /api/docs on the backend).
export type Role = "ADMIN" | "MANAGER" | "TECHNICIAN" | "REQUESTER";
export type Category = "ELECTRICAL" | "PLUMBING" | "HVAC" | "CARPENTRY" | "GENERAL";
export type Priority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
export type Status = "SUBMITTED" | "ASSIGNED" | "IN_PROGRESS" | "ON_HOLD" | "RESOLVED" | "CLOSED" | "CANCELLED";
export type SlaDisplay = "ON_TRACK" | "AT_RISK" | "BREACHED" | "MET" | "PAUSED" | "NOT_APPLICABLE";

export const ROLES: Role[] = ["ADMIN", "MANAGER", "TECHNICIAN", "REQUESTER"];
export const CATEGORIES: Category[] = ["ELECTRICAL", "PLUMBING", "HVAC", "CARPENTRY", "GENERAL"];
export const PRIORITIES: Priority[] = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];
export const STATUSES: Status[] = ["SUBMITTED", "ASSIGNED", "IN_PROGRESS", "ON_HOLD", "RESOLVED", "CLOSED", "CANCELLED"];

export interface User {
  id: number;
  email: string;
  firstName: string;
  lastName: string;
  phone: string;
  role: Role;
  specialty: Category | null;
  isActive: boolean;
  createdAt: string;
}

export interface Session {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: User;
}

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface Building {
  id: number;
  name: string;
  address: string;
  isActive: boolean;
}

export interface SlaPolicy {
  priority: Priority;
  responseMinutes: number;
  resolutionMinutes: number;
  updatedAt: string;
}

export interface PersonRef {
  id: number;
  name: string;
}

export interface WorkOrderEvent {
  id: number;
  type: "CREATED" | "ASSIGNED" | "STATUS_CHANGED" | "COMMENT" | "PRIORITY_CHANGED" | "ESCALATED" | "AUTO_CLOSED" | "REOPENED";
  actor: PersonRef | null; // null means the system did it
  fromStatus: Status | null;
  toStatus: Status | null;
  message: string;
  createdAt: string;
}

export interface WorkOrder {
  id: number;
  ticketNumber: string;
  title: string;
  description: string;
  building: PersonRef;
  locationDetail: string;
  category: Category;
  priority: Priority;
  status: Status;
  requester: PersonRef;
  assignee: PersonRef | null;
  responseDueAt: string;
  resolutionDueAt: string;
  respondedAt: string | null;
  resolvedAt: string | null;
  closedAt: string | null;
  onHoldSince: string | null;
  escalationLevel: number;
  reopenCount: number;
  resolutionNotes: string | null;
  sla: { response: SlaDisplay; resolution: SlaDisplay; minutesToResolutionDue: number | null; overdue: boolean };
  createdAt: string;
  updatedAt: string;
  events?: WorkOrderEvent[]; // only on the detail endpoint
}

export interface Suggestion {
  rank: number;
  technician: { id: number; name: string; specialty: Category | null };
  specialtyMatch: "EXACT" | "GENERALIST" | "OTHER";
  openTickets: number;
  workload: number;
}

export interface AppNotification {
  id: number;
  workOrderId: number | null;
  type: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface ChatMessage {
  id: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
}

export interface DashboardSummary {
  scope: "ALL" | "MINE";
  totals: { open: number; unassigned: number; overdue: number; escalated: number; awaitingConfirmation: number };
  byStatus: Record<Status, number>;
  byPriority: Record<Priority, number>;
  sla: { resolvedLast30Days: number; compliancePercent: number | null; avgResolutionHours: number | null };
  createdPerDay: { date: string; count: number }[];
  topBuildings: { name: string; openTickets: number }[];
  technicianWorkload: { technician: PersonRef; openTickets: number; workload: number }[];
}
