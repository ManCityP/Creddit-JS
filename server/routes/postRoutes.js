import express from "express";
import Upload from "../helpers/Upload.js";
import Post from "../models/Post.js";
import PostVote from "../models/PostVote.js";
import Auth from "../helpers/Auth.js";
import jwt from "jsonwebtoken";
import Comment from "../models/Comment.js";
import connectDB from "../config/db.js";

import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOADS_DIR = path.join(__dirname, "..", "uploads");


const router = express.Router();

function resolveMediaType(mimeType = "") {
    if (mimeType.startsWith("image/")) return "image";
    if (mimeType.startsWith("video/")) return "video";
    if (mimeType.startsWith("audio/")) return "audio";
    if (mimeType.startsWith("application/") || mimeType.startsWith("text/")) {
        return "file";
    }
    return "other";
}

function getOptionalUserId(req) {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) return null;
    const token = authHeader.slice(7).trim();
    if (!token || !process.env.JWT_SECRET) return null;
    try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        return decoded?.userId || null;
    } catch {
        return null;
    }
}

async function cleanupUploadedFiles(files = []) {
    await Promise.all(
        files.map(async (file) => {
            if (!file?.filename) return;
            try {
                await fs.unlink(path.join(UPLOADS_DIR, file.filename));
            } catch {}
        })
    );
}

async function deleteRemovedMediaFromDisk(removedItems = [], remainingItems = []) {
    const remainingUrls = new Set(remainingItems.map((m) => m.url));
    await Promise.all(
        removedItems.map(async (item) => {
            if (!item?.url || remainingUrls.has(item.url) || !item.url.startsWith("/uploads/")) return;
            try {
                await fs.unlink(path.join(UPLOADS_DIR, path.basename(item.url)));
            } catch {}
        })
    );
}


function buildCommentTree(comments) {
    const nodeMap = new Map();
    const roots = [];

    for (const c of comments) {
        const isDeleted = Boolean(c.deletedBy);
        nodeMap.set(c._id.toString(), {
            _id: c._id,
            post: c.post,
            parentComment: c.parentComment,
            author: isDeleted ? null : c.author,
            content: isDeleted ? "[deleted]" : c.content,
            score: c.score,
            editedAt: c.editedAt,
            isDeleted,
            createdAt: c.createdAt,
            updatedAt: c.updatedAt,
            replies: []
        });
    }

    for (const node of nodeMap.values()) {
        if (node.parentComment) {
            const parent = nodeMap.get(node.parentComment.toString());
            if (parent) {
                parent.replies.push(node);
            } else {
                roots.push(node);
            }
        } else {
            roots.push(node);
        }
    }

    function pruneDeletedLeaves(list) {
        return list
            .map((node) => ({
                ...node,
                replies: pruneDeletedLeaves(node.replies)
            }))
            .filter((node) => !node.isDeleted || node.replies.length > 0);
    }

    return pruneDeletedLeaves(roots);
}

// Create a Post
router.post("/create", Auth, Upload.array("media", 20), async (req, res) => {
    try {
        const { title, content, community } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ message: "Title is required" });
        }

        const media = (req.files || []).map((file) => ({
            url: `/uploads/${file.filename}`,
            type: resolveMediaType(file.mimetype),
            mimeType: file.mimetype
        }));

        const post = new Post({
            title: title.trim(),
            content: content ? content.trim() : "",
            author: req.userId,
            community: community || null,
            media
        });

        await post.save();
        await post.populate("author", "username");
        if (post.community) {
            await post.populate("community", "name");
        }

        return res.status(201).json({
            message: "Post created successfully",
            post,
        });
    } catch (err) {
        if (err.name === "ValidationError" || err.name === "CastError") {
            return res.status(400).json({ message: err.message });
        }
        return res
            .status(500)
            .json({ message: "Failed to create post", error: err.message });
    }
});

