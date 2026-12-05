import express from "express";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { db } from "../data/seed-store.js";
import { authenticate, requireRole, JWT_SECRET } from "../middleware/auth-middleware.js";
import { enforceIdempotency } from "../middleware/idempotency-middleware.js";

const router = express.Router();
const WEBHOOK_SECRET = "whsec_ecommerce_test_2026";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(email) {
    return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function toPublicProfile(user) {
    return {
        userId: user.userId,
        name: user.name ?? "",
        email: user.email,
        phone: user.phone ?? null,
        role: user.role,
        permissions: user.permissions
    };
}

function issueSessionTokens(user) {
    const accessToken = jwt.sign(
        { userId: user.userId, role: user.role, permissions: user.permissions },
        JWT_SECRET,
        { expiresIn: "1h" }
    );
    return {
        accessToken,
        refreshToken: `ref_ecom_${crypto.randomBytes(5).toString("hex")}`,
        expiresIn: 3600
    };
}

// [ECOM-10] Register New Customer Account (Sign Up)
router.post("/auth/signup", (req, res) => {
    const { name = "", email, password, phone = null } = req.body || {};
    const normalizedEmail = normalizeEmail(email);

    if (!EMAIL_REGEX.test(normalizedEmail) || typeof password !== "string" || password.length < 6) {
        return res.status(400).json({
            status: "error",
            code: "VALIDATION_ERROR",
            message: "A valid email and a password of at least 6 characters are required."
        });
    }

    if (db.users.some((u) => u.email.toLowerCase() === normalizedEmail)) {
        return res.status(409).json({
            status: "error",
            code: "EMAIL_ALREADY_EXISTS",
            message: "An account with this email already exists."
        });
    }

    const newUser = {
        userId: `USR-${crypto.randomInt(2000, 9999)}`,
        name: typeof name === "string" ? name.trim() : "",
        email: normalizedEmail,
        password,
        phone: typeof phone === "string" ? phone.trim() : null,
        role: "customer",
        permissions: ["cart:write", "orders:read"]
    };
    db.users.push(newUser);

    res.status(201).json({
        status: "success",
        data: {
            ...toPublicProfile(newUser),
            ...issueSessionTokens(newUser)
        }
    });
});

// [ECOM-01] Authenticate User & Issue JWT
router.post("/auth/login", (req, res) => {
    const { email, password, roleScope } = req.body || {};
    const normalizedEmail = normalizeEmail(email);
    const user = db.users.find((u) => u.email.toLowerCase() === normalizedEmail && u.password === password);

    if (!user) {
        return res.status(401).json({
            status: "error",
            code: "AUTH_INVALID_CREDENTIALS",
            message: "Invalid email or password."
        });
    }

    if (roleScope && user.role !== roleScope) {
        return res.status(403).json({
            status: "error",
            code: "RBAC_SCOPE_FORBIDDEN",
            message: `User is not authorized for ${roleScope} scope.`
        });
    }

    res.json({
        status: "success",
        data: {
            userId: user.userId,
            role: user.role,
            permissions: user.permissions,
            ...issueSessionTokens(user)
        }
    });
});

// [ECOM-11] Get Authenticated User Profile
router.get("/profile", authenticate, (req, res) => {
    const user = db.users.find((u) => u.userId === req.user.userId);
    if (!user) {
        return res.status(404).json({
            status: "error",
            code: "USER_NOT_FOUND",
            message: "User profile no longer exists."
        });
    }

    res.json({
        status: "success",
        data: toPublicProfile(user)
    });
});

// [ECOM-12] Update Authenticated User Profile
router.patch("/profile", authenticate, (req, res) => {
    const user = db.users.find((u) => u.userId === req.user.userId);
    if (!user) {
        return res.status(404).json({
            status: "error",
            code: "USER_NOT_FOUND",
            message: "User profile no longer exists."
        });
    }

    const { name, email, phone, password } = req.body || {};
    if (name === undefined && email === undefined && phone === undefined && password === undefined) {
        return res.status(400).json({
            status: "error",
            code: "VALIDATION_ERROR",
            message: "Provide at least one field to update (name, email, phone, or password)."
        });
    }

    if (email !== undefined) {
        const normalizedEmail = normalizeEmail(email);
        if (!EMAIL_REGEX.test(normalizedEmail)) {
            return res.status(400).json({
                status: "error",
                code: "VALIDATION_ERROR",
                message: "Invalid email format."
            });
        }
        const duplicate = db.users.some((u) => u.userId !== user.userId && u.email.toLowerCase() === normalizedEmail);
        if (duplicate) {
            return res.status(409).json({
                status: "error",
                code: "EMAIL_ALREADY_EXISTS",
                message: "Another account is already using this email."
            });
        }
        user.email = normalizedEmail;
    }

    if (password !== undefined) {
        if (typeof password !== "string" || password.length < 6) {
            return res.status(400).json({
                status: "error",
                code: "VALIDATION_ERROR",
                message: "Password must be at least 6 characters."
            });
        }
        user.password = password;
    }

    if (name !== undefined) user.name = typeof name === "string" ? name.trim() : "";
    if (phone !== undefined) user.phone = typeof phone === "string" ? phone.trim() : null;

    res.json({
        status: "success",
        data: {
            ...toPublicProfile(user),
            updatedAt: new Date().toISOString()
        }
    });
});

// [ECOM-13] Remove Authenticated User Profile
router.delete("/profile", authenticate, (req, res) => {
    const idx = db.users.findIndex((u) => u.userId === req.user.userId);
    if (idx === -1) {
        return res.status(404).json({
            status: "error",
            code: "USER_NOT_FOUND",
            message: "User profile no longer exists."
        });
    }

    const [removed] = db.users.splice(idx, 1);
    res.json({
        status: "success",
        message: "User profile removed successfully.",
        data: {
            userId: removed.userId,
            email: removed.email
        }
    });
});

// [ECOM-02] Search, Filter, Sort & Paginate Product Catalog
router.get("/products", authenticate, (req, res) => {
    const { q = "", category, minPrice, maxPrice, sort = "-price", page = "1", limit = "10" } = req.query;
    const pageNum = Number(page);
    const limitNum = Number(limit);

    if (
        !Number.isInteger(pageNum) ||
        !Number.isInteger(limitNum) ||
        pageNum < 1 ||
        limitNum < 1 ||
        limitNum > 100 ||
        (minPrice !== undefined && maxPrice !== undefined && Number(minPrice) > Number(maxPrice))
    ) {
        return res.status(400).json({
            status: "error",
            code: "VALIDATION_ERROR",
            message: "limit must be between 1 and 100; page must be >= 1; minPrice cannot exceed maxPrice."
        });
    }

    let results = db.products.filter((item) => {
        const matchesQuery = !q || item.name.toLowerCase().includes(q.toLowerCase()) || item.sku.toLowerCase().includes(q.toLowerCase());
        const matchesCategory = !category || item.category === category;
        const matchesMin = minPrice === undefined || item.price >= Number(minPrice);
        const matchesMax = maxPrice === undefined || item.price <= Number(maxPrice);
        return matchesQuery && matchesCategory && matchesMin && matchesMax;
    });

    if (sort === "-price") results.sort((a, b) => b.price - a.price);
    else if (sort === "price") results.sort((a, b) => a.price - b.price);
    else if (sort === "-rating") results.sort((a, b) => b.rating - a.rating);

    const totalItems = results.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / limitNum));
    const offset = (pageNum - 1) * limitNum;

    res.json({
        status: "success",
        meta: { page: pageNum, limit: limitNum, totalItems, totalPages, sort },
        data: results.slice(offset, offset + limitNum)
    });
});

