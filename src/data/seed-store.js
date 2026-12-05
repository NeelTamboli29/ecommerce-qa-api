const INITIAL_DATA = {
    users: [
        {
            userId: "USR-9012",
            name: "Store Ops Lead",
            email: "ops.lead@storefront.test",
            password: "StrongPassword@2026",
            phone: null,
            role: "store_ops",
            permissions: ["catalog:write", "orders:manage", "reports:export"]
        },
        {
            userId: "USR-1001",
            name: "Default Buyer",
            email: "buyer@storefront.test",
            password: "BuyerPassword@2026",
            phone: null,
            role: "customer",
            permissions: ["cart:write", "orders:read"]
        }
    ],
    products: [
        {
            productId: "PRD-1045",
            sku: "KB-PRO-RGB-BLK",
            name: "Tactile Pro 75% Mechanical Keyboard",
            category: "peripherals",
            price: 149.99,
            currency: "USD",
            availableStock: 38,
            stockVersion: 14,
            rating: 4.8
        },
        {
            productId: "PRD-1046",
            sku: "KB-LITE-65-WHT",
            name: "Compact 65% Wireless Mechanical Keyboard",
            category: "peripherals",
            price: 89.99,
            currency: "USD",
            availableStock: 1,
            stockVersion: 5,
            rating: 4.5
        },
        {
            productId: "PRD-1047",
            sku: "MS-ULTRA-PRO",
            name: "Ultralight Pro Gaming Mouse",
            category: "peripherals",
            price: 79.50,
            currency: "USD",
            availableStock: 25,
            stockVersion: 9,
            rating: 4.7
        },
        {
            productId: "PRD-1048",
            sku: "MON-27-4K-IPS",
            name: "27-inch 4K IPS Creator Monitor",
            category: "monitors",
            price: 399.00,
            currency: "USD",
            availableStock: 12,
            stockVersion: 3,
            rating: 4.9
        }
    ],
    carts: {
        "CRT-5520": {
            cartId: "CRT-5520",
            currency: "INR",
            itemsSubtotal: 10000.00
        }
    },
    coupons: {
        SAVE15: { code: "SAVE15", type: "PERCENTAGE", value: 15, minOrder: 2000, active: true },
        EXPIRED50: { code: "EXPIRED50", type: "PERCENTAGE", value: 50, minOrder: 1000, active: false }
    },
    orders: {
        "ORD-2026-8841": {
            orderId: "ORD-2026-8841",
            customerEmail: "neel@example.com",
            status: "PACKED",
            grandTotal: 10030.00,
            createdAt: "2026-11-18T10:20:00Z",
            auditLog: []
        },
        "ORD-2026-8842": {
            orderId: "ORD-2026-8842",
            customerEmail: "buyer@storefront.test",
            status: "DELIVERED",
            grandTotal: 4500.00,
            createdAt: "2026-11-10T14:00:00Z",
            auditLog: []
        }
    },
    reservations: [],
    idempotencyCache: {},
    processedWebhooks: []
};

export let db = structuredClone(INITIAL_DATA);

export function resetDatabase(seedProfile = "default_regression") {
    db = structuredClone(INITIAL_DATA);
    return {
        status: "reset_complete",
        seedProfile,
        restoredEntities: {
            users: db.users.length,
            products: db.products.length,
            orders: Object.keys(db.orders).length
        }
    };
}