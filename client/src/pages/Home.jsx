
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
    fetchLatestPosts,
    getMyCommunities,
    isLoggedIn
} from "../api/api";
import PostCard from "../components/PostCard";
import "./Home.css";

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
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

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

    // Fetch posts
    useEffect(() => {
        let active = true;

        async function loadPosts() {
            try {
                setLoading(true);
                setError("");

                const list = await fetchLatestPosts(10, sortBy);

                if (active) {
                    setPosts(list.slice(0, 10));
                }
            } catch (err) {
                if (active) {
                    setError(err.message || "Failed to load posts.");
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        }

        loadPosts();

        return () => {
            active = false;
        };
    }, [sortBy]);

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
                    <div className="posts-feed">
                        {posts.map((post) => (
                            <PostCard
                                key={post._id}
                                post={post}
                                onCommunityChange={handleCommunityChange}
                            />
                        ))}
                    </div>
                )}

            </section>
        </main>
    );
}

export default Home;
