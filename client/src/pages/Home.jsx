import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { fetchLatestPosts } from "../api/api";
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
                const name = typeof post.community === "object" ? post.community?.name : post.communityName;
                if (name !== communityName) return post;
                return {
                    ...post,
                    isMember,
                    community: typeof post.community === "object" && post.community ? { ...post.community, isMember } : post.community
                };
            })
        );
    }

    function handlePostUpdated(updatedPost) {
        setPosts((prev) =>
            prev.map((post) => (post._id === updatedPost._id ? { ...post, ...updatedPost } : post))
        );
    }

    return (
        <main className="home-page">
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

            {loading && <p className="home-status">Loading posts...</p>}

            {error && <div className="home-error">{error}</div>}

            {!loading && !error && posts.length === 0 && (
                <p className="home-status">No posts yet. Create the first one!</p>
            )}

            {!loading && !error && posts.length > 0 && (
                <div className="posts-feed">
                    {posts.map((post) => (
                        <PostCard
                            key={post._id}
                            post={post}
                            onCommunityChange={handleCommunityChange}
                            onPostUpdated={handlePostUpdated}
                        />
                    ))}
                </div>
            )}
        </main>
    );
}

export default Home;