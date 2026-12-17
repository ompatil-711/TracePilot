import type { AdminQueue, SwitchName } from "../lib/endpoints";

export const INVITE_DAYS = [1, 3, 7, 14, 30] as const;

export const SWITCH_TEXT: Record<SwitchName, { label: string; whenOff: string }> = {
  demo: {
    label: "Public demo",
    whenOff: "Visitors cannot start or use the demo.",
  },
  tester_signup: {
    label: "Tester signup",
    whenOff:
      "Invite codes stop working until this is on again. Existing accounts can still log in.",
  },
  tester_ingest: {
    label: "Tester events",
    whenOff: "Errors sent by tester projects are refused. Your own projects keep working.",
  },
  tester_ai: {
    label: "Tester live AI",
    whenOff:
      "No tester can use live AI, even with permission and consent. Your own AI keeps working.",
  },
};

export function testerAiText(tester: { aiAllowed: boolean; aiConsentAt: string | null }): string {
  if (!tester.aiAllowed) return "live AI not allowed";
  return tester.aiConsentAt
    ? "live AI allowed, terms confirmed"
    : "live AI allowed, terms not confirmed yet";
}

export function usedPercent(events: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.min(100, Math.round((events / limit) * 100));
}

export function queueHealth(counts: AdminQueue["counts"]): { ok: boolean; text: string } {
  if (counts.failed > 0) {
    return { ok: false, text: `${counts.failed} failed ${counts.failed === 1 ? "job" : "jobs"}` };
  }
  const pending = counts.waiting + counts.active + counts.delayed;
  return { ok: true, text: pending === 0 ? "Nothing waiting" : `${pending} in progress` };
}

export function inviteMessage(origin: string, code: string): string {
  return `You are invited to try TracePilot.\n1. Open ${origin}/signup\n2. Use this invite code: ${code}\nThe code works once.`;
}
