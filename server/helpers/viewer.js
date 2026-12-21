import jwt from "jsonwebtoken";
import Session from "../models/Session.js";

// Who is looking at a public page (for their votes and Join/Moderator state).
// Returns the user's id if their login token and its session are still valid,
// otherwise null. Unlike Auth, it never blocks the request.
export async function getViewerId(req) {
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) return null;

    try {
        const decoded = jwt.verify(header.slice(7).trim(), process.env.JWT_SECRET);
        if (!decoded?.sessionId || !decoded?.userId) return null;

        const session = await Session.findById(decoded.sessionId).select("userId expiresAt");
        if (!session) return null;
        if (String(session.userId) !== String(decoded.userId)) return null;
        if (session.expiresAt.getTime() <= Date.now()) return null;

        return String(session.userId);
    } catch {
        return null;
    }
}
