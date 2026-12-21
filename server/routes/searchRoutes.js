import express from "express";
import Community from "../models/Community.js";
import Membership from "../models/Membership.js";
import User from "../models/User.js";
import { getViewerId } from "../helpers/viewer.js";

const router = express.Router();

const QUERY_MAX = 50;
const MAX_MATCHES = 500;   // most matches looked at per search
const PREVIEW_LIMIT = 5;   // per section in the search box's suggestions
const PAGE_SIZE = 10;
const PAGE_SIZE_MAX = 25;

// Turn what the user typed into plain text for a search, so characters like
// "." or "*" are looked for as themselves instead of having a special meaning.
function escapeRegex(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Best matches first:
// 0 = the name is exactly what was typed, 1 = starts with it,
// 2 = contains it, 3 = only the description matches
function rankName(name, query) {
    const lower = name.toLowerCase();
    if (lower === query) return 0;
    if (lower.startsWith(query)) return 1;
    if (lower.includes(query)) return 2;
    return 3;
}

function onePage(list, page, limit) {
    const start = (page - 1) * limit;
    return {
        results: list.slice(start, start + limit),
        total: list.length,
        hasMore: start + limit < list.length
    };
}

async function findCommunities(query) {
    const pattern = new RegExp(escapeRegex(query), "i");
    const lower = query.toLowerCase();

    const communities = await Community.find({
        $or: [{ name: pattern }, { description: pattern }]
    })
        .select("name description memberCount creator createdAt")
        .limit(MAX_MATCHES)
        .lean();

    return communities
        .map((community) => ({ community, rank: rankName(community.name, lower) }))
        .sort((a, b) =>
            a.rank - b.rank ||
            b.community.memberCount - a.community.memberCount ||
            a.community.name.localeCompare(b.community.name)
        )
        .map((item) => item.community);
}

async function findPeople(query) {
    const pattern = new RegExp(escapeRegex(query), "i");
    const lower = query.toLowerCase();

    // Public details only (no email)
    const users = await User.find({ username: pattern })
        .select("username avatar bio createdAt")
        .limit(MAX_MATCHES)
        .lean();

    return users
        .map((user) => ({ user, rank: rankName(user.username, lower) }))
        .sort((a, b) => a.rank - b.rank || a.user.username.localeCompare(b.user.username))
        .map((item) => item.user);
}

// Adds isMember / isModerator for whoever is looking (false when logged out)
async function withJoinState(communities, viewerId) {
    let joined = new Set();

    if (viewerId && communities.length > 0) {
        const memberships = await Membership.find({
            user: viewerId,
            community: { $in: communities.map((c) => c._id) }
        })
            .select("community")
            .lean();
        joined = new Set(memberships.map((m) => String(m.community)));
    }

    return communities.map((community) => {
        const isModerator = Boolean(viewerId) && String(community.creator) === viewerId;
        const { creator, ...rest } = community;
        return {
            ...rest,
            isMember: isModerator || joined.has(String(community._id)),
            isModerator
        };
    });
}

// Search communities and people
// GET /api/search?q=gaming&type=all|communities|people&page=1&limit=10
//   type=all         -> the first 5 of each (for the search box's suggestions)
//   type=communities -> one page of communities
//   type=people      -> one page of people
router.get("/", async (req, res) => {
    try {
        const query = typeof req.query.q === "string" ? req.query.q.trim() : "";

        if (!query) {
            return res.status(400).json({
                success: false,
                message: "Type something to search for"
            });
        }

        if (query.length > QUERY_MAX) {
            return res.status(400).json({
                success: false,
                message: `Searches can be at most ${QUERY_MAX} characters`
            });
        }

        const type = ["communities", "people"].includes(req.query.type) ? req.query.type : "all";
        const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
        const limit = type === "all"
            ? PREVIEW_LIMIT
            : Math.min(PAGE_SIZE_MAX, Math.max(1, Number.parseInt(req.query.limit, 10) || PAGE_SIZE));

        const viewerId = await getViewerId(req);
        const answer = { success: true, query };

        if (type === "all" || type === "communities") {
            const found = onePage(await findCommunities(query), type === "all" ? 1 : page, limit);
            found.results = await withJoinState(found.results, viewerId);
            answer.communities = found;
        }

        if (type === "all" || type === "people") {
            answer.people = onePage(await findPeople(query), type === "all" ? 1 : page, limit);
        }

        res.json(answer);

    } catch (error) {
        res.status(500).json({
            success: false,
            message: error.message
        });
    }
});

export default router;