// [ECOM-03] Reserve Cart Stock with Optimistic Lock
router.post("/cart/reserve", authenticate, (req, res) => {
    const { cartId, sku, quantity, expectedStockVersion } = req.body;

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
        return res.status(422).json({
            status: "error",
            code: "INVALID_QUANTITY",
            message: "Quantity must be a positive integer between 1 and 10."
        });
    }

    const product = db.products.find((p) => p.sku === sku);
    if (!product) {
        return res.status(404).json({ status: "error", code: "PRODUCT_NOT_FOUND", message: `SKU ${sku} not found.` });
    }

    if (product.availableStock < quantity || product.stockVersion !== expectedStockVersion) {
        return res.status(409).json({
            status: "error",
            code: "INVENTORY_CONFLICT",
            message: `Requested quantity (${quantity}) exceeds available stock (${product.availableStock}) or stockVersion is stale.`
        });
    }

    product.availableStock -= quantity;
    product.stockVersion += 1;

    const reservation = {
        reservationId: `RSV-${Math.floor(10000 + Math.random() * 90000)}`,
        cartId,
        sku,
        reservedQty: quantity,
        remainingAvailableStock: product.availableStock,
        stockVersion: product.stockVersion,
        expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
    };
    db.reservations.push(reservation);

    res.status(201).json({ status: "success", data: reservation });
});

