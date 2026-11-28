import express from "express";
import mongoose from "mongoose";
import Auth from "../helpers/Auth.js";
import User from "../models/User.js";
import Conversation from "../models/Conversation.js";
import Message from "../models/Message.js";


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
            .populate("participants", "username avatar")//return only usernames, avatars and IDs
            .sort({ updatedAt: -1 }); //from newest to oldest.

        return res.status(200).json({
            success: true,
            conversations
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

        const messages = await Message.find({
            conversationId
        }).sort({ createdAt: 1 });

        return res.status(200).json({
            success: true,
            messages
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

        conversation = await Conversation.create({
            participants,
            pairKey
        });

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

        conversation.updatedAt = new Date(); //this allows chat to
        await conversation.save();           //appear at the top

        const io = req.app.get("io"); //get the io from the server

        const receiverId = conversation.participants.find(
            userId => userId.toString() !== req.userId.toString()
        );

        io.to(`user:${receiverId}`).emit("new_message", message); //sends message for
                                                                  //receiver directly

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

router.patch("/:id/read", Auth, async (req, res) => { //patch means partial update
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

        await Message.updateMany({
            conversationId,
            sender: { $ne: req.userId },
            isRead: false
        }, {
            $set: { isRead: true }
        });

        return res.status(200).json({
            success: true,
            message: "Messages marked as read"
        });

    } catch (error) {
        return res.status(500).json({
            success: false,
            message: error.message
        });
    }
});


export default router;