import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { DatabaseSync } from "node:sqlite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "ecommerce.db");

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const sqlite = new DatabaseSync(DB_PATH);
sqlite.exec("PRAGMA journal_mode = WAL;");

sqlite.exec(`
    CREATE TABLE IF NOT EXISTS users (
        userId TEXT PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        email TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password TEXT NOT NULL,
        phone TEXT,
        role TEXT NOT NULL DEFAULT 'customer',
        permissions TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
        productId TEXT PRIMARY KEY,
        sku TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'general',
        price REAL NOT NULL,
        currency TEXT NOT NULL DEFAULT 'USD',
        availableStock INTEGER NOT NULL DEFAULT 0,
        stockVersion INTEGER NOT NULL DEFAULT 1,
        rating REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS carts (
        cartId TEXT PRIMARY KEY,
        currency TEXT NOT NULL DEFAULT 'INR',
        itemsSubtotal REAL NOT NULL
    );

    CREATE TABLE IF NOT EXISTS coupons (
        code TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        value REAL NOT NULL,
        minOrder REAL NOT NULL,
        active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS orders (
        orderId TEXT PRIMARY KEY,
        customerEmail TEXT NOT NULL,
        status TEXT NOT NULL,
        grandTotal REAL NOT NULL,
        createdAt TEXT NOT NULL,
        auditLog TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS reservations (
        reservationId TEXT PRIMARY KEY,
        cartId TEXT NOT NULL,
        sku TEXT NOT NULL,
        reservedQty INTEGER NOT NULL,
        remainingAvailableStock INTEGER NOT NULL,
        stockVersion INTEGER NOT NULL,
        expiresAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS idempotency_cache (
        idemKey TEXT PRIMARY KEY,
        bodyHash TEXT NOT NULL,
        statusCode INTEGER NOT NULL,
        responseBody TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS processed_webhooks (
        eventId TEXT PRIMARY KEY
    );
`);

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
    carts: [
        {
            cartId: "CRT-5520",
            currency: "INR",
            itemsSubtotal: 10000.00
        }
    ],
    coupons: [
        { code: "SAVE15", type: "PERCENTAGE", value: 15, minOrder: 2000, active: 1 },
        { code: "EXPIRED50", type: "PERCENTAGE", value: 50, minOrder: 1000, active: 0 }
    ],
    orders: [
        {
            orderId: "ORD-2026-8841",
            customerEmail: "neel@example.com",
            status: "PACKED",
            grandTotal: 10030.00,
            createdAt: "2026-11-18T10:20:00Z",
            auditLog: []
        },
        {
            orderId: "ORD-2026-8842",
            customerEmail: "buyer@storefront.test",
            status: "DELIVERED",
            grandTotal: 4500.00,
            createdAt: "2026-11-10T14:00:00Z",
            auditLog: []
        }
    ]
};

function seedTables() {
    const insertUser = sqlite.prepare(
        "INSERT INTO users (userId, name, email, password, phone, role, permissions) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    for (const u of INITIAL_DATA.users) {
        insertUser.run(u.userId, u.name, u.email, u.password, u.phone, u.role, JSON.stringify(u.permissions));
    }

    const insertProduct = sqlite.prepare(
        "INSERT INTO products (productId, sku, name, category, price, currency, availableStock, stockVersion, rating) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const p of INITIAL_DATA.products) {
        insertProduct.run(p.productId, p.sku, p.name, p.category, p.price, p.currency, p.availableStock, p.stockVersion, p.rating);
    }

    const insertCart = sqlite.prepare("INSERT INTO carts (cartId, currency, itemsSubtotal) VALUES (?, ?, ?)");
    for (const c of INITIAL_DATA.carts) {
        insertCart.run(c.cartId, c.currency, c.itemsSubtotal);
    }

    const insertCoupon = sqlite.prepare("INSERT INTO coupons (code, type, value, minOrder, active) VALUES (?, ?, ?, ?, ?)");
    for (const c of INITIAL_DATA.coupons) {
        insertCoupon.run(c.code, c.type, c.value, c.minOrder, c.active);
    }

    const insertOrder = sqlite.prepare(
        "INSERT INTO orders (orderId, customerEmail, status, grandTotal, createdAt, auditLog) VALUES (?, ?, ?, ?, ?, ?)"
    );
    for (const o of INITIAL_DATA.orders) {
        insertOrder.run(o.orderId, o.customerEmail, o.status, o.grandTotal, o.createdAt, JSON.stringify(o.auditLog));
    }
}

export function resetDatabase(seedProfile = "default_regression") {
    sqlite.exec(`
        DELETE FROM users;
        DELETE FROM products;
        DELETE FROM carts;
        DELETE FROM coupons;
        DELETE FROM orders;
        DELETE FROM reservations;
        DELETE FROM idempotency_cache;
        DELETE FROM processed_webhooks;
    `);
    seedTables();

    const userCount = sqlite.prepare("SELECT COUNT(*) AS count FROM users").get().count;
    const productCount = sqlite.prepare("SELECT COUNT(*) AS count FROM products").get().count;
    const orderCount = sqlite.prepare("SELECT COUNT(*) AS count FROM orders").get().count;

    return {
        status: "reset_complete",
        seedProfile,
        databasePath: DB_PATH,
        restoredEntities: {
            users: userCount,
            products: productCount,
            orders: orderCount
        }
    };
}

// Seed automatically only on first run when database is empty so changes persist across restarts
const existingUsers = sqlite.prepare("SELECT COUNT(*) AS count FROM users").get().count;
const existingProducts = sqlite.prepare("SELECT COUNT(*) AS count FROM products").get().count;
if (existingUsers === 0 && existingProducts === 0) {
    seedTables();
}