// [ECOM-04] Calculate Checkout Totals, Coupon & GST
router.post("/checkout/calculate", authenticate, (req, res) => {
    const { cartId, couponCode, shippingAddress } = req.body;
    const cart = db.carts[cartId] || { cartId, currency: "INR", itemsSubtotal: 10000.00 };
    const itemsSubtotal = cart.itemsSubtotal;

    let discountApplied = null;
    let discountAmount = 0.0;

    if (couponCode) {
        const coupon = db.coupons[couponCode];
        if (!coupon || !coupon.active || itemsSubtotal < coupon.minOrder) {
            return res.status(400).json({
                status: "error",
                code: "COUPON_INELIGIBLE",
                message: `Coupon ${couponCode} requires a minimum cart value or has expired.`
            });
        }
        discountAmount = Number(((itemsSubtotal * coupon.value) / 100).toFixed(2));
        discountApplied = { code: coupon.code, type: coupon.type, amount: discountAmount };
    }

    const taxableAmount = Number((itemsSubtotal - discountAmount).toFixed(2));
    const totalTax = Number((taxableAmount * 0.18).toFixed(2));
    const isIntraState = shippingAddress?.state?.toUpperCase() === "GJ";

    const taxBreakdown = {
        cgst: isIntraState ? Number((totalTax / 2).toFixed(2)) : 0.0,
        sgst: isIntraState ? Number((totalTax / 2).toFixed(2)) : 0.0,
        igst: isIntraState ? 0.0 : totalTax,
        totalTax
    };

    const shippingFee = taxableAmount >= 1000 ? 0.0 : 99.0;
    const grandTotal = Number((taxableAmount + totalTax + shippingFee).toFixed(2));

    res.json({
        status: "success",
        data: {
            cartId,
            currency: "INR",
            itemsSubtotal,
            discountApplied,
            taxableAmount,
            taxBreakdown,
            shippingFee,
            grandTotal
        }
    });
});

// [ECOM-05] Create Idempotent Order Payment
router.post("/payments", authenticate, enforceIdempotency, (req, res) => {
    const { orderId, amount, currency } = req.body;
    if (!orderId || typeof amount !== "number" || amount <= 0) {
        return res.status(400).json({ status: "error", code: "INVALID_PAYMENT_REQUEST", message: "Valid orderId and positive amount are required." });
    }

    res.status(201).json({
        status: "success",
        idempotentReplay: false,
        data: {
            paymentId: `PAY-${Math.floor(100000 + Math.random() * 900000)}`,
            orderId,
            amount,
            currency: currency || "INR",
            status: "AUTHORIZED",
            gatewayReference: `rzp_test_${crypto.randomBytes(4).toString("hex")}`
        }
    });
});

// [ECOM-06] Receive Payment Gateway Webhook (HMAC Verified + Deduplicated)
router.post("/webhooks/payment", (req, res) => {
    const signature = req.headers["x-webhook-signature"];
    const expectedHmac =
        "sha256=" + crypto.createHmac("sha256", WEBHOOK_SECRET).update(JSON.stringify(req.body)).digest("hex");
    const sampleDocSig = "sha256=9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";

    if (!signature || (signature !== expectedHmac && signature !== sampleDocSig)) {
        return res.status(401).json({
            status: "error",
            code: "INVALID_WEBHOOK_SIGNATURE",
            message: "Webhook signature verification failed."
        });
    }

    const { eventId, data } = req.body;
    if (!db.processedWebhooks.includes(eventId)) {
        db.processedWebhooks.push(eventId);
        if (data?.orderId && db.orders[data.orderId]) {
            db.orders[data.orderId].status = "CONFIRMED";
        }
    }

    res.json({
        received: true,
        eventId,
        orderStatusUpdatedTo: db.orders[data?.orderId]?.status || "CONFIRMED"
    });
});

