import { randomInt } from "node:crypto";
import type { TracePilotClient } from "tracepilot-node";
import { chargeCard, checkout, login, sampleCart } from "./sample-shop.js";

export const SCENARIO_IDS = [
  "break-checkout",
  "send-50",
  "fake-password",
  "different-bug",
] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export interface Scenario {
  id: ScenarioId;
  title: string;
  description: string;
  notice: string;
  events: number;
  run: (client: TracePilotClient, times?: number) => number;
}

function cartId(): string {
  return `cart_${randomInt(100_000, 999_999)}`;
}

function breakCheckout(client: TracePilotClient): void {
  try {
    checkout(sampleCart(cartId()));
  } catch (error) {
    client.captureException(error, { route: "POST /checkout", tags: { page: "checkout" } });
  }
}

function failPayment(client: TracePilotClient): void {
  try {
    chargeCard(sampleCart(cartId(), true), 8000 + randomInt(0, 2000));
  } catch (error) {
    client.captureException(error, { route: "POST /checkout/pay", tags: { page: "checkout" } });
  }
}

function leakPassword(client: TracePilotClient): void {
  try {
    login("visitor@sample-shop.test", "hunter2-demo");
  } catch (error) {
    client.captureException(error, {
      route: "POST /login",
      userId: "visitor-42",
      extra: { body: { email: "visitor@sample-shop.test", password: "hunter2-demo" } },
    });
  }
}

const repeat =
  (action: (client: TracePilotClient) => void) =>
  (client: TracePilotClient, times = 1) => {
    for (let i = 0; i < times; i++) action(client);
    return times;
  };

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "break-checkout",
    title: "Break checkout",
    description: "The shop's checkout reads a coupon that is not there.",
    notice: "A new issue appears, or the existing checkout issue's count goes up by one.",
    events: 1,
    run: repeat(breakCheckout),
  },
  {
    id: "send-50",
    title: "Send it 50 times",
    description: "The same checkout bug happens 50 times in a row.",
    notice: "The count rises by 50, but there is still only one checkout issue (grouping).",
    events: 50,
    run: (client) => repeat(breakCheckout)(client, 50),
  },
  {
    id: "fake-password",
    title: "Include a fake password",
    description: "A login error whose message and request body contain an email and a password.",
    notice: "The email and password show as [REDACTED] (redaction).",
    events: 1,
    run: repeat(leakPassword),
  },
  {
    id: "different-bug",
    title: "Different bug, same screen",
    description: "The payment gateway times out on the same checkout page.",
    notice: "A separate issue is created: grouping does not merge different bugs.",
    events: 1,
    run: repeat(failPayment),
  },
];

export function findScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((scenario) => scenario.id === id);
}

export function publicScenario({ id, title, description, notice, events }: Scenario) {
  return { id, title, description, notice, events };
}
