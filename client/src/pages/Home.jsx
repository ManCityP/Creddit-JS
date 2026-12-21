import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
    fetchLatestPosts,
    getMyCommunities,
    isLoggedIn
} from "../api/api";
import PostCard from "../components/PostCard";
import "./Home.css";

const PAGE_SIZE = 10;

const SORT_OPTIONS = [
    { value: "newest", label: "Newest", heading: "Latest Posts" },
    { value: "oldest", label: "Oldest", heading: "Oldest Posts" },
    { value: "highest", label: "Highest Rated", heading: "Highest Rated Posts" },
    { value: "lowest", label: "Lowest Rated", heading: "Lowest Rated Posts" },
];

function Home() {
    const [searchParams, setSearchParams] = useSearchParams();
    const rawSort = searchParams.get("sort");
    const currentSort = SORT_OPTIONS.find((opt) => opt.value === rawSort) || SORT_OPTIONS[0];
    const sortBy = currentSort.value;

    const [posts, setPosts] = useState([]);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(true);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [loadMoreError, setLoadMoreError] = useState("");
    const [error, setError] = useState("");

    const sentinelRef = useRef(null);
    const fetchingRef = useRef(false);

    // Communities sidebar
    const [communities, setCommunities] = useState([]);
    const [communitiesLoading, setCommunitiesLoading] = useState(true);

    // Fetch communities belonging to the logged-in user
    useEffect(() => {
        let active = true;

        async function loadCommunities() {
            if (!isLoggedIn()) {
                setCommunities([]);
                setCommunitiesLoading(false);
                return;
            }

            try {
                setCommunitiesLoading(true);

                const data = await getMyCommunities();

                if (active) {
                    setCommunities(data.communities || []);
                }
            } catch (err) {
                if (active) {
                    console.error("Failed to load communities:", err);
                    setCommunities([]);
                }
            } finally {
                if (active) {
                    setCommunitiesLoading(false);
                }
            }
        }

        function handleAuthChanged() {
            loadCommunities();
        }

        function handleSessionExpired() {
            setCommunities([]);
            setCommunitiesLoading(false);
        }

        loadCommunities();

        // Refresh communities after login/logout
        window.addEventListener("authChanged", handleAuthChanged);
        window.addEventListener("sessionExpired", handleSessionExpired);

        return () => {
            active = false;
            window.removeEventListener("authChanged", handleAuthChanged);
            window.removeEventListener("sessionExpired", handleSessionExpired);
        };
    }, []);

    // Fetch posts (initial / sort change)
    useEffect(() => {
        let active = true;

        async function loadPosts() {
            try {
                fetchingRef.current = true;
                setLoading(true);
                setError("");
                setLoadMoreError("");
                setPage(1);
                setHasMore(true);

                const { posts: list, hasMore: more } = await fetchLatestPosts(PAGE_SIZE, sortBy, 1);

                if (active) {
                    setPosts(list);
                    setHasMore(more);
                }
            } catch (err) {
                if (active) {
                    setError(err.message || "Failed to load posts.");
                    setHasMore(false);
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
                fetchingRef.current = false;
            }
        }

        loadPosts();

        return () => {
            active = false;
        };
    }, [sortBy]);

    const loadMorePosts = useCallback(async () => {
        if (fetchingRef.current || loading || !hasMore) return;

        const nextPage = page + 1;
        fetchingRef.current = true;
        setLoadingMore(true);
        setLoadMoreError("");

        try {
            const { posts: incoming, hasMore: more } = await fetchLatestPosts(
                PAGE_SIZE,
                sortBy,
                nextPage
            );

            setPosts((prev) => {
                const seen = new Set(prev.map((p) => String(p._id)));
                const uniqueIncoming = incoming.filter((p) => !seen.has(String(p._id)));
                return [...prev, ...uniqueIncoming];
            });
            setPage(nextPage);
            setHasMore(more && incoming.length > 0);
        } catch (err) {
            setLoadMoreError(err.message || "Failed to load more posts.");
        } finally {
            setLoadingMore(false);
            fetchingRef.current = false;
        }
    }, [hasMore, loading, page, sortBy]);

    useEffect(() => {
        const el = sentinelRef.current;
        if (!el || loading || !hasMore) return;

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0]?.isIntersecting) {
                    loadMorePosts();
                }
            },
            { rootMargin: "250px 0px" }
        );

        observer.observe(el);
        return () => observer.disconnect();
    }, [hasMore, loading, loadMorePosts]);

    function handleSortChange(nextSort) {
        if (nextSort === sortBy) return;

        if (nextSort === "newest") {
            setSearchParams({});
        } else {
            setSearchParams({ sort: nextSort });
        }
    }

    function handleCommunityChange(communityName, { isMember }) {
        setPosts((prev) =>
            prev.map((post) => {
                const name = typeof post.community === "object"
                    ? post.community?.name
                    : post.communityName;

                if (name !== communityName) return post;

                return {
                    ...post,
                    isMember,
                    community: typeof post.community === "object" && post.community
                        ? { ...post.community, isMember }
                        : post.community
                };
            })
        );
    }

    function handlePostDeleted(deletedPostId) {
        setPosts((prev) => prev.filter((post) => post._id !== deletedPostId));
    }

    return (
        <main className="home-page">

            {/* Communities Sidebar */}
            <aside className="home-sidebar">
                <div className="communities-section">
                    <h2>Communities</h2>

                    {communitiesLoading ? (
                        <p className="community-status">
                            Loading communities...
                        </p>
                    ) : communities.length === 0 ? (
                        <p className="community-status">
                            No communities
                        </p>
                    ) : (
                        <div className="communities-list">
                            {communities.map((community) => (
                                <Link
                                    key={community._id}
                                    to={`/r/${encodeURIComponent(community.name)}`}
                                    className="community-sidebar-link"
                                >
                                    <span className="community-icon-bar" >r/</span>
                                    <span>{community.name}</span>
                                </Link>
                            ))}
                        </div>
                    )}
                </div>
            </aside>

            {/* Main Posts Content */}
            <section className="home-content">

                <div className="home-header">
                    <h1>{currentSort.heading}</h1>

                    <div className="home-sort-bar" role="tablist" aria-label="Sort posts">
                        {SORT_OPTIONS.map((option) => (
                            <button
                                key={option.value}
                                type="button"
                                role="tab"
                                aria-selected={sortBy === option.value}
                                className={`sort-pill ${sortBy === option.value ? "active" : ""}`}
                                onClick={() => handleSortChange(option.value)}
                            >
                                {option.label}
                            </button>
                        ))}
                    </div>
                </div>

                {loading && (
                    <p className="home-status">Loading posts...</p>
                )}

                {error && (
                    <div className="home-error">{error}</div>
                )}

                {!loading && !error && posts.length === 0 && (
                    <p className="home-status">
                        No posts yet. Create the first one!
                    </p>
                )}

                {!loading && !error && posts.length > 0 && (
                    <>
                        <div className="posts-feed">
                            {posts.map((post) => (
                                <PostCard
                                    key={post._id}
                                    post={post}
                                    onCommunityChange={handleCommunityChange}
                                    onPostDeleted={handlePostDeleted}
                                />
                            ))}
                        </div>

                        <div ref={sentinelRef} className="home-sentinel" aria-hidden="true" />

                        {loadingMore && (
                            <p className="home-status">Loading more posts...</p>
                        )}

                        {loadMoreError && (
                            <div className="home-error">
                                <span>{loadMoreError}</span>
                                <button
                                    type="button"
                                    className="sort-pill"
                                    onClick={loadMorePosts}
                                >
                                    Retry
                                </button>
                            </div>
                        )}

                        {!hasMore && (
                            <p className="home-status">You&apos;ve reached the end.</p>
                        )}
                    </>
                )}

            </section>
        </main>
    );
}

export default Home;