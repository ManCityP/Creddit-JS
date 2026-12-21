import express from "express";
import Community from "../models/Community.js";
import Membership from "../models/Membership.js";
import Auth from "../helpers/Auth.js";
import Post from "../models/Post.js";
import PostVote from "../models/PostVote.js";
import Comment from "../models/Comment.js";
import Session from "../models/Session.js";
import jwt from "jsonwebtoken";

const router = express.Router();

const COMMUNITY_NAME_REGEX = /^[a-zA-Z0-9_]{3,21}$/;
const DESCRIPTION_MAX = 500;
const DUPLICATE_KEY_ERROR = 11000;

// The creator of a community is its moderator.
// `creator` can be a populated user ({ _id, username }) or just an id.
function isCreator(community, userId) {
    const creator = community.creator;
    if (!creator) return false;
    return String(creator._id || creator) === String(userId);
}

async function getMemberCount(communityId) {
    const community = await Community.findById(communityId).select("memberCount");
    return community ? community.memberCount : 0;
}

// Who is looking at a public page (for their votes and Join/Moderator state).
// Returns the user's id if their login token and its session are still valid,
// otherwise null. Unlike Auth, it never blocks the request.
async function getViewerId(req) {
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

const POST_SORTS = {
    newest: { createdAt: -1, _id: -1 },
    oldest: { createdAt: 1, _id: 1 },
    highest: { score: -1, createdAt: -1, _id: -1 },
    lowest: { score: 1, createdAt: 1, _id: 1 }
};
const POSTS_PER_PAGE = 10;
const POSTS_PER_PAGE_MAX = 25;

// Create a community (must be logged in)
// POST /api/communities
// body: { name, description }
router.post("/", Auth, async (req, res) => {
    const { name, description = "" } = req.body || {};

    if (typeof name !== "string" || !COMMUNITY_NAME_REGEX.test(name.trim())) {
        return res.status(400).json({
            success: false,
            message: "Community names must be 3-21 characters and can only contain letters, numbers and underscores"
        });
    }

    if (typeof description !== "string" || description.trim().length > DESCRIPTION_MAX) {
        return res.status(400).json({
            success: false,
            message: `Description can be at most ${DESCRIPTION_MAX} characters`
        });
    }

    try {
        const created = await Community.create({
            name: name.trim(),
            description: description.trim(),
            creator: req.userId
        });

        // The creator is the first member (memberCount already starts at 1)
        try {
            await Membership.create({ user: req.userId, community: created._id });
        } catch (error) {
            // Don't leave a community behind whose member count is wrong
            await Community.deleteOne({ _id: created._id });
            throw error;
        }

        const community = await Community.findById(created._id)
            .populate("creator", "username avatar");

        res.status(201).json({
            success: true,
            message: "Community created successfully",
            community
        });

    } catch (error) {
        if (error.code === DUPLICATE_KEY_ERROR) {
            return res.status(409).json({
                success: false,
                message: `r/${name.trim()} is already taken`
            });
        }

        if (error.name === "ValidationError") {
            return res.status(400).json({
                success: false,
                message: Object.values(error.errors)[0]?.message || "Invalid community details"
            });
        }

        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Get one community by name (capital letters don't matter)
// GET /api/communities/:name
// Anyone can see it, logged in or not.
router.get("/:name", async (req, res) => {
    try {
        const community = await Community.findByName(req.params.name)
            .populate("creator", "username avatar");

        if (!community) {
            return res.status(404).json({
                success: false,
                message: "Community not found"
            });
        }

        res.json({
            success: true,
            community
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Has the logged-in user joined this community, and are they its moderator?
// GET /api/communities/:name/membership
router.get("/:name/membership", Auth, async (req, res) => {
    try {
        const community = await Community.findByName(req.params.name).select("_id creator");

        if (!community) {
            return res.status(404).json({
                success: false,
                message: "Community not found"
            });
        }

        const isModerator = isCreator(community, req.userId);
        const isMember = isModerator || Boolean(await Membership.exists({
            user: req.userId,
            community: community._id
        }));

        res.json({
            success: true,
            isMember,
            isModerator
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Join a community (must be logged in). Joining twice does nothing.
// POST /api/communities/:name/join
router.post("/:name/join", Auth, async (req, res) => {
    try {
        const community = await Community.findByName(req.params.name).select("_id name creator");

        if (!community) {
            return res.status(404).json({
                success: false,
                message: "Community not found"
            });
        }

        // The moderator is always a member, so there's nothing to do for them
        if (!isCreator(community, req.userId)) {
            // The unique (user, community) index lets only ONE request insert this
            // membership, even if several arrive at the same time. Only that request
            // adds 1 to the member count, so the count can't go wrong.
            let joinedNow = false;
            try {
                await Membership.create({ user: req.userId, community: community._id });
                joinedNow = true;
            } catch (error) {
                if (error.code !== DUPLICATE_KEY_ERROR) {
                    throw error;
                }
                // Duplicate = already a member, nothing to change
            }

            if (joinedNow) {
                await Community.updateOne(
                    { _id: community._id },
                    { $inc: { memberCount: 1 } }
                );
            }
        }

        res.json({
            success: true,
            message: `Joined r/${community.name}`,
            isMember: true,
            memberCount: await getMemberCount(community._id)
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Leave a community (must be logged in). Leaving twice does nothing.
// POST /api/communities/:name/leave
router.post("/:name/leave", Auth, async (req, res) => {
    try {
        const community = await Community.findByName(req.params.name).select("_id name creator");

        if (!community) {
            return res.status(404).json({
                success: false,
                message: "Community not found"
            });
        }

        if (isCreator(community, req.userId)) {
            return res.status(400).json({
                success: false,
                message: `You're the moderator of r/${community.name}, so you can't leave it`
            });
        }

        // deleteOne is atomic: if two "Leave" requests arrive together, only one
        // of them actually deletes the membership (deletedCount === 1), so the
        // member count only goes down once.
        const result = await Membership.deleteOne({
            user: req.userId,
            community: community._id
        });

        // No "don't go below 0" condition here on purpose: when joins and leaves
        // overlap, the count can dip for a moment before a join's +1 arrives.
        // Skipping a -1 then would leave the count too high forever.
        if (result.deletedCount === 1) {
            await Community.updateOne(
                { _id: community._id },
                { $inc: { memberCount: -1 } }
            );
        }

        res.json({
            success: true,
            message: `Left r/${community.name}`,
            isMember: false,
            memberCount: await getMemberCount(community._id)
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Communities the logged-in user has joined (for the Create Post picker)
// GET /api/communities/me/joined
router.get("/me/joined", Auth, async (req, res) => {
    try {
        const memberships = await Membership.find({ user: req.userId })
            .populate("community", "name memberCount")
            .lean();

        // Communities created before memberships existed have no membership
        // for their creator, so add the ones this user created as well.
        const created = await Community.find({ creator: req.userId })
            .select("name memberCount")
            .lean();

        const byId = new Map();
        for (const community of [...memberships.map((m) => m.community), ...created]) {
            if (community) {
                byId.set(String(community._id), {
                    _id: community._id,
                    name: community.name,
                    memberCount: community.memberCount
                });
            }
        }

        const communities = [...byId.values()].sort((a, b) =>
            a.name.toLowerCase().localeCompare(b.name.toLowerCase())
        );

        res.json({
            success: true,
            communities
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Posts in a community, one page at a time
// GET /api/communities/:name/posts?sort=newest|oldest|highest|lowest&page=1&limit=10
router.get("/:name/posts", async (req, res) => {
    try {
        const community = await Community.findByName(req.params.name).select("_id name creator");

        if (!community) {
            return res.status(404).json({
                success: false,
                message: "Community not found"
            });
        }

        const sortKey = typeof req.query.sort === "string" ? req.query.sort.toLowerCase() : "newest";
        const sort = Object.hasOwn(POST_SORTS, sortKey) ? POST_SORTS[sortKey] : POST_SORTS.newest;
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = Math.min(
            POSTS_PER_PAGE_MAX,
            Math.max(1, Number.parseInt(req.query.limit, 10) || POSTS_PER_PAGE)
        );

        // Ask for one extra post: if it comes back, there's another page
        const docs = await Post.find({ community: community._id, deletedBy: null })
            .sort(sort)
            .skip((page - 1) * limit)
            .limit(limit + 1)
            .populate("author", "username");

        const hasMore = docs.length > limit;
        const pageDocs = docs.slice(0, limit);

        // Votes and Join/Moderator state of whoever is looking
        const viewerId = await getViewerId(req);
        let votes = new Map();
        let isMember = false;
        let isModerator = false;

        if (viewerId) {
            isModerator = isCreator(community, viewerId);

            const [voteDocs, membership] = await Promise.all([
                pageDocs.length > 0
                    ? PostVote.find({ user: viewerId, post: { $in: pageDocs.map((p) => p._id) } }).select("post value")
                    : [],
                isModerator ? null : Membership.exists({ user: viewerId, community: community._id })
            ]);

            votes = new Map(voteDocs.map((v) => [String(v.post), v.value]));
            isMember = isModerator || Boolean(membership);
        }

        const posts = pageDocs.map((doc) => {
            const post = doc.toObject();
            post.community = {
                _id: community._id,
                name: community.name,
                isMember,
                isModerator
            };
            post.userVote = votes.get(String(doc._id)) || 0;
            return post;
        });

        res.json({
            success: true,
            posts,
            page,
            hasMore,
            isModerator
        });

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Moderation: the moderator removes a post from their community
// DELETE /api/communities/:name/posts/:postId
// The post is hidden everywhere (deletedBy = the moderator), not erased.
router.delete("/:name/posts/:postId", Auth, async (req, res) => {
    try {
        const community = await Community.findByName(req.params.name).select("_id name creator");

        if (!community) {
            return res.status(404).json({
                success: false,
                message: "Community not found"
            });
        }

        if (!isCreator(community, req.userId)) {
            return res.status(403).json({
                success: false,
                message: `Only the moderator of r/${community.name} can remove posts`
            });
        }

        // One atomic update: if two removals arrive together, only one finds
        // the post still visible (deletedBy: null), so it's removed once.
        const post = await Post.findOneAndUpdate(
            { _id: req.params.postId, community: community._id, deletedBy: null },
            { $set: { deletedBy: req.userId } },
            { new: true }
        );

        if (!post) {
            return res.status(404).json({
                success: false,
                message: `This post isn't in r/${community.name}, or it was already removed`
            });
        }

        res.json({
            success: true,
            message: `Post removed from r/${community.name}`,
            postId: post._id
        });

    } catch (error) {
        if (error.name === "CastError") {
            return res.status(400).json({
                success: false,
                message: "Invalid post ID"
            });
        }

        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

// Moderation: the moderator removes a comment on a post in their community
// DELETE /api/communities/:name/comments/:commentId
// The comment is hidden (replies under it stay), not erased.
router.delete("/:name/comments/:commentId", Auth, async (req, res) => {
    try {
        const community = await Community.findByName(req.params.name).select("_id name creator");

        if (!community) {
            return res.status(404).json({
                success: false,
                message: "Community not found"
            });
        }

        if (!isCreator(community, req.userId)) {
            return res.status(403).json({
                success: false,
                message: `Only the moderator of r/${community.name} can remove comments`
            });
        }

        const comment = await Comment.findById(req.params.commentId).select("post");
        const postInCommunity = comment
            ? await Post.exists({ _id: comment.post, community: community._id })
            : null;

        if (!comment || !postInCommunity) {
            return res.status(404).json({
                success: false,
                message: `This comment isn't in r/${community.name}`
            });
        }

        // One atomic update, so a comment can only be removed once
        const removed = await Comment.findOneAndUpdate(
            { _id: comment._id, deletedBy: null },
            { $set: { deletedBy: req.userId, content: "[removed]" } }
        );

        if (!removed) {
            return res.status(400).json({
                success: false,
                message: "This comment was already removed"
            });
        }

        await Post.updateOne(
            { _id: comment.post },
            { $inc: { commentCount: -1 } }
        );

        res.json({
            success: true,
            message: `Comment removed from r/${community.name}`,
            commentId: comment._id
        });

    } catch (error) {
        if (error.name === "CastError") {
            return res.status(400).json({
                success: false,
                message: "Invalid comment ID"
            });
        }

        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

export default router;
