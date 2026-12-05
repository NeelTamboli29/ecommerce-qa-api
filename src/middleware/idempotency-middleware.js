import crypto from "crypto";
import { sqlite } from "../data/seed-store.js";

export function enforceIdempotency(req, res, next) {
    const key = req.headers["idempotency-key"];
    if (!key) {
        return res.status(400).json({
            status: "error",
            code: "MISSING_IDEMPOTENCY_KEY",
            message: "Idempotency-Key header is required for payment requests."
        });
    }

    const bodyHash = crypto
        .createHash("sha256")
        .update(JSON.stringify(req.body || {}))
        .digest("hex");

    const cached = sqlite
        .prepare("SELECT bodyHash, statusCode, responseBody FROM idempotency_cache WHERE idemKey = ?")
        .get(key);

    if (cached) {
        if (cached.bodyHash !== bodyHash) {
            return res.status(409).json({
                status: "error",
                code: "IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_BODY",
                message: "Idempotency-Key was already used with a different payment amount or payload."
            });
        }
        return res.status(cached.statusCode).json({
            ...JSON.parse(cached.responseBody),
            idempotentReplay: true
        });
    }

    const originalJson = res.json.bind(res);
    res.json = (payload) => {
        sqlite
            .prepare("INSERT OR REPLACE INTO idempotency_cache (idemKey, bodyHash, statusCode, responseBody) VALUES (?, ?, ?, ?)")
            .run(key, bodyHash, res.statusCode, JSON.stringify(payload));
        return originalJson(payload);
    };

    next();
}
