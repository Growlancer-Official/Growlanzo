/**
 * Sidebar badge label. Counts above 9 collapse to "9+" so the pill keeps its
 * width and never breaks the sidebar row. Matches the header notification
 * panel's "9+" behaviour.
 */
export function formatBadgeCount(count: number | null | undefined, max = 9): string | null {
  if (!count || count <= 0) return null;
  return count > max ? `${max}+` : String(count);
}