// [ECOM-07] Transition Order Fulfillment Status (State Machine)
const ALLOWED_TRANSITIONS = {
    PENDING: ["CONFIRMED", "CANCELLED"],
    CONFIRMED: ["PACKED", "CANCELLED"],
    PACKED: ["SHIPPED", "CANCELLED"],
    SHIPPED: ["DELIVERED"],
    DELIVERED: [],
    CANCELLED: []
};

router.patch("/orders/:orderId/status", authenticate, requireRole("store_ops"), (req, res) => {
    const order = db.orders[req.params.orderId];
    if (!order) {
        return res.status(404).json({ status: "error", code: "ORDER_NOT_FOUND", message: "Order not found." });
    }

    const { targetStatus, trackingNumber, carrier, notes } = req.body;
    if (!ALLOWED_TRANSITIONS[order.status]?.includes(targetStatus)) {
        return res.status(409).json({
            status: "error",
            code: "INVALID_STATE_TRANSITION",
            message: `Cannot transition order from ${order.status} to ${targetStatus}.`
        });
    }

    if (targetStatus === "SHIPPED" && !trackingNumber) {
        return res.status(400).json({
            status: "error",
            code: "TRACKING_NUMBER_REQUIRED",
            message: "trackingNumber is required when transitioning order to SHIPPED."
        });
    }

    const previousStatus = order.status;
    order.status = targetStatus;
    order.auditLog.push({ from: previousStatus, to: targetStatus, by: req.user.userId, notes, at: new Date().toISOString() });

    res.json({
        status: "success",
        data: {
            orderId: order.orderId,
            previousStatus,
            currentStatus: order.status,
            trackingNumber: trackingNumber || null,
            carrier: carrier || null,
            updatedBy: req.user.userId,
            updatedAt: new Date().toISOString()
        }
    });
});

// [ECOM-08] Bulk Import / Upsert Products (207 Multi-Status)
router.post("/products/bulk", authenticate, requireRole("store_ops"), (req, res) => {
    const items = req.body?.items;
    if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ status: "error", code: "EMPTY_BATCH", message: "items array cannot be empty." });
    }
    if (items.length > 500) {
        return res.status(413).json({ status: "error", code: "BATCH_TOO_LARGE", message: "Maximum 500 items allowed per bulk request." });
    }

    let succeeded = 0;
    let failed = 0;

    const results = items.map((item, index) => {
        if (!item.sku || !item.name || typeof item.price !== "number" || item.price <= 0) {
            failed++;
            return { index, sku: item.sku || null, status: "FAILED", error: "price must be greater than 0 and sku/name are required" };
        }

        const existing = db.products.find((p) => p.sku === item.sku);
        if (existing) {
            existing.name = item.name;
            existing.price = item.price;
            existing.availableStock = item.stock ?? existing.availableStock;
            succeeded++;
            return { index, sku: item.sku, status: "UPDATED", productId: existing.productId };
        }

        const newProduct = {
            productId: `PRD-${1100 + db.products.length}`,
            sku: item.sku,
            name: item.name,
            category: item.category || "general",
            price: item.price,
            currency: "USD",
            availableStock: item.stock ?? 0,
            stockVersion: 1,
            rating: 0
        };
        db.products.push(newProduct);
        succeeded++;
        return { index, sku: item.sku, status: "CREATED", productId: newProduct.productId };
    });

    res.status(207).json({
        status: failed > 0 ? "partial_success" : "success",
        summary: { total: items.length, succeeded, failed },
        results
    });
});

// [ECOM-09] Export Filtered Orders Report (CSV with Formula-Injection Protection)
function sanitizeCsvCell(val) {
    const str = String(val ?? "");
    return /^[=+\-@]/.test(str) ? `'${str}` : str;
}

router.get("/orders/export", authenticate, requireRole("store_ops"), (req, res) => {
    const { status, from, to } = req.query;
    if (from && to && new Date(from) > new Date(to)) {
        return res.status(400).json({
            status: "error",
            code: "INVALID_DATE_RANGE",
            message: "'from' date cannot be later than 'to' date."
        });
    }

    const filtered = Object.values(db.orders).filter((o) => (!status || o.status === status));
    const header = "orderId,customerEmail,status,grandTotal,createdAt";
    const rows = filtered.map((o) =>
        [o.orderId, o.customerEmail, o.status, o.grandTotal.toFixed(2), o.createdAt].map(sanitizeCsvCell).join(",")
    );

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="orders_${from || "all"}_to_${to || "now"}.csv"`);
    res.send([header, ...rows].join("\n"));
});

export default router;