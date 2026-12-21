import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { searchCreddit, SERVER_URL } from "../api/api";
import "./SearchBar.css";

const WAIT_MS = 250; // wait this long after the last key before searching

function avatarUrl(avatar) {
    if (!avatar) return "";
    return avatar.startsWith("http") ? avatar : `${SERVER_URL}${avatar}`;
}

// The search box in the navbar. While you type it suggests communities and
// people; Enter (or "Search for ...") opens the full results at /search.
function SearchBar() {
    const navigate = useNavigate();
    const location = useLocation();
    const boxRef = useRef(null);
    const inputRef = useRef(null);

    // On the results page, start with the search that's shown there
    const [text, setText] = useState(() =>
        location.pathname === "/search" ? new URLSearchParams(location.search).get("q") || "" : ""
    );
    const [open, setOpen] = useState(false);
    const [suggestions, setSuggestions] = useState(null); // { query, communities, people }

    const query = text.trim();
    // Only show suggestions that belong to what's typed right now
    const ready = suggestions && suggestions.query === query;

    useEffect(() => {
        if (!query) return undefined;
        let active = true;

        const timer = setTimeout(() => {
            searchCreddit(query, { type: "all" })
                .then((data) => {
                    if (active) {
                        setSuggestions({
                            query,
                            communities: data.communities.results,
                            people: data.people.results
                        });
                    }
                })
                .catch(() => {
                    if (active) setSuggestions({ query, communities: [], people: [] });
                });
        }, WAIT_MS);

        return () => {
            active = false;
            clearTimeout(timer);
        };
    }, [query]);

    // Close the suggestions when clicking anywhere else
    useEffect(() => {
        if (!open) return undefined;

        function handleMouseDown(e) {
            if (boxRef.current && !boxRef.current.contains(e.target)) {
                setOpen(false);
            }
        }

        document.addEventListener("mousedown", handleMouseDown);
        return () => document.removeEventListener("mousedown", handleMouseDown);
    }, [open]);

    function go(path) {
        setOpen(false);
        inputRef.current?.blur();
        navigate(path);
    }

    function showAllResults(type = "communities") {
        if (!query) return;
        const params = new URLSearchParams({ q: query });
        if (type === "people") params.set("type", "people");
        go(`/search?${params}`);
    }

    function handleSubmit(e) {
        e.preventDefault();
        showAllResults();
    }

    function handleKeyDown(e) {
        if (e.key === "Escape") {
            setOpen(false);
            inputRef.current?.blur();
        }
    }

    const communities = ready ? suggestions.communities : [];
    const people = ready ? suggestions.people : [];

    return (
        <div className="search-bar" ref={boxRef}>
            <form className="search-form" onSubmit={handleSubmit} role="search">
                <Search size={18} className="search-icon" aria-hidden="true" />
                <input
                    ref={inputRef}
                    type="search"
                    value={text}
                    placeholder="Search Creddit"
                    aria-label="Search communities and people"
                    autoComplete="off"
                    maxLength={50}
                    onChange={(e) => {
                        setText(e.target.value);
                        setOpen(true);
                    }}
                    onFocus={() => setOpen(true)}
                    onKeyDown={handleKeyDown}
                />
            </form>

            {open && query && (
                <div className="search-dropdown">
                    {!ready && <p className="search-dropdown-status">Searching...</p>}

                    {communities.length > 0 && (
                        <section>
                            <h3 className="search-dropdown-heading">Communities</h3>
                            {communities.map((community) => (
                                <button
                                    key={community._id}
                                    type="button"
                                    className="search-dropdown-item"
                                    onClick={() => go(`/r/${community.name}`)}
                                >
                                    <span className="search-community-icon" aria-hidden="true">r/</span>
                                    <span className="search-dropdown-text">
                                        <span className="search-dropdown-name">r/{community.name}</span>
                                        <span className="search-dropdown-meta">
                                            {community.memberCount} {community.memberCount === 1 ? "member" : "members"}
                                        </span>
                                    </span>
                                </button>
                            ))}
                        </section>
                    )}

                    {people.length > 0 && (
                        <section>
                            <h3 className="search-dropdown-heading">People</h3>
                            {people.map((person) => (
                                <button
                                    key={person._id}
                                    type="button"
                                    className="search-dropdown-item"
                                    onClick={() => showAllResults("people")}
                                >
                                    {person.avatar ? (
                                        <img src={avatarUrl(person.avatar)} alt="" className="search-person-avatar" />
                                    ) : (
                                        <span className="search-person-avatar" aria-hidden="true">
                                            {person.username.charAt(0).toUpperCase()}
                                        </span>
                                    )}
                                    <span className="search-dropdown-text">
                                        <span className="search-dropdown-name">u/{person.username}</span>
                                    </span>
                                </button>
                            ))}
                        </section>
                    )}

                    {ready && communities.length === 0 && people.length === 0 && (
                        <p className="search-dropdown-status">No communities or people match "{query}"</p>
                    )}

                    <button
                        type="button"
                        className="search-dropdown-all"
                        onClick={() => showAllResults()}
                    >
                        <Search size={16} aria-hidden="true" />
                        <span>Search for "{query}"</span>
                    </button>
                </div>
            )}
        </div>
    )
}

export default SearchBar;
