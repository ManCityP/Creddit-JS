import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useRef,
    useState
} from "react";

import { Search, MessageCircle, Send } from "lucide-react";

import {
    getConversations,
    searchUsers,
    startConversation,
    getStoredUser,
    getMessages,
    sendMessage,
    markAsRead,
    SERVER_URL,
    getToken
} from "../api/api.js";

import {
    compareMessages,
    mergeMessages,
    applyReceipt
} from "../api/chatState.js";

import socket from "../api/socket.js";
import "./Chat.css";

const EMPTY_MESSAGES = [];

function timeLabel(value) {
    return new Date(value).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit"
    });
}

function Chat() {
    // --- State ---

    const [sessionToken] = useState(getToken);

    const [conversations, setConversations] = useState([]);
    const [search, setSearch] = useState("");
    const [users, setUsers] = useState([]);

    const [selectedId, setSelectedId] = useState(null);

    const [messageCache, setMessageCache] = useState({});
    const [drafts, setDrafts] = useState({});

    const [connected, setConnected] = useState(socket.connected);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [sending, setSending] = useState(false);

    const [focused, setFocused] = useState(
        () => document.hasFocus() && !document.hidden
    );

    const [readRetry, setReadRetry] = useState(0);

    const [pagination, setPagination] = useState({});

    // --- References ---

    const activeRef = useRef(null);
    const mounted = useRef(false);

    const listRequest = useRef(0);
    const searchRequest = useRef(0);

    const sendLock = useRef(false);
    const readPending = useRef(new Set());
    const retryTimers = useRef(new Map());
    const receipts = useRef(new Map());

    const messagesRef = useRef(null);
    const conversationRefreshTimer = useRef(null);

    const olderRequests = useRef(new Set());
    const scrollAnchor = useRef(null);
    const followBottom = useRef(true);
    const latestFetched = useRef(new Map());
    const refreshRequests = useRef(new Map());
    const lastScrollTop = useRef(0);

    // --- Current conversation ---

    const currentUser = getStoredUser();
    const userId = currentUser?.id;

    const selectedConversation = conversations.find(
        c => c._id === selectedId
    );

    const messages = messageCache[selectedId] || EMPTY_MESSAGES;
    const content = drafts[selectedId] || "";

    // --- Error handling ---

    const handleError = useCallback(error => {
        if (
            !mounted.current ||
            getToken() !== sessionToken
        ) return;

        if (error.status === 401) {
            localStorage.removeItem("token");
            localStorage.removeItem("user");

            window.dispatchEvent(
                new Event("sessionExpired")
            );
        }

        setError(error.message);

    }, [sessionToken]);

    // --- Message management ---

    const mergeInto = useCallback((id, incoming) => {
        if (!mounted.current) return;

        setMessageCache(previous => {
            let merged = mergeMessages(
                previous[id] || [],
                incoming
            );

            // Apply any read receipts received before the messages.
            for (const receipt of receipts.current.get(id)?.values() || []) {
                merged = applyReceipt(merged, receipt);
            }

            return {
                ...previous,
                [id]: merged
            };
        });

    }, []);

    const receiveReceipt = useCallback(receipt => {
        if (!mounted.current) return;

        const id = receipt.conversationId;

        const byReader =
            receipts.current.get(id) || new Map();

        const old = byReader.get(receipt.readerId);

        // Keep the most recent read boundary.
        if (
            !old ||
            compareMessages(
                {
                    _id: old.throughMessageId,
                    createdAt: old.throughCreatedAt
                },
                {
                    _id: receipt.throughMessageId,
                    createdAt: receipt.throughCreatedAt
                }
            ) < 0
        ) {
            byReader.set(receipt.readerId, receipt);
            receipts.current.set(id, byReader);
        }

        setMessageCache(previous => ({
            ...previous,

            [id]: applyReceipt(
                previous[id] || [],
                receipt
            )
        }));

    }, []);

    // --- Fetch conversations ---

    const refreshConversations = useCallback(async () => {
        const request = ++listRequest.current;

        try {
            const data = await getConversations();

            if (
                mounted.current &&
                request === listRequest.current
            ) {
                setConversations(data.conversations);
            }

            return data.conversations;

        } catch (error) {
            if (request === listRequest.current) {
                handleError(error);
            }

            return null;
        }

    }, [handleError]);

    const scheduleConversationRefresh = useCallback(() => {
        if (conversationRefreshTimer.current !== null) {
            return;
        }

        conversationRefreshTimer.current = setTimeout(() => {
            conversationRefreshTimer.current = null;

            if (mounted.current) {
                void refreshConversations();
            }

        }, 200);

    }, [refreshConversations]);

    // --- Fetch messages ---

    const refreshMessages = useCallback(id => {
        if (!id) return Promise.resolve();

        // Reuse an existing request for this conversation.
        const existing = refreshRequests.current.get(id);
        if (existing) return existing;

        const requests = refreshRequests.current;

        const request = (async () => {
            try {
                const data = await getMessages(id);
                const previousLatest = latestFetched.current.get(id);
                const incoming = [...data.messages];

                let cursor = data.nextCursor;

                // Recover messages missed while disconnected.
                while (
                    mounted.current &&
                    previousLatest &&
                    !incoming.some(message => message._id === previousLatest) &&
                    cursor
                    ) {
                    const older = await getMessages(id, cursor);
                    incoming.push(...older.messages);

                    if (older.nextCursor === cursor) {
                        throw new Error("Message pagination did not advance");
                    }

                    cursor = older.nextCursor;
                }

                if (!mounted.current) return;

                mergeInto(id, incoming);

                if (data.messages.length > 0) {
                    latestFetched.current.set(id, data.messages.at(-1)._id);
                }

                // Preserve the oldest-history cursor after resync.
                setPagination(previous => {
                    if (previous[id] && previousLatest) {
                        return previous;
                    }

                    return {
                        ...previous,
                        [id]: {
                            nextCursor: data.nextCursor,
                            loading: false
                        }
                    };
                });
            } catch (error) {
                if (activeRef.current === id) {
                    handleError(error);
                }
            } finally {
                requests.delete(id);
            }
        })();

        requests.set(id, request);
        return request;
    }, [mergeInto, handleError]);

    async function loadOlderMessages() {
        const id = selectedId;
        const cursor = pagination[id]?.nextCursor;

        if (!id || !cursor || loading || olderRequests.current.has(id)) {
            return;
        }

        olderRequests.current.add(id);
        followBottom.current = false;

        setPagination(previous => ({
            ...previous,
            [id]: {
                ...previous[id],
                loading: true
            }
        }));

        try {
            const data = await getMessages(id, cursor);

            if (!mounted.current) return;

            if (activeRef.current === id) {
                const firstMessage = messagesRef.current
                    ?.querySelector(".chat-message");

                if (firstMessage) {
                    scrollAnchor.current = {
                        id,
                        element: firstMessage,
                        top: firstMessage.getBoundingClientRect().top
                    };
                }

                followBottom.current = false;
            }

            mergeInto(id, data.messages);

            setPagination(previous => ({
                ...previous,
                [id]: {
                    nextCursor: data.nextCursor,
                    loading: false
                }
            }));

        } catch (error) {
            if (activeRef.current === id) {
                handleError(error);
            }

        } finally {
            olderRequests.current.delete(id);

            if (mounted.current) {
                setPagination(previous => ({
                    ...previous,
                    [id]: {
                        ...previous[id],
                        loading: false
                    }
                }));
            }
        }
    }

    // --- Socket events ---

    useEffect(() => {
        mounted.current = true;

        let cancelled = false;

        function resync() {
            void refreshConversations();
            void refreshMessages(activeRef.current);
        }

        function handleConnect() {
            setConnected(true);
            setError("");

            resync();
        }

        function handleDisconnect() {
            setConnected(false);
        }

        function handleConnectError() {
            setConnected(false);
        }

        function handleNewMessage(message) {
            mergeInto(message.conversationId, [message]);

            scheduleConversationRefresh();
        }

        function handleReceipt(receipt) {
            receiveReceipt(receipt);

            scheduleConversationRefresh();
        }

        function handleVisibility() {
            const visible =
                document.hasFocus() && !document.hidden;

            setFocused(visible);

            if (visible) {
                resync();
            }
        }

        socket.on("connect", handleConnect);
        socket.on("disconnect", handleDisconnect);
        socket.on("connect_error", handleConnectError);

        socket.on("new_message", handleNewMessage);
        socket.on("messages_read", handleReceipt);

        socket.on("presence_changed", scheduleConversationRefresh);
        socket.on("conversation_changed", scheduleConversationRefresh);

        window.addEventListener("focus", handleVisibility);
        window.addEventListener("blur", handleVisibility);

        document.addEventListener(
            "visibilitychange",
            handleVisibility
        );

        queueMicrotask(() => {
            if (cancelled) return;

            if (socket.connected) {
                handleConnect();
            } else {
                void refreshConversations();
            }
        });

        const timers = retryTimers.current;

        return () => {
            cancelled = true;
            mounted.current = false;

            // Invalidate outstanding requests.
            // eslint-disable-next-line react-hooks/exhaustive-deps
            listRequest.current++;

            // eslint-disable-next-line react-hooks/exhaustive-deps
            searchRequest.current++;

            socket.off("connect", handleConnect);
            socket.off("disconnect", handleDisconnect);

            socket.off("connect_error", handleConnectError);

            socket.off("new_message", handleNewMessage);
            socket.off("messages_read", handleReceipt);

            socket.off("presence_changed", scheduleConversationRefresh);
            socket.off("conversation_changed", scheduleConversationRefresh);

            window.removeEventListener(
                "focus",
                handleVisibility
            );

            window.removeEventListener(
                "blur",
                handleVisibility
            );

            document.removeEventListener(
                "visibilitychange",
                handleVisibility
            );

            for (const timer of timers.values()) {
                clearTimeout(timer);
            }

            timers.clear();
            clearTimeout(conversationRefreshTimer.current);
            conversationRefreshTimer.current = null;
        };

    }, [
        refreshConversations,
        refreshMessages,
        mergeInto,
        receiveReceipt,
        handleError,
        scheduleConversationRefresh
    ]);

    // --- Load selected conversation ---

    useEffect(() => {
        if (!selectedId) return;

        let cancelled = false;

        refreshMessages(selectedId).finally(() => {
            if (!cancelled) {
                setLoading(false);
            }
        });

        return () => {
            cancelled = true;
        };

    }, [selectedId, refreshMessages]);

    // --- Automatic scrolling ---

    useLayoutEffect(() => {
        const element = messagesRef.current;
        if (!element) return;

        const anchor = scrollAnchor.current;

        if (anchor?.id === selectedId) {
            if (element.contains(anchor.element)) {
                element.scrollTop +=
                    anchor.element.getBoundingClientRect().top - anchor.top;
            }

            scrollAnchor.current = null;
        } else if (followBottom.current) {
            element.scrollTop = element.scrollHeight;
        }

        lastScrollTop.current = element.scrollTop;
    }, [selectedConversation, selectedId, messages, loading, pagination]);

    function handleScroll(e) {
        const element = e.currentTarget;
        const scrollTop = element.scrollTop;
        const scrollingUp = scrollTop < lastScrollTop.current;

        lastScrollTop.current = scrollTop;

        followBottom.current =
            element.scrollHeight - scrollTop - element.clientHeight < 60;

        if (scrollingUp && scrollTop < 60 && !loading) {
            void loadOlderMessages();
        }
    }

    // --- Mark messages as read ---

    useEffect(() => {
        if (
            !selectedId ||
            !selectedConversation ||
            loading ||
            !focused ||
            !userId
        ) return;

        const lastUnread = messages.findLast(
            message =>
                message.sender !== userId &&
                !message.isRead
        );

        if (
            !lastUnread ||
            readPending.current.has(selectedId) ||
            retryTimers.current.has(selectedId)
        ) return;

        const pending = readPending.current;

        pending.add(selectedId);

        markAsRead(selectedId, lastUnread._id)

            .then(data => {
                receiveReceipt(data.receipt);

                setConversations(previous =>
                    previous.map(conversation => {
                        if (conversation._id !== selectedId) {
                            return conversation;
                        }

                        if (
                            conversation.lastMessage &&
                            compareMessages(
                                conversation.lastMessage,
                                lastUnread
                            ) > 0
                        ) {
                            return conversation;
                        }

                        return {
                            ...conversation,
                            unreadCount: 0
                        };
                    })
                );

                scheduleConversationRefresh();
            })

            .catch(error => {
                handleError(error);

                // Retry temporary failures after five seconds.
                if (
                    mounted.current &&
                    error.status !== 401
                ) {
                    retryTimers.current.set(
                        selectedId,
                        setTimeout(() => {
                            retryTimers.current.delete(
                                selectedId
                            );

                            setReadRetry(value => value + 1);

                        }, 5000)
                    );
                }
            })

            .finally(() => {
                pending.delete(selectedId);

                if (mounted.current) {
                    setReadRetry(value => value + 1);
                }
            });

    }, [
        selectedId,
        selectedConversation,
        loading,
        messages,
        focused,
        userId,
        readRetry,
        handleError,
        receiveReceipt,
        scheduleConversationRefresh
    ]);

    // --- Select conversation ---

    function selectConversation(id) {
        setFocused(!document.hidden);

        if (activeRef.current === id) return;

        followBottom.current = true;
        scrollAnchor.current = null;
        lastScrollTop.current = 0;

        setLoading(true);

        activeRef.current = id;

        setSelectedId(id);
        setError("");
    }

    // --- Search users ---

    async function handleSearch(e) {
        e.preventDefault();

        const request = ++searchRequest.current;

        if (!search.trim()) {
            setUsers([]);

            return;
        }

        try {
            const data = await searchUsers(search);

            if (
                mounted.current &&
                request === searchRequest.current
            ) {
                setUsers(data.users);
            }

        } catch (error) {
            handleError(error);
        }
    }

    // --- Start conversation ---

    async function handleStartConversation(receiverId) {
        try {
            const data = await startConversation(receiverId);

            await refreshConversations();

            if (!mounted.current) return;

            selectConversation(data.conversation._id);

            searchRequest.current++;

            setUsers([]);
            setSearch("");

        } catch (error) {
            handleError(error);
        }
    }

    // --- Send message ---

    async function handleSendMessage(e) {
        e.preventDefault();

        if (
            !content.trim() ||
            !selectedId ||
            sendLock.current
        ) return;

        const id = selectedId;
        const sentContent = content;

        sendLock.current = true;

        setSending(true);
        setError("");

        try {
            const data = await sendMessage(
                id,
                sentContent
            );

            if (activeRef.current === id) {
                scrollAnchor.current = null;
                followBottom.current = true;
            }

            mergeInto(id, [data.message]);

            if (mounted.current) {
                setDrafts(previous =>
                    previous[id] === sentContent
                        ? {
                            ...previous,
                            [id]: ""
                        }
                        : previous
                );
            }

            scheduleConversationRefresh();

        } catch (error) {
            handleError(error);

        } finally {
            sendLock.current = false;

            if (mounted.current) {
                setSending(false);
            }
        }
    }

    // --- User information ---

    function getOtherUser(conversation) {
        return conversation?.participants.find(
            user => user._id !== userId
        );
    }

    function renderAvatar(user, online = false) {
        const avatar = user?.avatar;

        const url = avatar && (
            avatar.startsWith("/")
                ? `${SERVER_URL}${avatar}`
                : avatar
        );

        return (
            <div className="chat-avatar-wrap">

                <div className="chat-avatar">

                    {url ? (
                        <img
                            src={url}
                            alt={user.username}
                        />
                    ) : (
                        user?.username
                            ?.charAt(0)
                            .toUpperCase() || "?"
                    )}

                </div>

                {online && (
                    <span
                        className="chat-online-dot"
                        aria-label="Online"
                    />
                )}

            </div>
        );
    }

    const selectedUser = getOtherUser(selectedConversation);

    // --- User interface ---
    return (
        <div className="chat-page">

            {/* Left sidebar */}
            <aside className="chat-sidebar">
                <div className="chat-sidebar-header">
                    <MessageCircle size={25} />
                    <h2>Chat</h2>
                </div>

                {/* User search */}
                <form
                    className="chat-search"
                    onSubmit={handleSearch}
                >
                    <input
                        type="text"
                        placeholder="Find users..."
                        aria-label="Find users"
                        value={search}
                        onChange={e => {
                            searchRequest.current++;
                            setSearch(e.target.value);
                            setUsers([]);
                        }}
                    />
                    <button
                        type="submit"
                        aria-label="Search"
                    >
                        <Search size={19} />
                    </button>
                </form>

                {/* Search results */}
                {users.length > 0 && (
                    <div className="chat-search-results">
                        <h4>Search results</h4>
                        {users.map(user => (
                            <button
                                className="chat-user-item"
                                key={user._id}
                                onClick={() =>
                                    handleStartConversation(user._id)
                                }
                            >
                                {renderAvatar(user)}
                                <span>{user.username}</span>
                            </button>
                        ))}
                    </div>
                )}

                {/* Conversation list */}
                <div className="chat-conversations">
                    <h4>Conversations</h4>
                    {conversations.length === 0 && (
                        <p className="chat-muted">
                            No conversations yet.
                        </p>
                    )}
                    {conversations.map(conversation => {
                        const otherUser =
                            getOtherUser(conversation);
                        const last =
                            conversation.lastMessage;
                        return (
                            <button
                                key={conversation._id}
                                className={`chat-user-item ${
                                    selectedId === conversation._id
                                        ? "active"
                                        : ""
                                }`}
                                onClick={() =>
                                    selectConversation(conversation._id)
                                }
                            >
                                {renderAvatar(
                                    otherUser,
                                    connected && conversation.online
                                )}
                                <div className="chat-user-info">
                                    <div className="chat-preview-header">
                                        <strong>
                                            {otherUser?.username || "Unknown user"}
                                        </strong>
                                        {last && (
                                            <time dateTime={last.createdAt}>
                                                {timeLabel(last.createdAt)}
                                            </time>
                                        )}
                                    </div>
                                    <span
                                        className={`chat-preview ${
                                            conversation.unreadCount &&
                                            !(selectedId === conversation._id && focused)
                                                ? "unread"
                                                : ""
                                        }`}
                                    >
                                        {last
                                            ? `${
                                                last.sender === userId
                                                    ? "You: "
                                                    : ""
                                            }${last.content}`
                                            : "No messages yet"
                                        }
                                    </span>
                                </div>

                                {/* Unread message badge */}
                                {conversation.unreadCount > 0 &&
                                    !(selectedId === conversation._id && focused) && (
                                        <span
                                            className="chat-unread"
                                            aria-label={`${conversation.unreadCount} unread messages`}
                                        >
                                        {conversation.unreadCount > 99
                                            ? "99+"
                                            : conversation.unreadCount
                                        }
                                    </span>
                                    )}
                            </button>
                        );
                    })}
                </div>
            </aside>

            {/* Right messaging area */}
            <main className="chat-main">

                {/* Connection status */}
                {!connected && (
                    <div
                        className="chat-connection"
                        role="status"
                    >
                        Live chat disconnected. Reconnecting…
                    </div>
                )}

                {/* Error display */}
                {error && (
                    <div
                        className="chat-error"
                        role="alert"
                    >
                        {error}
                        <button
                            onClick={() => setError("")}
                            aria-label="Dismiss error"
                        >
                            ×
                        </button>
                    </div>
                )}
                {selectedConversation ? (
                    <>

                        {/* Chat header */}
                        <div className="chat-header">
                            {renderAvatar(
                                selectedUser,
                                connected && selectedConversation.online
                            )}
                            <div>
                                <h3>{selectedUser?.username}</h3>
                                <span>
                                    {!connected
                                        ? "Status unavailable"
                                        : selectedConversation.online
                                            ? "Online"
                                            : "Offline"
                                    }
                                </span>
                            </div>
                        </div>

                        {/* Messages */}
                        <div
                            className="chat-messages"
                            ref={messagesRef}
                            aria-label="Messages"
                            onScroll={handleScroll}
                            style={{ overflowAnchor: "none" }}
                        >
                            {pagination[selectedId]?.nextCursor && (
                                <button
                                    type="button"
                                    className="chat-muted"
                                    disabled={loading || pagination[selectedId]?.loading}
                                    onClick={loadOlderMessages}
                                    style={{ alignSelf: "center", flexShrink: 0 }}
                                >
                                    {pagination[selectedId]?.loading
                                        ? "Loading older messages…"
                                        : "Load older messages"}
                                </button>
                            )}
                            {messages.length === 0 ? (
                                <div className="chat-empty">
                                    <MessageCircle size={48} />
                                    <h3>
                                        {loading
                                            ? "Loading messages…"
                                            : "Start a conversation"
                                        }
                                    </h3>
                                    {!loading && (
                                        <p>
                                            Your messages will appear here.
                                        </p>
                                    )}
                                </div>
                            ) : (
                                messages.map(message => (
                                    <div
                                        key={message._id}
                                        style={{ flexShrink: 0 }}
                                        className={`chat-message ${
                                            message.sender === userId
                                                ? "sent"
                                                : "received"
                                        }`}
                                    >
                                        <div className="message-bubble">
                                            {message.content}
                                        </div>
                                        <span className="message-time">
                                            {timeLabel(message.createdAt)}
                                            {message.sender === userId && (
                                                <span
                                                    className={
                                                        message.isRead
                                                            ? "chat-read"
                                                            : ""
                                                    }
                                                >
                                                    {" · "}
                                                    {message.isRead
                                                        ? "Read"
                                                        : "Sent"
                                                    }
                                                </span>
                                            )}
                                        </span>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Message input */}
                        <form
                            className="chat-input"
                            onSubmit={handleSendMessage}
                        >
                            <input
                                type="text"
                                placeholder="Write a message..."
                                aria-label="Write a message"
                                value={content}
                                onChange={e => setDrafts(previous => ({
                                    ...previous,
                                    [selectedId]: e.target.value
                                }))}
                            />
                            <button
                                type="submit"
                                disabled={!content.trim() || sending}
                                aria-label="Send message"
                            >
                                <Send size={20} />
                            </button>
                        </form>
                    </>
                ) : (
                    <div className="chat-empty">
                        <MessageCircle size={65} />
                        <h2>Welcome to Creddit Chat</h2>
                        <p>
                            Select a conversation or search
                            for a user to start chatting.
                        </p>
                    </div>
                )}
            </main>
        </div>
    );
}
export default Chat;