router.put("/:id", Auth, Upload.array("media", 20), async (req, res) => {
    try {
        const { id } = req.params;
        const { title, content, keepMedia } = req.body;

        const post = await Post.findById(id);
        if (!post || post.deletedBy) {
            await cleanupUploadedFiles(req.files);
            return res.status(404).json({ message: "Post not found." });
        }
        if (String(post.author) !== String(req.userId)) {
            await cleanupUploadedFiles(req.files);
            return res.status(403).json({ message: "You can only edit your own posts." });
        }

        if (title !== undefined) {
            if (typeof title !== "string" || !title.trim() || title.trim().length > 255) {
                await cleanupUploadedFiles(req.files);
                return res.status(400).json({ message: "Invalid title." });
            }
            post.title = title.trim();
        }

        if (content !== undefined) {
            if (typeof content !== "string" || content.trim().length > 65535) {
                await cleanupUploadedFiles(req.files);
                return res.status(400).json({ message: "Invalid content." });
            }
            post.content = content.trim();
        }

        const existingMedia = Array.isArray(post.media) ? post.media : [];
        let retainedMedia = existingMedia;
        let removedMedia = [];

        if (keepMedia !== undefined) {
            let parsedKeep;
            try {
                parsedKeep = typeof keepMedia === "string" ? JSON.parse(keepMedia) : keepMedia;
            } catch {
                await cleanupUploadedFiles(req.files);
                return res.status(400).json({ message: "Invalid keepMedia payload." });
            }
            if (!Array.isArray(parsedKeep)) {
                await cleanupUploadedFiles(req.files);
                return res.status(400).json({ message: "keepMedia must be an array." });
            }

            const keptIndices = new Set(
                parsedKeep.filter((x) => Number.isInteger(x) && x >= 0 && x < existingMedia.length)
            );
            retainedMedia = existingMedia.filter((_, idx) => keptIndices.has(idx));
            const retainedSet = new Set(retainedMedia);
            removedMedia = existingMedia.filter((item) => !retainedSet.has(item));
        }

        const addedMedia = (req.files || []).map((file) => ({
            url: `/uploads/${file.filename}`,
            type: resolveMediaType(file.mimetype),
            mimeType: file.mimetype,
        }));

        const nextMedia = [...retainedMedia, ...addedMedia];
        if (nextMedia.length > 20) {
            await cleanupUploadedFiles(req.files);
            return res.status(400).json({ message: "A post can have at most 20 media items." });
        }

        post.media = nextMedia;
        post.summary = null;
        post.editedAt = new Date();
        await post.save();
        await post.populate("author", "username");
        if (post.community) await post.populate("community", "name");

        if (removedMedia.length > 0) {
            await deleteRemovedMediaFromDisk(removedMedia, nextMedia);
        }

        return res.status(200).json({ message: "Post updated successfully.", post });
    } catch (err) {
        await cleanupUploadedFiles(req.files);
        if (err.name === "ValidationError" || err.name === "CastError") {
            return res.status(400).json({ message: err.message });
        }
        return res.status(500).json({ message: "Failed to update post." });
    }
});

router.delete("/:id", Auth, async (req, res) => {
    try {
        const { id } = req.params;

        const post = await Post.findById(id);
        if (!post || post.deletedBy) {
            return res.status(404).json({ message: "Post not found." });
        }
        if (String(post.author) !== String(req.userId)) {
            return res.status(403).json({ message: "You can only delete your own posts." });
        }

        const mediaToDelete = Array.isArray(post.media) ? post.media : [];

        post.deletedBy = req.userId;
        post.media = [];
        post.summary = null;
        await post.save();

        await PostVote.deleteMany({ post: post._id });

        if (mediaToDelete.length > 0) {
            await deleteRemovedMediaFromDisk(mediaToDelete, []);
        }

        return res.status(200).json({ message: "Post deleted successfully.", postId: id });
    } catch (err) {
        if (err.name === "CastError") {
            return res.status(400).json({ message: "Invalid post ID." });
        }
        console.error("Error deleting post:", err);
        return res.status(500).json({ message: "Failed to delete post." });
    }
});

