import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { searchCreddit, SERVER_URL } from "../api/api";
import JoinButton from "../components/JoinButton";
import "./SearchResults.css";

const TABS = [
    { value: "communities", label: "Communities" },
    { value: "people", label: "People" }
];

const PAGE_SIZE = 10;

function formatDate(value) {
    return new Date(value).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
    });
}

function avatarUrl(avatar) {
    if (!avatar) return "";
    return avatar.startsWith("http") ? avatar : `${SERVER_URL}${avatar}`;
}

// The page at /search?q=gaming (&type=people for the People tab)
function SearchResults() {
    const [searchParams, setSearchParams] = useSearchParams();
    const query = (searchParams.get("q") || "").trim();
    const type = searchParams.get("type") === "people" ? "people" : "communities";

    function handleTabChange(nextType) {
        if (nextType === type) return;
        const params = { q: query };
        if (nextType === "people") params.type = "people";
        setSearchParams(params);
    }

    if (!query) {
        return (
            <main className="search-page">
                <div className="search-page-empty">
                    <h2>Search Creddit</h2>
                    <p>Type in the search box at the top to find communities and people.</p>
                </div>
            </main>
        )
    }

    return (
        <main className="search-page">
            <h1 className="search-page-title">
                Results for "<span>{query}</span>"
            </h1>

            <div className="search-tabs" role="tablist" aria-label="Result type">
                {TABS.map((tab) => (
                    <button
                        key={tab.value}
                        type="button"
                        role="tab"
                        aria-selected={type === tab.value}
                        className={`search-tab ${type === tab.value ? "active" : ""}`}
                        onClick={() => handleTabChange(tab.value)}
                    >
                        {tab.label}
                    </button>
                ))}
            </div>

            {/* The key makes the list start over for a new search or tab */}
            <ResultList key={`${type}:${query}`} type={type} query={query} />
        </main>
    )
}

function ResultList({ type, query }) {
    const [results, setResults] = useState([]);
    const [page, setPage] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [total, setTotal] = useState(0);
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState("");

    useEffect(() => {
        let ignore = false;

        searchCreddit(query, { type, page: 1, limit: PAGE_SIZE })
            .then((data) => {
                if (ignore) return;
                const part = data[type];
                setResults(part.results);
                setTotal(part.total);
                setHasMore(part.hasMore);
                setPage(1);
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
    }, [type, query]);

    async function handleLoadMore() {
        setLoadingMore(true);
        try {
            const data = await searchCreddit(query, { type, page: page + 1, limit: PAGE_SIZE });
            const part = data[type];
            setResults((prev) => {
                const shown = new Set(prev.map((item) => item._id));
                return [...prev, ...part.results.filter((item) => !shown.has(item._id))];
            });
            setHasMore(part.hasMore);
            setPage(page + 1);
        } catch (err) {
            window.alert(err.message);
        } finally {
            setLoadingMore(false);
        }
    }

    // After Join / Leave in a result row
    function handleMembershipChange(communityId, change) {
        setResults((prev) =>
            prev.map((item) => (item._id === communityId ? { ...item, ...change } : item))
        );
    }

    if (loading) {
        return <p className="search-status">Searching...</p>;
    }

    if (error) {
        return <div className="search-error">{error}</div>;
    }

    if (results.length === 0) {
        return (
            <div className="search-page-empty">
                <h2>
                    {type === "people"
                        ? `No people match "${query}"`
                        : `No communities match "${query}"`}
                </h2>
                <p>Check the spelling, or try a shorter search.</p>
                {type === "communities" && (
                    <Link to="/create-community" className="search-create-link">
                        Create a community
                    </Link>
                )}
            </div>
        )
    }

    return (
        <>
            <p className="search-count">
                {total} {type === "people"
                    ? (total === 1 ? "person" : "people")
                    : (total === 1 ? "community" : "communities")}
            </p>

            <ul className="search-results">
                {results.map((item) =>
                    type === "people" ? (
                        <PersonRow key={item._id} person={item} />
                    ) : (
                        <CommunityRow
                            key={item._id}
                            community={item}
                            onMembershipChange={(change) => handleMembershipChange(item._id, change)}
                        />
                    )
                )}
            </ul>

            {hasMore && (
                <div className="search-more">
                    <button
                        type="button"
                        className="search-load-more"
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

function CommunityRow({ community, onMembershipChange }) {
    return (
        <li className="search-result">
            <Link to={`/r/${community.name}`} className="search-result-icon" aria-hidden="true" tabIndex={-1}>
                r/
            </Link>

            <div className="search-result-body">
                <Link to={`/r/${community.name}`} className="search-result-name">
                    r/{community.name}
                </Link>
                <span className="search-result-meta">
                    {community.memberCount} {community.memberCount === 1 ? "member" : "members"}
                </span>
                {community.description && (
                    <p className="search-result-description">{community.description}</p>
                )}
            </div>

            <div className="search-result-action">
                <JoinButton
                    communityName={community.name}
                    isMember={community.isMember}
                    isModerator={community.isModerator}
                    onChange={onMembershipChange}
                />
            </div>
        </li>
    )
}

function PersonRow({ person }) {
    return (
        <li className="search-result">
            {person.avatar ? (
                <img src={avatarUrl(person.avatar)} alt="" className="search-result-avatar" />
            ) : (
                <span className="search-result-avatar" aria-hidden="true">
                    {person.username.charAt(0).toUpperCase()}
                </span>
            )}

            <div className="search-result-body">
                <span className="search-result-name">u/{person.username}</span>
                <span className="search-result-meta">Joined {formatDate(person.createdAt)}</span>
                {person.bio && <p className="search-result-description">{person.bio}</p>}
            </div>
        </li>
    )
}

export default SearchResults;
