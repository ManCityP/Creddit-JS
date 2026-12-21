import express from "express";
import mongoose from "mongoose";
import Auth from "../helpers/Auth.js";
import User from "../models/User.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";
import {
    isUserOnline,
    notifyUsers
} from "../helpers/ChatSockets.js";

const router = express.Router();

router.get("/users", Auth, async (req, res) => {
    try {
        const search = req.query.search;

        if (typeof search !== "string" || !search.trim()) {
            return res.status(400).json({
                success: false,
                message: "Search text is required"
            });
        }

        //this makes sure that special characters
        //in regex are sent as string
        const safeSearch = search.trim()
            .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        const users = await User.find({
            username: {
                $regex: safeSearch,
                $options: "i" //lower or uppercase
            },
            _id: {
                $ne: req.userId //ignore logged in user_id
            }
            //todo should implement if i scroll down to
            //todo load more than 20 users
        }).select("_id username avatar").limit(20);

        res.json({
            success: true,
            users: users
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

router.get("/conversations", Auth, async (req, res) => {
    try {
        const conversations = await Conversation.find({
            participants: req.userId
        })
            .populate("participants", "username avatar")
            .sort({ updatedAt: -1, _id: -1 })
            .lean();

        // Get the last message and unread count
        // for each conversation.
        const summaries = await Message.aggregate([
            {
                $match: {
                    conversationId: {
                        $in: conversations.map(c => c._id)
                    }
                }
            },
            {
                $sort: {
                    createdAt: -1,
                    _id: -1
                }
            },
            {
                $group: {
                    _id: "$conversationId",
                    lastMessage: { $first: "$$ROOT" },
                    unreadCount: {
                        $sum: {
                            $cond: [
                                {
                                    $and: [
                                        {
                                            $ne: ["$sender", req.userId]
                                        },
                                        {
                                            $eq: ["$isRead", false]
                                        }
                                    ]
                                },
                                1,
                                0
                            ]
                        }
                    }
                }
            }
        ]);

        const summaryById = new Map(
            summaries.map(s => [String(s._id), s])
        );

        const io = req.app.get("io");

        const enriched = await Promise.all(
            conversations.map(async conversation => {

                const summary = summaryById.get(
                    String(conversation._id)
                );

                const other = conversation.participants.find(
                    p => String(p._id) !== String(req.userId)
                );

                return {
                    ...conversation,
                    lastMessage: summary?.lastMessage || null,
                    unreadCount: summary?.unreadCount || 0,
                    online: other
                        ? await isUserOnline(io, other._id)
                        : false
                };
            })
        );

        return res.status(200).json({
            success: true,
            conversations: enriched
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

router.get("/:id/messages", Auth, async (req, res) => {
    try {
        const conversationId = req.params.id;

        if (!mongoose.isObjectIdOrHexString(conversationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid conversation ID"
            });
        }

        const conversation = await Conversation.findOne({
            _id: conversationId,
            participants: req.userId
        });

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message: "Conversation not found"
            });
        }

        const { before } = req.query;

        const pageSize = before ? 10 : 20;

        const filter = { conversationId };

        if (before) {
            if (!mongoose.isObjectIdOrHexString(before)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid message cursor"
                });
            }

            const cursor = await Message.findOne({
                _id: before,
                conversationId
            }).select("createdAt");

            if (!cursor) {
                return res.status(404).json({
                    success: false,
                    message: "Message not found"
                });
            }

            filter.$or = [
                { createdAt: { $lt: cursor.createdAt } },
                {
                    createdAt: cursor.createdAt,
                    _id: { $lt: cursor._id }
                }
            ];
        }

        const results = await Message.find(filter)
            .sort({ createdAt: -1, _id: -1 })
            .limit(pageSize + 1);

        const hasMore = results.length > pageSize;

        const messages = results.slice(0, pageSize).reverse();

        return res.status(200).json({
            success: true,
            messages,
            hasMore,
            nextCursor: hasMore ? messages[0]._id : null
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

router.post("/conversations", Auth, async (req, res) => {
    try {
        const senderId = req.userId.toString();
        const { receiverId } = req.body;

        if (!mongoose.isObjectIdOrHexString(receiverId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid receiver ID"
            });
        }

        const receiver = await User.findById(receiverId);

        if (!receiver) {
            return res.status(404).json({
                success: false,
                message: "Receiver not found"
            });
        }

        if (senderId === receiver._id.toString()) {
            return res.status(400).json({
                success: false,
                message: "You cannot chat with yourself"
            });
        }

        const participants = [senderId, receiver._id.toString()];
        const pairKey = participants.sort().join("_");

        let conversation = await Conversation.findOne({ pairKey });

        if (conversation) {
            return res.status(200).json({
                success: true,
                conversation
            });
        }

        try {
            conversation = await Conversation.create({
                participants,
                pairKey
            });

        } catch (error) {
            // Handle simultaneous conversation creation.
            if (error.code !== 11000) throw error;

            conversation = await Conversation.findOne({ pairKey });

            if (!conversation) throw error;

            return res.status(200).json({
                success: true,
                conversation
            });
        }

        await notifyUsers(
            req.app.get("io"),
            participants,
            "conversation_changed",
            { conversationId: conversation._id }
        );

        return res.status(201).json({
            success: true,
            conversation
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

router.post("/:id/messages", Auth, async (req, res) => {
    try {
        const conversationId = req.params.id;
        const { content } = req.body;

        if (!mongoose.isObjectIdOrHexString(conversationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid conversation ID"
            });
        }

        if (typeof content !== "string" || !content.trim()) {
            return res.status(400).json({
                success: false,
                message: "Message cannot be empty"
            });
        }

        const conversation = await Conversation.findOne({
            _id: conversationId,
            participants: req.userId
        });

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message: "Conversation not found"
            });
        }

        const message = await Message.create({
            conversationId,
            sender: req.userId,
            content: content.trim()
        });

        await Conversation.updateOne(
            { _id: conversationId },
            { $max: { updatedAt: message.createdAt } },
            { timestamps: false }
        );

        await notifyUsers(
            req.app.get("io"),
            conversation.participants,
            "new_message",
            message
        );

        return res.status(201).json({
            success: true,
            message
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

router.patch("/:id/read", Auth, async (req, res) => {
    try {
        const conversationId = req.params.id;

        if (!mongoose.isObjectIdOrHexString(conversationId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid conversation ID"
            });
        }

        const conversation = await Conversation.findOne({
            _id: conversationId,
            participants: req.userId
        });

        if (!conversation) {
            return res.status(404).json({
                success: false,
                message: "Conversation not found"
            });
        }

        const throughMessageId = req.body?.throughMessageId;

        if (!mongoose.isObjectIdOrHexString(throughMessageId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid read boundary"
            });
        }

        const boundary = await Message.findOne({
            _id: throughMessageId,
            conversationId,
            sender: { $ne: req.userId }
        });

        if (!boundary) {
            return res.status(404).json({
                success: false,
                message: "Message not found"
            });
        }

        const receipt = {
            conversationId,
            readerId: String(req.userId),
            throughMessageId: String(boundary._id),
            throughCreatedAt: boundary.createdAt
        };

        const result = await Message.updateMany(
            {
                conversationId,
                sender: { $ne: req.userId },
                isRead: false,
                $or: [
                    {
                        createdAt: { $lt: boundary.createdAt }
                    },
                    {
                        createdAt: boundary.createdAt,
                        _id: { $lte: boundary._id }
                    }
                ]
            },
            {
                $set: { isRead: true }
            }
        );

        if (result.modifiedCount) {
            await notifyUsers(
                req.app.get("io"),
                conversation.participants,
                "messages_read",
                receipt
            );
        }

        return res.status(200).json({
            success: true,
            message: "Messages marked as read",
            receipt
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
});


export default router;