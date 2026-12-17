import type { AiConsent, AiStatus } from "../lib/endpoints";

export const AI_TEXT: Record<AiStatus, string> = {
  available: "Live AI is on for your account. Explain and similar issues use Google's Gemini.",
  needs_consent: "The site owner allowed live AI for you. Confirm the points below to turn it on.",
  not_allowed:
    "Live AI is not available for this account. Everything else in TracePilot works as usual.",
  switched_off: "Live AI is switched off for testers right now. Everything else works as usual.",
};

export const CONSENT_ITEMS: { field: keyof AiConsent; label: string }[] = [
  { field: "adult", label: "I am 18 or older." },
  {
    field: "outsideRestrictedRegions",
    label: "I am not in the European Economic Area, the United Kingdom or Switzerland.",
  },
  { field: "testDataOnly", label: "I will send test data only, never real user data." },
  {
    field: "googleMayUseData",
    label:
      "I understand that error text sent to the AI goes to Google's free tier, where Google may use it and people may review it, and that TracePilot cannot delete it there.",
  },
];

export function consentComplete(ticked: Partial<Record<keyof AiConsent, boolean>>): boolean {
  return CONSENT_ITEMS.every(({ field }) => ticked[field] === true);
}