// Upvote/Downvote Post
router.post("/:id/vote", Auth, async (req, res) => {
    try {
        const { id } = req.params;
        const rawValue = req.body?.value;
        const value = Number(rawValue);

        if (![1, -1, 0].includes(value)) {
            return res.status(400).json({ message: "Vote value must be 1, -1, or 0." });
        }

        const post = await Post.findById(id);
        if (!post || post.deletedBy) {
            return res.status(404).json({ message: "Post not found." });
        }

        const existingVote = await PostVote.findOne({ post: id, user: req.userId });
        const prevValue = existingVote ? existingVote.value : 0;

        let nextValue = value;
        if (value === 0 || prevValue === value) {
            // Removing vote or toggling off the same vote
            nextValue = 0;
            if (existingVote) {
                await PostVote.deleteOne({ _id: existingVote._id });
            }
        } else if (existingVote) {
            existingVote.value = value;
            await existingVote.save();
        } else {
            await PostVote.create({
                post: id,
                user: req.userId,
                value,
            });
        }

        const delta = nextValue - prevValue;
        const updatedPost = await Post.findByIdAndUpdate(
            id,
            { $inc: { score: delta } },
            { new: true }
        );

        return res.status(200).json({
            postId: id,
            score: updatedPost.score,
            userVote: nextValue,
        });
    } catch (err) {
        if (err.name === "CastError") {
            return res.status(400).json({ message: "Invalid post ID." });
        }
        if (err.code === 11000) {
            return res.status(409).json({ message: "Duplicate vote conflict. Please retry." });
        }
        console.error("Error voting on post:", err);
        return res.status(500).json({ message: "Failed to record vote." });
    }
});

router.get("/:id/get", async (req, res) => {
    try {
        const doc = await Post.findOne({ _id: req.params.id, deletedBy: null })
            .populate("author", "username")
            .populate("community", "name");

        if (!doc) {
            return res.status(404).json({ message: "Post not found" });
        }

        const post = doc.toObject();
        const userId = getOptionalUserId(req);
        if (userId) {
            const vote = await PostVote.findOne({ post: doc._id, user: userId }).select("value");
            post.userVote = vote ? vote.value : 0;
        } else {
            post.userVote = 0;
        }

        return res.json({ post });
    } catch (err) {
        if (err.name === "CastError") {
            return res.status(400).json({ message: "Invalid post ID" });
        }
        return res.status(500).json({ message: "Failed to fetch post", error: err.message });
    }
});

router.get("/:id/comments", async (req, res) => {
    try {
        const post = await Post.findOne({ _id: req.params.id, deletedBy: null });
        if (!post) {
            return res.status(404).json({ message: "Post not found" });
        }

        const comments = await Comment.find({ post: req.params.id })
            .sort({ createdAt: 1 })
            .populate("author", "username")
            .lean();

        return res.json({
            comments: buildCommentTree(comments),
            commentCount: post.commentCount
        });
    } catch (err) {
        if (err.name === "CastError") {
            return res.status(400).json({ message: "Invalid post ID" });
        }
        return res.status(500).json({ message: "Failed to fetch comments", error: err.message });
    }
});

router.post("/:id/comments/create", Auth, async (req, res) => {
    try {
        const { content, parentComment } = req.body;

        if (!content || !content.trim()) {
            return res.status(400).json({ message: "Comment content is required" });
        }

        const post = await Post.findOne({ _id: req.params.id, deletedBy: null });
        if (!post) {
            return res.status(404).json({ message: "Post not found" });
        }

        let parentId = null;
        if (parentComment) {
            const parent = await Comment.findOne({
                _id: parentComment,
                post: req.params.id
            });
            if (!parent) {
                return res.status(404).json({ message: "Parent comment not found" });
            }
            if (parent.deletedBy) {
                return res.status(400).json({ message: "Cannot reply to a deleted comment" });
            }
            parentId = parent._id;
        }

        const comment = new Comment({
            post: post._id,
            author: req.userId,
            parentComment: parentId,
            content: content.trim()
        });

        await comment.save();
        await Post.findByIdAndUpdate(post._id, { $inc: { commentCount: 1 } });
        await comment.populate("author", "username");

        return res.status(201).json({
            message: "Comment created successfully",
            comment: {
                _id: comment._id,
                post: comment.post,
                parentComment: comment.parentComment,
                author: comment.author,
                content: comment.content,
                score: comment.score,
                editedAt: comment.editedAt,
                isDeleted: false,
                createdAt: comment.createdAt,
                updatedAt: comment.updatedAt,
                replies: []
            }
        });
    } catch (err) {
        if (err.name === "ValidationError" || err.name === "CastError") {
            return res.status(400).json({ message: err.message });
        }
        return res.status(500).json({ message: "Failed to create comment", error: err.message });
    }
});

