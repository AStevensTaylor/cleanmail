export function formatThreadDate(timestampMs: number, now = Date.now()): string {
  const date = new Date(timestampMs);
  const current = new Date(now);
  const sameDay =
    date.getFullYear() === current.getFullYear() &&
    date.getMonth() === current.getMonth() &&
    date.getDate() === current.getDate();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }

  const sameYear = date.getFullYear() === current.getFullYear();
  if (sameYear) {
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }

  return date.toLocaleDateString([], {
    month: 'numeric',
    day: 'numeric',
    year: '2-digit',
  });
}

export function formatFullDateTime(timestampMs: number): string {
  const date = new Date(timestampMs);
  return date.toLocaleString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatParticipantList(
  participants: Array<{ name: string; email: string }>,
  selfEmail?: string
): string {
  if (participants.length === 0) return '(No recipient)';
  const names = participants.map((p) => {
    if (selfEmail && p.email.toLowerCase() === selfEmail.toLowerCase()) {
      return 'me';
    }
    const first = (p.name || p.email).split(/\s+/)[0];
    return first || p.email;
  });
  return Array.from(new Set(names)).slice(0, 3).join(', ');
}
