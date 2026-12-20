export function normalizeRouteParam(value?: string | string[]): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }

  if (Array.isArray(value)) {
    const first = value.find((item) => item.trim());
    return first ? first.trim() : null;
  }

  return null;
}
