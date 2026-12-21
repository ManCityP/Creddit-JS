import { useCallback, useEffect, useRef, useState } from "react";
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

// The posts on a community's page: sort pills, the posts, and infinite scroll.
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

    const sentinelRef = useRef(null);
    const fetchingRef = useRef(false);

    // First page
    useEffect(() => {
        let ignore = false;
        fetchingRef.current = true;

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
                fetchingRef.current = false;
                if (!ignore) setLoading(false);
            });

        return () => {
            ignore = true;
        };
    }, [communityName, sort]);

    const handleLoadMore = useCallback(async () => {
        if (fetchingRef.current || loading || !hasMore) return;

        const nextPage = page + 1;
        fetchingRef.current = true;
        setLoadingMore(true);
        try {
            const data = await getCommunityPosts(communityName, { sort, page: nextPage, limit: PAGE_SIZE });

            // Skip posts already shown (votes can move posts between pages)
            setPosts((prev) => {
                const shown = new Set(prev.map((post) => post._id));
                return [...prev, ...data.posts.filter((post) => !shown.has(post._id))];
            });
            setPage(nextPage);
            setHasMore(data.hasMore && data.posts.length > 0);
        } catch (err) {
            window.alert(err.message);
        } finally {
            setLoadingMore(false);
            fetchingRef.current = false;
        }
    }, [communityName, hasMore, loading, page, sort]);

    useEffect(() => {
        const el = sentinelRef.current;
        if (!el || loading || !hasMore) return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0]?.isIntersecting) {
                    handleLoadMore();
                }
            },
            { rootMargin: "250px 0px" }
        );

        observer.observe(el);
        return () => observer.disconnect();
    }, [handleLoadMore, hasMore, loading]);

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

    function handlePostDeleted(deletedPostId) {
        setPosts((prev) => prev.filter((post) => post._id !== deletedPostId));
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
                        <PostCard post={post} onPostDeleted={handlePostDeleted} />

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

            <div ref={sentinelRef} className="community-sentinel" aria-hidden="true" />

            {loadingMore && (
                <p className="community-feed-status">Loading posts...</p>
            )}
        </>
    )
}

export default CommunityPosts;