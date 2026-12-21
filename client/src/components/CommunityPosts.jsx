import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { getCommunityPosts, removeCommunityPost } from "../api/api";
import PostCard from "./PostCard";
import "./CommunityPosts.css";

const SORT_OPTIONS = [
    { value: "newest", label: "Newest" },
    { value: "oldest", label: "Oldest" },
    { value: "highest", label: "Highest Rated" },
    { value: "lowest", label: "Lowest Rated" }
];

const PAGE_SIZE = 10;

// The posts on a community's page: sort pills, the posts, and "Load more".
// The sort is kept in the address (?sort=highest), like on the home page.
function CommunityPosts({ communityName }) {
    const [searchParams, setSearchParams] = useSearchParams();
    const rawSort = searchParams.get("sort");
    const sort = SORT_OPTIONS.some((option) => option.value === rawSort) ? rawSort : "newest";

    function handleSortChange(nextSort) {
        if (nextSort === sort) return;
        if (nextSort === "newest") {
            setSearchParams({});
        } else {
            setSearchParams({ sort: nextSort });
        }
    }

    return (
        <section className="community-feed">
            <div className="community-feed-bar" role="tablist" aria-label="Sort posts">
                {SORT_OPTIONS.map((option) => (
                    <button
                        key={option.value}
                        type="button"
                        role="tab"
                        aria-selected={sort === option.value}
                        className={`community-sort-pill ${sort === option.value ? "active" : ""}`}
                        onClick={() => handleSortChange(option.value)}
                    >
                        {option.label}
                    </button>
                ))}
            </div>

            {/* The key makes the list start over when the sort changes */}
            <PostList key={`${communityName}-${sort}`} communityName={communityName} sort={sort} />
        </section>
    )
}

function PostList({ communityName, sort }) {
    const [posts, setPosts] = useState([]);
    const [page, setPage] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [isModerator, setIsModerator] = useState(false);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState("");

    // First page
    useEffect(() => {
        let ignore = false;

        getCommunityPosts(communityName, { sort, page: 1, limit: PAGE_SIZE })
            .then((data) => {
                if (ignore) return;
                setPosts(data.posts);
                setPage(1);
                setHasMore(data.hasMore);
                setIsModerator(data.isModerator);
            })
            .catch((err) => {
                if (!ignore) setError(err.message);
            })
            .finally(() => {
                if (!ignore) setLoading(false);
            });

        return () => {
            ignore = true;
        };
    }, [communityName, sort]);

    async function handleLoadMore() {
        setLoadingMore(true);
        try {
            const data = await getCommunityPosts(communityName, { sort, page: page + 1, limit: PAGE_SIZE });

            // Skip posts already shown (votes can move posts between pages)
            setPosts((prev) => {
                const shown = new Set(prev.map((post) => post._id));
                return [...prev, ...data.posts.filter((post) => !shown.has(post._id))];
            });
            setPage(page + 1);
            setHasMore(data.hasMore);
        } catch (err) {
            window.alert(err.message);
        } finally {
            setLoadingMore(false);
        }
    }

    // Moderator only (the button isn't shown to anyone else)
    async function handleRemove(post) {
        const ok = window.confirm(
            `Remove "${post.title}" from r/${communityName}?\n\nIt will be hidden from everyone.`
        );
        if (!ok) return;

        try {
            await removeCommunityPost(communityName, post._id);
            setPosts((prev) => prev.filter((p) => p._id !== post._id));
        } catch (err) {
            window.alert(err.message);
        }
    }

    if (loading) {
        return <p className="community-feed-status">Loading posts...</p>;
    }

    if (error) {
        return <div className="community-feed-error">{error}</div>;
    }

    if (posts.length === 0) {
        return (
            <div className="community-feed-empty">
                <h2>This community doesn't have any posts yet</h2>
                <p>Make one and get this feed started.</p>
                <Link
                    to={`/CreatePost?community=${encodeURIComponent(communityName)}`}
                    className="community-feed-create"
                >
                    Create Post
                </Link>
            </div>
        )
    }

    return (
        <>
            <div className="community-feed-list">
                {posts.map((post) => (
                    <div key={post._id} className="community-feed-item">
                        <PostCard post={post} />

                        {/* Only the community's moderator sees this */}
                        {isModerator && (
                            <div className="community-mod-bar">
                                <span className="community-mod-label">🛡 Moderator</span>
                                <button
                                    type="button"
                                    className="community-mod-remove"
                                    onClick={() => handleRemove(post)}
                                >
                                    Remove post
                                </button>
                            </div>
                        )}
                    </div>
                ))}
            </div>

            {hasMore && (
                <div className="community-feed-more">
                    <button
                        type="button"
                        className="community-load-more"
                        onClick={handleLoadMore}
                        disabled={loadingMore}
                    >
                        {loadingMore ? "Loading..." : "Load more"}
                    </button>
                </div>
            )}
        </>
    )
}

export default CommunityPosts;
