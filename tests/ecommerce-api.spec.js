// Automated positive, negative, concurrency & boundary API tests (Playwright)
import { test, expect } from "@playwright/test";

const API_BASE = "/api/v1";

/**
 * Authenticates a user and returns their JWT access token.
 */
async function getToken(request, email, password, roleScope = undefined) {
  const payload = roleScope ? { email, password, roleScope } : { email, password };
  const res = await request.post(`${API_BASE}/ecommerce/auth/login`, { data: payload });
  expect(res.status()).toBe(200);
  const body = await res.json();
  return body.data.accessToken;
}

test.beforeEach(async ({ request }) => {
  const res = await request.post(`${API_BASE}/test/reset`, {
    data: { seedProfile: "default_regression" },
  });
  expect(res.status()).toBe(200);
});

test("RBAC blocks customer from ops endpoints", async ({ request }) => {
  const buyerToken = await getToken(request, "buyer@storefront.test", "BuyerPassword@2026");

  const res = await request.patch(`${API_BASE}/ecommerce/orders/ORD-2026-8841/status`, {
    headers: { Authorization: `Bearer ${buyerToken}` },
    data: { targetStatus: "SHIPPED", trackingNumber: "BD-12345" },
  });

  expect(res.status()).toBe(403);
  const body = await res.json();
  expect(body.code).toBe("RBAC_SCOPE_FORBIDDEN");
});

test("Optimistic lock prevents overselling last unit", async ({ request }) => {
  const token = await getToken(request, "buyer@storefront.test", "BuyerPassword@2026");
  const headers = { Authorization: `Bearer ${token}` };
  const payload = {
    cartId: "CRT-5520",
    sku: "KB-LITE-65-WHT",
    quantity: 1,
    expectedStockVersion: 5,
  };

  const first = await request.post(`${API_BASE}/ecommerce/cart/reserve`, { headers, data: payload });
  const second = await request.post(`${API_BASE}/ecommerce/cart/reserve`, { headers, data: payload });

  expect(first.status()).toBe(201);
  expect(second.status()).toBe(409);
  const secondBody = await second.json();
  expect(secondBody.code).toBe("INVENTORY_CONFLICT");
});

test("GST calculation intra-state vs inter-state", async ({ request }) => {
  const token = await getToken(request, "buyer@storefront.test", "BuyerPassword@2026");
  const headers = { Authorization: `Bearer ${token}` };

  const gjRes = await request.post(`${API_BASE}/ecommerce/checkout/calculate`, {
    headers,
    data: { cartId: "CRT-5520", couponCode: "SAVE15", shippingAddress: { state: "GJ" } },
  });
  expect(gjRes.status()).toBe(200);
  const gjData = (await gjRes.json()).data;
  expect(gjData.taxBreakdown).toEqual({
    cgst: 765.0,
    sgst: 765.0,
    igst: 0.0,
    totalTax: 1530.0,
  });
  expect(gjData.grandTotal).toBe(10030.0);

  const mhRes = await request.post(`${API_BASE}/ecommerce/checkout/calculate`, {
    headers,
    data: { cartId: "CRT-5520", couponCode: "SAVE15", shippingAddress: { state: "MH" } },
  });
  expect(mhRes.status()).toBe(200);
  const mhData = (await mhRes.json()).data;
  expect(mhData.taxBreakdown).toEqual({
    cgst: 0.0,
    sgst: 0.0,
    igst: 1530.0,
    totalTax: 1530.0,
  });
});

test("Payment idempotency replay and payload mismatch", async ({ request }) => {
  const token = await getToken(request, "buyer@storefront.test", "BuyerPassword@2026");
  const headers = {
    Authorization: `Bearer ${token}`,
    "Idempotency-Key": "playwright-idem-001",
  };
  const body = { orderId: "ORD-2026-8841", amount: 10030.0, currency: "INR" };

  const r1 = await request.post(`${API_BASE}/ecommerce/payments`, { headers, data: body });
  const r2 = await request.post(`${API_BASE}/ecommerce/payments`, { headers, data: body });
  const r3 = await request.post(`${API_BASE}/ecommerce/payments`, {
    headers,
    data: { ...body, amount: 99999.0 },
  });

  expect(r1.status()).toBe(201);
  const r1Body = await r1.json();
  expect(r1Body.idempotentReplay).toBe(false);

  expect(r2.status()).toBe(201);
  const r2Body = await r2.json();
  expect(r2Body.idempotentReplay).toBe(true);
  expect(r2Body.data.paymentId).toBe(r1Body.data.paymentId);

  expect(r3.status()).toBe(409);
});

