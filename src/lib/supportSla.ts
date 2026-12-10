/**
 * Support SLA helpers — the single place that turns the published commitment
 * (acknowledge within 1 hour, resolve within 24 hours) into UI facts.
 *
 * These are service targets, not unconditional guarantees. A complex
 * third-party or infrastructure incident can take longer; the ticket then
 * carries a transparent revised time.
 */

export const ACK_TARGET_HOURS = 1;
export const RESOLUTION_TARGET_HOURS = 24;

export type SlaState = 'on_track' | 'due_soon' | 'breached' | 'met' | 'not_applicable';

export interface SlaStatus {
  state: SlaState;
  label: string;
  detail: string;
  hoursRemaining: number | null;
}

export function hoursBetween(from: string | Date, to: string | Date = new Date()): number {
  const start = typeof from === 'string' ? new Date(from) : from;
  const end = typeof to === 'string' ? new Date(to) : to;
  return (end.getTime() - start.getTime()) / 3_600_000;
}

export function formatHours(hours: number): string {
  const abs = Math.abs(hours);
  if (abs < 1) return `${Math.max(1, Math.round(abs * 60))} min`;
  if (abs < 48) return `${Math.round(abs)} h`;
  return `${Math.round(abs / 24)} days`;
}

/** Acknowledgement clock for a ticket that support has not touched yet. */
export function acknowledgementSla(ticket: {
  created_at: string;
  acknowledged_at?: string | null;
  first_response_at?: string | null;
  status: string;
}): SlaStatus {
  if (ticket.acknowledged_at || ticket.first_response_at) {
    return { state: 'met', label: 'Acknowledged', detail: 'We acknowledged this request.', hoursRemaining: null };
  }
  if (ticket.status === 'resolved' || ticket.status === 'closed') {
    return { state: 'not_applicable', label: 'Closed', detail: 'This ticket is closed.', hoursRemaining: null };
  }
  const elapsed = hoursBetween(ticket.created_at);
  const remaining = ACK_TARGET_HOURS - elapsed;
  if (remaining <= 0) {
    return {
      state: 'breached',
      label: 'Acknowledgement overdue',
      detail: `Our ${ACK_TARGET_HOURS}-hour acknowledgement target has passed. The team has been alerted.`,
      hoursRemaining: remaining,
    };
  }
  if (remaining <= 0.25) {
    return {
      state: 'due_soon',
      label: 'Acknowledgement due soon',
      detail: `We acknowledge within ${formatHours(remaining)}.`,
      hoursRemaining: remaining,
    };
  }
  return {
    state: 'on_track',
    label: `Acknowledge within ${formatHours(remaining)}`,
    detail: `We aim to acknowledge within ${ACK_TARGET_HOURS} hour.`,
    hoursRemaining: remaining,
  };
}

/** Resolution clock, measured against a per-ticket due time when present. */
export function resolutionSla(ticket: {
  created_at: string;
  resolution_due_at?: string | null;
  status: string;
}): SlaStatus {
  if (ticket.status === 'resolved' || ticket.status === 'closed') {
    return { state: 'met', label: 'Resolved', detail: 'This request is resolved.', hoursRemaining: null };
  }
  const due = ticket.resolution_due_at
    ? new Date(ticket.resolution_due_at)
    : new Date(new Date(ticket.created_at).getTime() + RESOLUTION_TARGET_HOURS * 3_600_000);
  const remaining = hoursBetween(new Date(), due);
  if (remaining <= 0) {
    return {
      state: 'breached',
      label: 'Resolution target passed',
      detail: 'Our team has escalated this and will send a revised resolution time.',
      hoursRemaining: remaining,
    };
  }
  if (remaining <= 2) {
    return {
      state: 'due_soon',
      label: 'Resolution due soon',
      detail: `Target resolution in ${formatHours(remaining)}.`,
      hoursRemaining: remaining,
    };
  }
  return {
    state: 'on_track',
    label: `Resolve within ${formatHours(remaining)}`,
    detail: `Target resolution within ${RESOLUTION_TARGET_HOURS} hours of the request.`,
    hoursRemaining: remaining,
  };
}

/** True when the ticket still needs support action (used by admin counts). */
export function needsSupportAction(status: string): boolean {
  return !['resolved', 'closed'].includes(status);
}
