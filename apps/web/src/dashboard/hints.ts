export const HINT_IDS = ["overview", "issues", "issue"] as const;
export type HintId = (typeof HINT_IDS)[number];

const STORAGE_KEY = "tracepilot.hidden-hints";

export function parseHidden(raw: string | null): Set<HintId> {
  if (!raw) return new Set();
  try {
    const value: unknown = JSON.parse(raw);
    if (!Array.isArray(value)) return new Set();
    return new Set(
      value.filter((item): item is HintId => (HINT_IDS as readonly unknown[]).includes(item)),
    );
  } catch {
    return new Set();
  }
}

export function readHidden(): Set<HintId> {
  try {
    return parseHidden(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return new Set();
  }
}

export function hideHint(id: HintId): void {
  const hidden = readHidden();
  hidden.add(id);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...hidden]));
  } catch {
    return;
  }
}
