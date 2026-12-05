// JWT verification (401) & RBAC role authorization (403)
import jwt from "jsonwebtoken";

export const JWT_SECRET = "qa-ecommerce-secret-key-2026";

export function authenticate(req, res, next) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith("Bearer ")) {
        return res.status(401).json({
            status: "error",
            code: "AUTH_MISSING_TOKEN",
            message: "Bearer token is required."
        });
    }

    try {
        req.user = jwt.verify(header.slice(7), JWT_SECRET);
        next();
    } catch {
        return res.status(401).json({
            status: "error",
            code: "AUTH_INVALID_TOKEN",
            message: "Access token is invalid or expired."
        });
    }
}

export function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!allowedRoles.includes(req.user?.role)) {
            return res.status(403).json({
                status: "error",
                code: "RBAC_SCOPE_FORBIDDEN",
                message: `Role '${req.user?.role}' is not permitted to perform this action.`
            });
        }
        next();
    };
}