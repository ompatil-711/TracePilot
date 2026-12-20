export interface CartItem {
  sku: string;
  price: number;
  quantity: number;
}

export interface Cart {
  id: string;
  items: CartItem[];
  coupon?: { percent: number };
}

export class PaymentTimeoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentTimeoutError";
  }
}

export class LoginError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LoginError";
  }
}

function subtotal(cart: Cart): number {
  return cart.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}

export function applyCoupon(cart: Cart): number {
  const coupon = cart.coupon as { percent: number };
  return subtotal(cart) * (1 - coupon.percent / 100);
}

export function previewTotal(cart: Cart): number {
  const coupon = cart.coupon as { percent: number };
  return Math.round(subtotal(cart) * (1 - coupon.percent / 100));
}

export function checkout(cart: Cart): { total: number } {
  return { total: applyCoupon(cart) };
}

export function chargeCard(cart: Cart, gatewayMs: number): never {
  throw new PaymentTimeoutError(
    `Payment gateway did not answer in ${gatewayMs}ms for cart ${cart.id}`,
  );
}

export function login(email: string, password: string): never {
  throw new LoginError(`Login failed for ${email} with password=${password}`);
}

export function sampleCart(id: string, withCoupon = false): Cart {
  return {
    id,
    items: [
      { sku: "MUG-001", price: 349, quantity: 2 },
      { sku: "TEE-042", price: 799, quantity: 1 },
    ],
    ...(withCoupon ? { coupon: { percent: 10 } } : {}),
  };
}