const SORT_OPTIONS = {
    newest: { createdAt: -1 },
    oldest: { createdAt: 1 },
    highest: { score: -1, createdAt: -1 },
    lowest: { score: 1, createdAt: 1 },
};

// Get posts sorted by newest, oldest, highest, or lowest (defaults to newest, limit 10)
router.get("/latest", async (req, res) => {
    try {
        const parsedLimit = Number.parseInt(req.query.limit, 10);
        const limit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.min(parsedLimit, 50) : 10;

        const parsedPage = Number.parseInt(req.query.page, 10);
        const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
        const skip = (page - 1) * limit;

        const sortKey = typeof req.query.sort === "string" ? req.query.sort.toLowerCase() : "newest";
        const sortStage = Object.hasOwn(SORT_OPTIONS, sortKey)
            ? SORT_OPTIONS[sortKey]
            : SORT_OPTIONS.newest;

        const docs = await Post.find({ deletedBy: null })
            .sort(sortStage)
            .skip(skip)
            .limit(limit + 1)
            .populate("author", "username")
            .populate("community", "name");

        const hasMore = docs.length > limit;
        const pageDocs = hasMore ? docs.slice(0, limit) : docs;

        const userId = getOptionalUserId(req);
        let voteMap = new Map();
        if (userId && pageDocs.length > 0) {
            const postIds = pageDocs.map((p) => p._id);
            const votes = await PostVote.find({ user: userId, post: { $in: postIds } }).select("post value");
            voteMap = new Map(votes.map((v) => [String(v.post), v.value]));
        }

        const posts = pageDocs.map((doc) => {
            const obj = doc.toObject();
            obj.userVote = voteMap.get(String(doc._id)) || 0;
            return obj;
        });

        return res.status(200).json({ posts, page, hasMore });
    } catch (err) {
        console.error("Error fetching posts:", err);
        return res.status(500).json({ message: "Failed to fetch posts." });
    }
});

// summarize posts
// POST /api/post/:id/summarize
router.post('/:id/summarize', async (req, res) => {
    try {
        const post = await Post.findById(req.params.id);
        if (!post || post.deletedBy) {
            return res.status(404).json({ message: 'Post not found' });
        }

        // Return cached summary immediately without wasting AI compute
        if (post.summary) {
            return res.json({ summary: post.summary, cached: true });
        }

        const sourceText = `${post.title || ''}\n${post.content || ''}`.trim();
        if (!sourceText) {
            return res.status(400).json({ message: 'Post has no text to summarize' });
        }

        let summary = '';
        let usedFallback = false;

        if (process.env.GEMINI_API_KEY) {
            try {
                const response = await fetch(
                    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${process.env.GEMINI_API_KEY}`,
                    {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            contents: [
                                {
                                    parts: [
                                        {
                                            text: `Summarize this Reddit post in 2-3 short sentences:\n\n${sourceText.slice(0, 4000)}`,
                                        },
                                    ],
                                },
                            ],
                        }),
                    }
                );

                const data = await response.json();
                if (!response.ok) {
                    console.error('Gemini API error:', response.status, data?.error || data);
                } else {
                    summary = data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
                }
            } catch (apiErr) {
                console.error('Gemini fetch failed:', apiErr.message);
            }
        }

        // Free local fallback if no API key is set or rate-limited
        if (!summary) {
            usedFallback = true;
            const bodyOnly = (post.content || post.title || '').trim();
            summary = bodyOnly.split(/(?<=[.!?])\s+/).slice(0, 2).join(' ').slice(0, 240);
        }

        // Only persist real AI summaries (or offline fallback when no key is configured)
        if (!usedFallback || !process.env.GEMINI_API_KEY) {
            post.summary = summary;
            await post.save();
        }

        return res.json({ summary, cached: false, fallback: usedFallback });
    } catch (err) {
        if (err.name === 'CastError') {
            return res.status(400).json({ message: 'Invalid post ID' });
        }
        console.error('Summarize error:', err);
        return res.status(500).json({ message: 'Failed to summarize post' });
    }
});

export default router;