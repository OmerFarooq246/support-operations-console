import type { EscalationStatus, RequestStatus } from "@/generated/prisma/enums";

type Tone = "pending" | "success" | "rejected" | "refused" | "follow-up" | "info";

export const requestStatuses: Record<RequestStatus, { label: string; tone: Tone }> = {
  escalated: { label: "Pending review", tone: "pending" },
  processing: { label: "Processing", tone: "info" },
  answered: { label: "Answered", tone: "info" },
  executed: { label: "Completed", tone: "success" },
  refused: { label: "System refused", tone: "refused" },
  needs_follow_up: { label: "Needs follow-up", tone: "follow-up" },
  failed: { label: "Failed", tone: "refused" },
  rejected: { label: "Reviewer rejected", tone: "rejected" },
  blocked: { label: "System blocked", tone: "refused" },
};

const escalationStatuses = {
  pending: requestStatuses.escalated,
  approved: { label: "Approved", tone: "success" },
  rejected: requestStatuses.rejected,
  blocked: requestStatuses.blocked,
} satisfies Record<EscalationStatus, { label: string; tone: Tone }>;

export function Status({ status }: { status: RequestStatus | EscalationStatus }) {
  const { label, tone } = status === "pending" || status === "approved" ? escalationStatuses[status]
    : requestStatuses[status];
  return <span className="badge status-badge" data-tone={tone}><span className="badge-dot" aria-hidden="true" />{label}</span>;
}
