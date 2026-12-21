import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import JoinButton from "./JoinButton";
import {
    SERVER_URL,
    votePost,
    summarizePost,
    updatePost,
    deletePost,
    getStoredUser,
    getMembership,
    isLoggedIn,
} from "../api/api.js";
import "./PostCard.css";

function formatMediaUrl(url = "") {
    if (!url) return "";
    if (url.startsWith("http://") || url.startsWith("https://")) return url;
    return `${SERVER_URL}${url.startsWith("/") ? url : `/${url}`}`;
}

function getMediaKind(item = {}) {
    if (item.type) return item.type;
    const mime = item.mimeType || "";
    if (mime.startsWith("image/")) return "image";
    if (mime.startsWith("video/")) return "video";
    if (mime.startsWith("audio/")) return "audio";
    return "file";
}

function formatTimeAgo(dateInput) {
    if (!dateInput) return "";
    const date = new Date(dateInput);
    if (Number.isNaN(date.getTime())) return "";

    const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
    if (seconds < 60) return "just now";
    const minutes = Math.floor(seconds / 60);
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;
    return `${Math.floor(months / 12)}y ago`;
}

function PostCard({ post, onPostUpdated, onPostDeleted }) {
    const navigate = useNavigate();

    const [currentPost, setCurrentPost] = useState(post);

    const initialScore =
        typeof currentPost.score === "number"
            ? currentPost.score
            : (currentPost.upvotes ?? 0) - (currentPost.downvotes ?? 0);

    const [voteStatus, setVoteStatus] = useState(currentPost.userVote || 0);
    const [score, setScore] = useState(initialScore);
    const [voting, setVoting] = useState(false);

    const communityObj =
        currentPost.community && typeof currentPost.community === "object"
            ? currentPost.community
            : null;
    const communityName = communityObj?.name || currentPost.communityName || "";
    const initialIsMember = Boolean(
        communityObj?.isMember ?? currentPost.isMember ?? currentPost.isCommunityMember
    );
    const initialIsModerator = Boolean(
        communityObj?.isModerator ?? currentPost.isModerator ?? currentPost.isCommunityModerator
    );
    const [isMember, setIsMember] = useState(initialIsMember);
    const [isModerator, setIsModerator] = useState(initialIsModerator);

    const storedUser = getStoredUser();
    const currentUserId = storedUser?.id || storedUser?._id;
    const authorId =
        typeof currentPost.author === "object"
            ? currentPost.author?._id || currentPost.author?.id
            : currentPost.author;
    const isAuthor = Boolean(
        currentUserId && authorId && String(currentUserId) === String(authorId)
    );

    const [isEditing, setIsEditing] = useState(false);
    const [editTitle, setEditTitle] = useState(currentPost.title || "");
    const [editContent, setEditContent] = useState(currentPost.content || "");
    const [retainedMediaEntries, setRetainedMediaEntries] = useState([]);
    const [newFiles, setNewFiles] = useState([]);
    const [savingEdit, setSavingEdit] = useState(false);
    const [editError, setEditError] = useState("");
    const [deletingPost, setDeletingPost] = useState(false);

    const [summary, setSummary] = useState(currentPost.summary || "");
    const [summarizing, setSummarizing] = useState(false);

    const [showFullText, setShowFullText] = useState(false);
    const [isTextTruncated, setIsTextTruncated] = useState(false);
    const contentRef = useRef(null);

    useEffect(() => {
        setCurrentPost(post);
        setVoteStatus(post.userVote || 0);
        setScore(
            typeof post.score === "number"
                ? post.score
                : (post.upvotes ?? 0) - (post.downvotes ?? 0)
        );
        setEditTitle(post.title || "");
        setEditContent(post.content || "");
        setSummary(post.summary || "");
        setShowFullText(false);

        const nextComm =
            post.community && typeof post.community === "object" ? post.community : null;
        setIsMember(
            Boolean(nextComm?.isMember ?? post.isMember ?? post.isCommunityMember)
        );
        setIsModerator(
            Boolean(
                nextComm?.isModerator ?? post.isModerator ?? post.isCommunityModerator
            )
        );
    }, [post]);

    useEffect(() => {
        if (!communityName || !isLoggedIn()) return;

        let ignore = false;
        getMembership(communityName)
            .then((data) => {
                if (ignore) return;
                if (typeof data?.isMember === "boolean") {
                    setIsMember(data.isMember);
                }
                if (typeof data?.isModerator === "boolean") {
                    setIsModerator(data.isModerator);
                }
            })
            .catch(() => {});

        return () => {
            ignore = true;
        };
    }, [communityName, currentUserId]);

    useEffect(() => {
        setShowFullText(false);
    }, [currentPost._id, isEditing]);

    useEffect(() => {
        if (isEditing || !currentPost.content) {
            setIsTextTruncated(false);
            return;
        }

        const el = contentRef.current;
        if (!el) return;

        const checkOverflow = () => {
            if (showFullText) return;
            setIsTextTruncated(el.scrollHeight > el.clientHeight + 1);
        };

        checkOverflow();
        window.addEventListener("resize", checkOverflow);
        return () => window.removeEventListener("resize", checkOverflow);
    }, [currentPost.content, currentPost._id, isEditing, showFullText]);

    const authorName =
        typeof currentPost.author === "object"
            ? currentPost.author?.username || "deleted"
            : currentPost.username || "test";

    const commentCount =
        typeof currentPost.commentCount === "number"
            ? currentPost.commentCount
            : Array.isArray(currentPost.comments)
                ? currentPost.comments.length
                : 0;

    const mediaList = Array.isArray(currentPost.media) ? currentPost.media : [];
    const [mediaIndex, setMediaIndex] = useState(0);
    const [brokenMedia, setBrokenMedia] = useState({});
    const [lightboxOpen, setLightboxOpen] = useState(false);

    useEffect(() => {
        setMediaIndex(0);
        setBrokenMedia({});
        setLightboxOpen(false);
    }, [currentPost._id, mediaList.length]);

    useEffect(() => {
        if (!lightboxOpen) return;

        function handleKeyDown(e) {
            if (e.key === "Escape") {
                setLightboxOpen(false);
            } else if (e.key === "ArrowLeft" && mediaList.length > 1) {
                setMediaIndex((prev) => (prev === 0 ? mediaList.length - 1 : prev - 1));
            } else if (e.key === "ArrowRight" && mediaList.length > 1) {
                setMediaIndex((prev) => (prev === mediaList.length - 1 ? 0 : prev + 1));
            }
        }

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, [lightboxOpen, mediaList.length]);

    const safeIndex =
        mediaList.length > 0 ? Math.min(mediaIndex, mediaList.length - 1) : 0;
    const activeMedia = mediaList[safeIndex] || null;
    const activeMediaSrc = activeMedia ? formatMediaUrl(activeMedia.url) : "";
    const activeMediaKind = activeMedia ? getMediaKind(activeMedia) : null;
    const isActiveBroken = activeMedia
        ? Boolean(brokenMedia[`${safeIndex}-${activeMediaSrc}`])
        : false;

    function startEditing(e) {
        e.stopPropagation();
        setRetainedMediaEntries(
            (Array.isArray(currentPost.media) ? currentPost.media : []).map(
                (item, originalIndex) => ({ item, originalIndex })
            )
        );
        setEditTitle(currentPost.title || "");
        setEditContent(currentPost.content || "");
        setNewFiles([]);
        setEditError("");
        setIsEditing(true);
    }

    function cancelEditing(e) {
        if (e) e.stopPropagation();
        setIsEditing(false);
        setEditError("");
        setNewFiles([]);
    }

    function handleRemoveRetainedMedia(originalIndex) {
        setRetainedMediaEntries((prev) =>
            prev.filter((entry) => entry.originalIndex !== originalIndex)
        );
    }

    function handleAddEditFiles(e) {
        const selected = Array.from(e.target.files || []);
        e.target.value = "";
        if (!selected.length) return;
        const slots = Math.max(0, 20 - retainedMediaEntries.length);
        setNewFiles((prev) => [...prev, ...selected].slice(0, slots));
    }

    function handleRemoveNewFile(indexToRemove) {
        setNewFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove));
    }

    async function handleSaveEdit(e) {
        e.preventDefault();
        e.stopPropagation();

        if (!editTitle.trim()) {
            setEditError("Title is required.");
            return;
        }
        if (retainedMediaEntries.length + newFiles.length > 20) {
            setEditError("Maximum 20 media items per post.");
            return;
        }

        const formData = new FormData();
        formData.append("title", editTitle.trim());
        formData.append("content", editContent.trim());
        formData.append(
            "keepMedia",
            JSON.stringify(retainedMediaEntries.map((entry) => entry.originalIndex))
        );
        newFiles.forEach((file) => formData.append("media", file));

        setSavingEdit(true);
        setEditError("");
        try {
            const response = await updatePost(currentPost._id, formData);
            const updated = {
                ...(response?.post || currentPost),
                summary: response?.post?.summary ?? "",
            };
            setCurrentPost(updated);
            setSummary(updated.summary || "");
            setShowFullText(false);
            setIsEditing(false);
            setNewFiles([]);
            onPostUpdated?.(updated);
        } catch (err) {
            setEditError(err.message || "Failed to update post.");
        } finally {
            setSavingEdit(false);
        }
    }

    async function handleDeletePost(e) {
        e.stopPropagation();
        if (deletingPost || !currentPost._id) return;

        const confirmed = window.confirm(
            "Delete this post? This action cannot be undone."
        );
        if (!confirmed) return;

        setDeletingPost(true);
        try {
            await deletePost(currentPost._id);
            onPostDeleted?.(currentPost._id);
        } catch (err) {
            window.alert(err.message || "Failed to delete post.");
        } finally {
            setDeletingPost(false);
        }
    }

    function handlePrevMedia(e) {
        e.stopPropagation();
        if (mediaList.length <= 1) return;
        setMediaIndex((prev) => (prev === 0 ? mediaList.length - 1 : prev - 1));
    }

    function handleNextMedia(e) {
        e.stopPropagation();
        if (mediaList.length <= 1) return;
        setMediaIndex((prev) => (prev === mediaList.length - 1 ? 0 : prev + 1));
    }

    function handleSelectMediaDot(e, idx) {
        e.stopPropagation();
        setMediaIndex(idx);
    }

    function handleOpenLightbox(e) {
        e.stopPropagation();
        if (!activeMedia) return;
        setLightboxOpen(true);
    }

    function handleCloseLightbox(e) {
        if (e) e.stopPropagation();
        setLightboxOpen(false);
    }

    function goToPostDetail() {
        if (!currentPost._id || isEditing) return;
        navigate(`/posts/${currentPost._id}`);
    }

    function handleCardKeyDown(e) {
        if (isEditing) return;
        if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            goToPostDetail();
        }
    }

    async function handleVote(e, direction) {
        e.stopPropagation();
        if (voting) return;

        const prevVote = voteStatus;
        const prevScore = score;
        const nextVote = voteStatus === direction ? 0 : direction;
        const diff = nextVote - prevVote;

        setVoteStatus(nextVote);
        setScore(prevScore + diff);

        setVoting(true);
        try {
            const updated = await votePost(currentPost._id, nextVote);
            if (updated && typeof updated.score === "number") {
                setScore(updated.score);
            }
            if (updated && typeof updated.userVote === "number") {
                setVoteStatus(updated.userVote);
            }
        } catch {
            setVoteStatus(prevVote);
            setScore(prevScore);
        } finally {
            setVoting(false);
        }
    }

    function handleCommentClick(e) {
        e.stopPropagation();
        goToPostDetail();
    }

    function handleMembershipChange(result) {
        setIsMember(result.isMember);
    }

    async function handleSummarize(e) {
        e.stopPropagation();
        if (summarizing || summary || !currentPost._id) return;

        setSummarizing(true);
        try {
            const data = await summarizePost(currentPost._id);
            if (data?.summary) {
                setSummary(data.summary);
            }
        } catch (err) {
            console.error("Failed to summarize post:", err);
        } finally {
            setSummarizing(false);
        }
    }

    function renderMediaContent(isExpanded = false) {
        if (!activeMedia) return null;

        if (!activeMediaSrc || isActiveBroken) {
            return (
                <div className="post-media-fallback">
                    <span>
                        Unable to load media ({activeMedia.mimeType || activeMediaKind || "file"})
                    </span>
                    {activeMediaSrc && (
                        <a
                            href={activeMediaSrc}
                            target="_blank"
                            rel="noreferrer"
                            className="post-file-link"
                            onClick={(e) => e.stopPropagation()}
                        >
                            Open file in new tab
                        </a>
                    )}
                </div>
            );
        }

        if (activeMediaKind === "image") {
            return (
                <img
                    src={activeMediaSrc}
                    alt={`${currentPost.title} (${safeIndex + 1} of ${mediaList.length})`}
                    className={isExpanded ? "lightbox-image" : "post-image"}
                    onError={() =>
                        setBrokenMedia((prev) => ({
                            ...prev,
                            [`${safeIndex}-${activeMediaSrc}`]: true,
                        }))
                    }
                />
            );
        }

        if (activeMediaKind === "video") {
            return (
                <video
                    src={activeMediaSrc}
                    controls
                    className={isExpanded ? "lightbox-video" : "post-video"}
                    onClick={(e) => e.stopPropagation()}
                    onError={() =>
                        setBrokenMedia((prev) => ({
                            ...prev,
                            [`${safeIndex}-${activeMediaSrc}`]: true,
                        }))
                    }
                />
            );
        }

        if (activeMediaKind === "audio") {
            return (
                <div className="post-audio-box" onClick={(e) => e.stopPropagation()}>
                    <span className="post-audio-label">
                        Audio attachment ({activeMedia.mimeType || "audio"})
                    </span>
                    <audio
                        src={activeMediaSrc}
                        controls
                        className="post-audio"
                        onError={() =>
                            setBrokenMedia((prev) => ({
                                ...prev,
                                [`${safeIndex}-${activeMediaSrc}`]: true,
                            }))
                        }
                    />
                </div>
            );
        }

        return (
            <div className="post-file-box" onClick={(e) => e.stopPropagation()}>
                <span className="post-file-pill">
                    Attachment ({activeMedia.mimeType || activeMedia.type || "file"})
                </span>
                <a
                    href={activeMediaSrc}
                    target="_blank"
                    rel="noreferrer"
                    className="post-file-link"
                >
                    Download / View file
                </a>
            </div>
        );
    }

    return (
        <>
            <article
                className="post-card"
                role="button"
                tabIndex={0}
                onClick={goToPostDetail}
                onKeyDown={handleCardKeyDown}
            >
                <div className="post-vote-rail" onClick={(e) => e.stopPropagation()}>
                    <button
                        type="button"
                        aria-label="Upvote post"
                        aria-pressed={voteStatus === 1}
                        className={`vote-btn upvote ${voteStatus === 1 ? "active" : ""}`}
                        onClick={(e) => handleVote(e, 1)}
                        disabled={voting}
                    >
                        ▲
                    </button>
                    <span
                        className={`vote-count ${
                            voteStatus === 1 ? "up" : voteStatus === -1 ? "down" : ""
                        }`}
                    >
                        {score}
                    </span>
                    <button
                        type="button"
                        aria-label="Downvote post"
                        aria-pressed={voteStatus === -1}
                        className={`vote-btn downvote ${voteStatus === -1 ? "active" : ""}`}
                        onClick={(e) => handleVote(e, -1)}
                        disabled={voting}
                    >
                        ▼
                    </button>
                </div>

                <div className="post-card-body">
                    <header className="post-card-header">
                        <div className="post-meta-left">
                            {communityName ? (
                                <Link
                                    to={`/r/${encodeURIComponent(communityName)}`}
                                    className="post-community link"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    r/{communityName}
                                </Link>
                            ) : (
                                <span className="post-community general">General</span>
                            )}
                            <span className="post-meta-sep">•</span>
                            <span className="post-author">Posted by u/{authorName}</span>
                            {currentPost.createdAt && (
                                <>
                                    <span className="post-meta-sep">•</span>
                                    <span className="post-time">
                                        {formatTimeAgo(currentPost.createdAt)}
                                    </span>
                                </>
                            )}
                            {currentPost.editedAt && (
                                <span className="post-edited-tag">(edited)</span>
                            )}
                        </div>

                        <div
                            className="post-join-wrap"
                            onClick={(e) => e.stopPropagation()}
                        >
                            {isAuthor && !isEditing && (
                                <>
                                    <button
                                        type="button"
                                        className="post-edit-btn"
                                        onClick={startEditing}
                                    >
                                        Edit
                                    </button>
                                    <button
                                        type="button"
                                        className="post-delete-btn"
                                        onClick={handleDeletePost}
                                        disabled={deletingPost}
                                    >
                                        {deletingPost ? "Deleting..." : "Delete"}
                                    </button>
                                </>
                            )}
                            {communityName && (
                                <JoinButton
                                    communityName={communityName}
                                    isMember={isMember}
                                    isModerator={isModerator}
                                    onChange={handleMembershipChange}
                                />
                            )}
                        </div>
                    </header>

                    {isEditing ? (
                        <form
                            className="post-edit-form"
                            onSubmit={handleSaveEdit}
                            onClick={(e) => e.stopPropagation()}
                        >
                            <label className="post-edit-label">
                                Title
                                <input
                                    type="text"
                                    maxLength={255}
                                    value={editTitle}
                                    onChange={(e) => setEditTitle(e.target.value)}
                                    className="post-edit-input"
                                    required
                                />
                            </label>

                            <label className="post-edit-label">
                                Body
                                <textarea
                                    rows={5}
                                    maxLength={65535}
                                    value={editContent}
                                    onChange={(e) => setEditContent(e.target.value)}
                                    className="post-edit-textarea"
                                />
                            </label>

                            <div className="post-edit-media-section">
                                <span className="post-edit-label">
                                    Existing media ({retainedMediaEntries.length} kept)
                                </span>
                                {retainedMediaEntries.length === 0 ? (
                                    <p className="post-edit-empty">No existing media kept.</p>
                                ) : (
                                    <div className="post-edit-media-list">
                                        {retainedMediaEntries.map(({ item, originalIndex }) => (
                                            <div
                                                key={`${item.url}-${originalIndex}`}
                                                className="post-edit-media-chip"
                                            >
                                                <span>
                                                    {item.type || "media"} #{originalIndex + 1}
                                                </span>
                                                <button
                                                    type="button"
                                                    className="post-edit-remove-btn"
                                                    onClick={() =>
                                                        handleRemoveRetainedMedia(originalIndex)
                                                    }
                                                >
                                                    Remove
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            <div className="post-edit-media-section">
                                <label className="post-edit-label">
                                    Add new files ({retainedMediaEntries.length + newFiles.length}/20 total)
                                    <input
                                        type="file"
                                        multiple
                                        onChange={handleAddEditFiles}
                                        className="post-edit-file-input"
                                    />
                                </label>

                                {newFiles.length > 0 && (
                                    <div className="post-edit-media-list">
                                        {newFiles.map((file, idx) => (
                                            <div
                                                key={`${file.name}-${idx}`}
                                                className="post-edit-media-chip"
                                            >
                                                <span>{file.name}</span>
                                                <button
                                                    type="button"
                                                    className="post-edit-remove-btn"
                                                    onClick={() => handleRemoveNewFile(idx)}
                                                >
                                                    Remove
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {editError && <div className="post-edit-error">{editError}</div>}

                            <div className="post-edit-actions">
                                <button
                                    type="submit"
                                    className="post-edit-save-btn"
                                    disabled={savingEdit}
                                >
                                    {savingEdit ? "Saving..." : "Save Changes"}
                                </button>
                                <button
                                    type="button"
                                    className="post-edit-cancel-btn"
                                    onClick={cancelEditing}
                                    disabled={savingEdit}
                                >
                                    Cancel
                                </button>
                            </div>
                        </form>
                    ) : (
                        <>
                            <h2 className="post-card-title">{currentPost.title}</h2>

                            {currentPost.content && (
                                <div className="post-card-text-wrap">
                                    <p
                                        ref={contentRef}
                                        className={`post-card-text ${
                                            showFullText ? "expanded" : ""
                                        }`}
                                    >
                                        {currentPost.content}
                                    </p>
                                    {(isTextTruncated || showFullText) && (
                                        <button
                                            type="button"
                                            className="read-more-btn"
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setShowFullText((prev) => !prev);
                                            }}
                                        >
                                            {showFullText ? "Show less" : "Read more"}
                                        </button>
                                    )}
                                </div>
                            )}

                            {summary ? (
                                <div
                                    className="post-ai-summary"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <strong>AI Summary:</strong> {summary}
                                </div>
                            ) : (
                                currentPost.content && (
                                    <button
                                        type="button"
                                        className="ai-summarize-btn"
                                        onClick={handleSummarize}
                                        disabled={summarizing}
                                    >
                                        {summarizing ? "Summarizing..." : "AI Summarize"}
                                    </button>
                                )
                            )}

                            {activeMedia && (
                                <div
                                    className="post-media-carousel"
                                    onClick={(e) => e.stopPropagation()}
                                >
                                    <div
                                        className="post-media-preview expandable"
                                        role="button"
                                        tabIndex={0}
                                        aria-label="Expand media view"
                                        onClick={handleOpenLightbox}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter" || e.key === " ") {
                                                e.preventDefault();
                                                handleOpenLightbox(e);
                                            }
                                        }}
                                    >
                                        {renderMediaContent(false)}

                                        <button
                                            type="button"
                                            aria-label="Expand media view"
                                            className="expand-media-btn"
                                            onClick={handleOpenLightbox}
                                        >
                                            ⤢
                                        </button>

                                        {mediaList.length > 1 && (
                                            <>
                                                <button
                                                    type="button"
                                                    aria-label="Previous media item"
                                                    className="carousel-arrow prev"
                                                    onClick={handlePrevMedia}
                                                >
                                                    ‹
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-label="Next media item"
                                                    className="carousel-arrow next"
                                                    onClick={handleNextMedia}
                                                >
                                                    ›
                                                </button>
                                                <span className="media-count-badge">
                                                    {safeIndex + 1} / {mediaList.length}
                                                </span>
                                            </>
                                        )}
                                    </div>

                                    {mediaList.length > 1 && (
                                        <div
                                            className="carousel-dots"
                                            role="tablist"
                                            aria-label="Media slides"
                                        >
                                            {mediaList.map((item, idx) => (
                                                <button
                                                    key={item._id || `${item.url || "media"}-${idx}`}
                                                    type="button"
                                                    role="tab"
                                                    aria-selected={idx === safeIndex}
                                                    aria-label={`View media ${idx + 1}`}
                                                    className={`carousel-dot ${
                                                        idx === safeIndex ? "active" : ""
                                                    }`}
                                                    onClick={(e) => handleSelectMediaDot(e, idx)}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </>
                    )}

                    <footer className="post-card-footer">
                        <button
                            type="button"
                            className="post-action-btn"
                            onClick={handleCommentClick}
                        >
                            <span className="comment-icon" aria-hidden="true">
                                💬
                            </span>
                            <span>{commentCount}</span>
                            <span>{commentCount === 1 ? "Comment" : "Comments"}</span>
                        </button>
                    </footer>
                </div>
            </article>

            {lightboxOpen && activeMedia && (
                <div
                    className="media-lightbox-backdrop"
                    role="dialog"
                    aria-modal="true"
                    aria-label={`${currentPost.title} media viewer`}
                    onClick={handleCloseLightbox}
                >
                    <div
                        className="media-lightbox-panel"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="media-lightbox-topbar">
                            <span className="media-lightbox-title">
                                {currentPost.title}
                                {mediaList.length > 1
                                    ? ` (${safeIndex + 1} / ${mediaList.length})`
                                    : ""}
                            </span>
                            <button
                                type="button"
                                aria-label="Close expanded media view"
                                className="lightbox-close-btn"
                                onClick={handleCloseLightbox}
                            >
                                ✕
                            </button>
                        </div>

                        <div className="media-lightbox-stage">
                            {renderMediaContent(true)}

                            {mediaList.length > 1 && (
                                <>
                                    <button
                                        type="button"
                                        aria-label="Previous media item"
                                        className="carousel-arrow prev lightbox-arrow"
                                        onClick={handlePrevMedia}
                                    >
                                        ‹
                                    </button>
                                    <button
                                        type="button"
                                        aria-label="Next media item"
                                        className="carousel-arrow next lightbox-arrow"
                                        onClick={handleNextMedia}
                                    >
                                        ›
                                    </button>
                                </>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}

export default PostCard;