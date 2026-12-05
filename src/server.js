// Express entry point, JSON parser, and route mounting
import express from "express";
import ecommerceRoutes from "./routes/ecommerce-routes.js";
import { resetDatabase, sqlite } from "./data/seed-store.js";

const app = express();
const startTime = Date.now();
app.use(express.json());

// E-Commerce Domain Routes
app.use("/api/v1/ecommerce", ecommerceRoutes);

// QA Utility: Deterministic State Reset
app.post("/api/v1/test/reset", (req, res) => {
    if (process.env.NODE_ENV === "production") {
        return res.status(403).json({ status: "error", code: "ENDPOINT_DISABLED_IN_PROD" });
    }
    const t0 = Date.now();
    const result = resetDatabase(req.body?.seedProfile);
    res.json({ ...result, durationMs: Date.now() - t0 });
});

// QA Utility: Error & Latency Simulator
app.get("/api/v1/test/simulate", async (req, res) => {
    const status = Number(req.query.status || 503);
    const delayMs = Number(req.query.delayMs || 0);
    if (status < 200 || status > 599) {
        return res.status(400).json({ status: "error", code: "INVALID_STATUS_CODE" });
    }
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    if (req.query.retryAfterSec) res.setHeader("Retry-After", String(req.query.retryAfterSec));
    res.status(status).json({ status: "simulated_error", simulatedStatus: status, injectedDelayMs: delayMs });
});

// QA Utility: Health Check
app.get("/api/v1/health", (req, res) => {
    sqlite.prepare("SELECT 1").get();
    res.json({
        status: "UP",
        uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
        dependencies: { database: "SQLITE_CONNECTED", cache: "SQLITE_CONNECTED" }
    });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`E-Commerce QA API listening on http://localhost:${PORT}`));