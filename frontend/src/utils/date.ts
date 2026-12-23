/**
 * Formats an ISO timestamp string from the backend into the user's local timezone.
 * SQLite may return naive UTC strings without a trailing 'Z' or offset; this
 * normalizes them to UTC before converting to local time.
 */
export function formatLocalDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const trimmed = iso.trim();
  const hasTz = trimmed.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(trimmed);
  const normalized = hasTz ? trimmed : `${trimmed}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}
