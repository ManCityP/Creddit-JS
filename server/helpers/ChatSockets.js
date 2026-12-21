import jwt from "jsonwebtoken";
import Session from "../models/Session.js";
import Conversation from "../models/Conversation.js";


// ==================== Session validation ====================

async function validSession(userId, sessionId) {
    return Boolean(await Session.exists({
        _id: sessionId,
        userId,
        expiresAt: { $gt: new Date() }
    }));
}


// ==================== Get connected sockets ====================

function getUserSockets(io, userId) {

    const ids = io.sockets.adapter.rooms.get(
        `user:${userId}`
    ) || new Set();

    return [...ids]
        .map(id => io.sockets.sockets.get(id))
        .filter(socket => socket?.connected);
}


// ==================== Online status ====================

export function isUserOnline(io, userId) {

    return getUserSockets(io, userId).length > 0;
}


// ==================== Batch session validation ====================

async function validateSockets(sockets) {

    if (sockets.length === 0) return [];

    const sessionIds = [
        ...new Set(
            sockets.map(socket => socket.data.sessionId)
        )
    ];

    // One database query for all sessions.
    const sessions = await Session.find({
        _id: { $in: sessionIds },
        expiresAt: { $gt: new Date() }
    })
        .select("_id userId expiresAt")
        .lean();

    const sessionMap = new Map(
        sessions.map(session => [
            String(session._id),
            session
        ])
    );

    return sockets.filter(socket => {

        if (!socket.connected) return false;

        const session = sessionMap.get(
            String(socket.data.sessionId)
        );

        if (
            session &&
            String(session.userId) === socket.data.userId &&
            new Date(session.expiresAt).getTime() > Date.now()
        ) {
            return true;
        }

        socket.emit("session_expired");
        socket.disconnect(true);

        return false;
    });
}


// ==================== Send notifications ====================

export async function notifyUsers(
    io, userIds, event, payload
) {
    try {

        const uniqueUserIds = [
            ...new Set(userIds.map(String))
        ];

        const sockets = uniqueUserIds.flatMap(
            userId => getUserSockets(io, userId)
        );

        const authorizedSockets = await validateSockets(
            sockets
        );

        for (const socket of authorizedSockets) {
            if (socket.connected) {
                socket.emit(event, payload);
            }
        }

    } catch (error) {
        console.error(
            "Chat notification failed:",
            error.message
        );
    }
}


// ==================== Socket configuration ====================

export default function setupChatSockets(io) {

    async function presenceChanged(userId) {

        try {
            const conversations = await Conversation.find({
                participants: userId
            })
                .select("participants")
                .lean();

            const contacts = conversations
                .flatMap(c => c.participants)
                .map(String)
                .filter(id => id !== userId);

            await notifyUsers(
                io,
                contacts,
                "presence_changed",
                { userId }
            );

        } catch (error) {
            console.error(
                "Presence update failed:",
                error.message
            );
        }
    }


    // ==================== Authentication ====================

    io.use(async (socket, next) => {

        try {
            const token = socket.handshake.auth?.token;

            if (!token) {
                return next(
                    new Error("Authentication required")
                );
            }

            const decoded = jwt.verify(
                token,
                process.env.JWT_SECRET
            );

            if (
                !decoded.userId ||
                !decoded.sessionId ||
                !await validSession(
                    decoded.userId,
                    decoded.sessionId
                )
            ) {
                return next(
                    new Error("Invalid or expired session")
                );
            }

            socket.data.userId = decoded.userId;
            socket.data.sessionId = decoded.sessionId;

            next();

        } catch (error) {

            if (
                error.name === "JsonWebTokenError" ||
                error.name === "TokenExpiredError" ||
                error.name === "CastError"
            ) {
                return next(
                    new Error("Invalid or expired session")
                );
            }

            next(
                new Error("Chat authentication unavailable")
            );
        }
    });


    // ==================== Connection management ====================

    io.on("connection", socket => {

        const { userId, sessionId } = socket.data;

        const wasOnline = isUserOnline(io, userId);

        socket.join(`user:${userId}`);
        socket.join(`session:${sessionId}`);

        // Notify only when the first socket connects.
        if (!wasOnline) {
            void presenceChanged(userId);
        }

        socket.on("disconnect", () => {

            // Notify only when the last socket disconnects.
            if (!isUserOnline(io, userId)) {
                void presenceChanged(userId);
            }
        });
    });


    // ==================== Periodic session validation ====================

    let checking = false;

    const timer = setInterval(async () => {

        if (checking) return;

        checking = true;

        try {
            await validateSockets(
                [...io.sockets.sockets.values()]
            );

        } catch (error) {
            console.error(
                "Socket session check failed:",
                error.message
            );

        } finally {
            checking = false;
        }

    }, 15000);

    timer.unref();

    io.httpServer.once("close", () => {
        clearInterval(timer);
    });
}