test("Order state machine blocks illegal transition", async ({ request }) => {
  const opsToken = await getToken(
    request,
    "ops.lead@storefront.test",
    "StrongPassword@2026",
    "store_ops"
  );

  const res = await request.patch(`${API_BASE}/ecommerce/orders/ORD-2026-8842/status`, {
    headers: { Authorization: `Bearer ${opsToken}` },
    data: { targetStatus: "CANCELLED" },
  });

  expect(res.status()).toBe(409);
  const body = await res.json();
  expect(body.code).toBe("INVALID_STATE_TRANSITION");
});

test("User signup rejects duplicate email and allows login", async ({ request }) => {
  const signupRes = await request.post(`${API_BASE}/ecommerce/auth/signup`, {
    data: {
      name: "New Buyer",
      email: "new.buyer@storefront.test",
      password: "NewPassword@2026",
      phone: "+91-9876543210",
    },
  });
  expect(signupRes.status()).toBe(201);
  const signupBody = await signupRes.json();
  expect(signupBody.data.email).toBe("new.buyer@storefront.test");
  expect(signupBody.data.role).toBe("customer");
  expect(signupBody.data.accessToken).toBeTruthy();

  const dupRes = await request.post(`${API_BASE}/ecommerce/auth/signup`, {
    data: {
      name: "Duplicate Buyer",
      email: "NEW.BUYER@storefront.test",
      password: "AnotherPassword@2026",
    },
  });
  expect(dupRes.status()).toBe(409);
  expect((await dupRes.json()).code).toBe("EMAIL_ALREADY_EXISTS");

  const token = await getToken(request, "new.buyer@storefront.test", "NewPassword@2026");
  expect(token).toBeTruthy();
});

test("User can update and remove profile", async ({ request }) => {
  const signupRes = await request.post(`${API_BASE}/ecommerce/auth/signup`, {
    data: {
      name: "Profile Tester",
      email: "profile.tester@storefront.test",
      password: "InitPassword@2026",
    },
  });
  expect(signupRes.status()).toBe(201);
  const token = (await signupRes.json()).data.accessToken;
  const headers = { Authorization: `Bearer ${token}` };

  const updateRes = await request.patch(`${API_BASE}/ecommerce/profile`, {
    headers,
    data: {
      name: "Updated Tester",
      email: "updated.tester@storefront.test",
      phone: "+91-9999988888",
      password: "UpdatedPassword@2026",
    },
  });
  expect(updateRes.status()).toBe(200);
  const updateBody = await updateRes.json();
  expect(updateBody.data.name).toBe("Updated Tester");
  expect(updateBody.data.email).toBe("updated.tester@storefront.test");
  expect(updateBody.data.phone).toBe("+91-9999988888");
  expect(updateBody.data.password).toBeUndefined();

  const newToken = await getToken(request, "updated.tester@storefront.test", "UpdatedPassword@2026");
  expect(newToken).toBeTruthy();

  const delRes = await request.delete(`${API_BASE}/ecommerce/profile`, {
    headers: { Authorization: `Bearer ${newToken}` },
  });
  expect(delRes.status()).toBe(200);

  const afterDelProfile = await request.get(`${API_BASE}/ecommerce/profile`, {
    headers: { Authorization: `Bearer ${newToken}` },
  });
  expect(afterDelProfile.status()).toBe(404);

  const afterDelLogin = await request.post(`${API_BASE}/ecommerce/auth/login`, {
    data: { email: "updated.tester@storefront.test", password: "UpdatedPassword@2026" },
  });
  expect(afterDelLogin.status()).toBe(401);
});
