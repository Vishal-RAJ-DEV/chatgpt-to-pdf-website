// Per-process protection for a single container. Do not trust client IP headers.
export function windowLimit(capacity: number, windowMs = 60000) {
  const windows = new Map<string, { until: number; count: number }>();
  return (key: string, now = Date.now()) => {
    const entry = windows.get(key);
    if (!entry || now >= entry.until) {
      if (windows.size >= 2048) {
        for (const [k, v] of windows) if (v.until <= now) windows.delete(k);
        if (windows.size >= 2048) return false;
      }
      windows.set(key, { until: now + windowMs, count: 1 });
      return true;
    }
    if (entry.count >= capacity) return false;
    entry.count++;
    return true;
  };
}
