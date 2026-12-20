import type { TracePilotClient } from "tracepilot-node";
import { previewTotal, sampleCart } from "./sample-shop.js";

class ShopError extends Error {
  constructor(name: string, message: string) {
    super(message);
    this.name = name;
  }
}

interface Order {
  id: string;
  total: number;
  refunded: number;
  version: number;
  address?: { city: string; zip: string };
  region: string;
}

function sampleOrder(id: string): Order {
  return { id, total: 1897, refunded: 0, version: 3, region: "IN-MH" };
}

export function updateCartQuantity(sku: string, quantity: number): void {
  if (quantity < 1 || quantity > 99) {
    throw new RangeError(`Quantity for ${sku} must be between 1 and 99, got ${quantity}`);
  }
}

export function parseWebhook(body: string): unknown {
  return JSON.parse(body);
}

export function reserveStock(sku: string, wanted: number, available: number): void {
  if (wanted > available) {
    throw new ShopError(
      "InventoryError",
      `Not enough stock for ${sku}: wanted ${wanted}, ${available} left`,
    );
  }
}

export function fetchShippingRates(carrier: string): never {
  throw new ShopError("ShippingRateError", `Carrier ${carrier} answered 502 Bad Gateway`);
}

export function formatAddress(order: Order): string {
  const address = order.address as { city: string; zip: string };
  return `${address.city} ${address.zip}`;
}

export function sendReceipt(orderId: string): never {
  throw new ShopError(
    "EmailDeliveryWarning",
    `Receipt for ${orderId} queued for retry: mail server is busy`,
  );
}

export function resizeProductImage(file: string): never {
  throw new ShopError("ImageResizeWarning", `Skipped ${file}: HEIC images are not supported`);
}

export function calculateTax(order: Order): never {
  throw new ShopError("TaxRegionError", `No tax table for region ${order.region}`);
}

export function refundOrder(order: Order, amount: number): void {
  if (order.refunded + amount > order.total) {
    throw new ShopError(
      "RefundLimitError",
      `Refund of ${amount} for ${order.id} is more than the ${order.total} paid`,
    );
  }
}

export function searchProducts(query: string, tookMs: number): never {
  throw new ShopError(
    "SearchTimeoutWarning",
    `Search for "${query}" took ${tookMs}ms; showing cached results`,
  );
}

export function saveOrder(order: Order, expectedVersion: number): void {
  if (order.version !== expectedVersion) {
    throw new ShopError(
      "OrderLockError",
      `Order ${order.id} changed while saving (version ${order.version}, expected ${expectedVersion})`,
    );
  }
}

export function convertPrice(currency: string): never {
  throw new ShopError(
    "CurrencyRateWarning",
    `Exchange rate for ${currency} is 3 hours old; using the last known rate`,
  );
}

export function applyCouponCode(code: string): never {
  throw new ShopError("CouponExpiredError", `Coupon ${code} expired but was still accepted`);
}

export function loadSession(sessionId: string): never {
  throw new ShopError("SessionStoreError", `Session store refused a read for ${sessionId}`);
}

function guard(client: TracePilotClient, action: () => void, route: string, page: string): void {
  try {
    action();
  } catch (error) {
    client.captureException(error, { route, tags: { page } });
  }
}

function guardWarning(
  client: TracePilotClient,
  action: () => void,
  route: string,
  page: string,
): void {
  try {
    action();
  } catch (error) {
    client.captureException(error, { route, tags: { page }, level: "warning" });
  }
}

export type Incident = (client: TracePilotClient, index: number) => void;

export const INCIDENTS = {
  cartPreview: (client, index) =>
    guard(client, () => previewTotal(sampleCart(`cart_${700_000 + index}`)), "GET /cart", "cart"),
  cartQuantity: (client) =>
    guard(client, () => updateCartQuantity("TEE-042", 120), "PATCH /cart/items", "cart"),
  webhookParse: (client, index) =>
    guard(
      client,
      () => parseWebhook(`{"event":"payment.captured","id":"pay_${1000 + index}"`),
      "POST /webhooks/payments",
      "webhooks",
    ),
  stock: (client) =>
    guard(client, () => reserveStock("MUG-001", 3, 1), "POST /checkout/reserve", "checkout"),
  shipping: (client) =>
    guard(client, () => fetchShippingRates("BlueDart"), "GET /checkout/shipping", "checkout"),
  address: (client, index) =>
    guard(
      client,
      () => formatAddress(sampleOrder(`ord_${4100 + index}`)),
      "GET /orders/:id",
      "orders",
    ),
  receipt: (client, index) =>
    guardWarning(client, () => sendReceipt(`ord_${4200 + index}`), "POST /orders", "orders"),
  imageResize: (client, index) =>
    guardWarning(
      client,
      () => resizeProductImage(`product-${1000 + index}.heic`),
      "POST /admin/products/images",
      "admin",
    ),
  tax: (client, index) =>
    guard(
      client,
      () => calculateTax({ ...sampleOrder(`ord_${4300 + index}`), region: "AE-DU" }),
      "POST /checkout/tax",
      "checkout",
    ),
  refund: (client, index) =>
    guard(
      client,
      () => refundOrder(sampleOrder(`ord_${4400 + index}`), 2000),
      "POST /admin/refunds",
      "admin",
    ),
  search: (client, index) =>
    guardWarning(
      client,
      () => searchProducts("blue mug", 2400 + index * 37),
      "GET /search",
      "search",
    ),
  orderLock: (client, index) =>
    guard(
      client,
      () => saveOrder(sampleOrder(`ord_${4500 + index}`), 2),
      "PUT /orders/:id",
      "orders",
    ),
  currency: (client) => guardWarning(client, () => convertPrice("USD"), "GET /products", "catalog"),
  coupon: (client) => guard(client, () => applyCouponCode("DIWALI25"), "POST /cart/coupon", "cart"),
  session: (client, index) =>
    guard(client, () => loadSession(`sess_${9000 + index}`), "GET /account", "account"),
  salesReport: (client, index) => {
    client.captureMessage(`Nightly sales report took ${38_000 + index * 911}ms to build`, "info", {
      route: "job: sales-report",
      tags: { page: "jobs" },
    });
  },
} satisfies Record<string, Incident>;

export type IncidentId = keyof typeof INCIDENTS;
