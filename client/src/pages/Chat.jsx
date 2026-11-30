import { useState, useEffect } from "react";
import { Search, MessageCircle, Send } from "lucide-react";
import { getConversations, searchUsers,
         startConversation, getStoredUser,
         getMessages, sendMessage
        } from "../api/api.js";
import "./Chat.css";
import socket from "../api/socket.js";

function Chat() {
    const [conversations, setConversations] = useState([]);
    const [search, setSearch] = useState("");
    const [users, setUsers] = useState([]);
    const [selectedConversation, setSelectedConversation] = useState(null);
    const [messages, setMessages] = useState([]);
    const [content, setContent] = useState("");

    const currentUser = getStoredUser();

    useEffect(() => {
        getConversations()
            .then(data => setConversations(data.conversations))
            .catch(error => console.error(error.message));
    }, []);

    useEffect(() => {
        if (!selectedConversation) return;

        let ignore = false; //if you switch between chats fast

        getMessages(selectedConversation._id)
            .then(data => {
                if (!ignore) {
                    setMessages(data.messages);
                }
            })
            .catch(error => console.error(error.message));

        return () => {
            ignore = true;
        };
    }, [selectedConversation]);

    useEffect(() => {
        function handleConnect() {
            console.log("Socket connected:", socket.id);
        }

        function handleDisconnect() {
            console.log("Socket disconnected");
        }

        function handleError(error) {
            console.error("Socket error:", error.message);
        }

        socket.on("connect", handleConnect);
        socket.on("disconnect", handleDisconnect);
        socket.on("connect_error", handleError);

        socket.connect();

        return () => {
            socket.off("connect", handleConnect);
            socket.off("disconnect", handleDisconnect);
            socket.off("connect_error", handleError);

            socket.disconnect();
        };
    }, []);

    useEffect(() => {
        function handleNewMessage(message) {
            if (message.conversationId === selectedConversation?._id) {
                setMessages(prev => {
                    if (prev.some(m => m._id === message._id)) {
                        return prev;
                    }

                    return [...prev, message];
                });
            }

            getConversations()
                .then(data => setConversations(data.conversations))
                .catch(error => console.error(error.message));
        }

        socket.on("new_message", handleNewMessage);

        return () => {
            socket.off("new_message", handleNewMessage);
        };
    }, [selectedConversation]);

    async function handleSearch(e) {
        e.preventDefault();

        if (!search.trim()) {
            setUsers([]);
            return;
        }

        try {
            const data = await searchUsers(search);
            setUsers(data.users);
        } catch (error) {
            console.error(error.message);
        }
    }

    async function handleStartConversation(receiverId) {
        try {
            const data = await startConversation(receiverId);

            const updatedData = await getConversations();
            setConversations(updatedData.conversations);

            const conversation = updatedData.conversations.find(
                c => c._id === data.conversation._id
            );

            setSelectedConversation(conversation);

            setUsers([]);
            setSearch("");

        } catch (error) {
            console.error(error.message);
        }
    }

    async function handleSendMessage(e) {
        e.preventDefault();

        if (!content.trim() || !selectedConversation) {
            return;
        }

        try {
            const data = await sendMessage(
                selectedConversation._id,
                content
            );

            setMessages(prev => [...prev, data.message]);
            setContent("");

            const updatedData = await getConversations();
            setConversations(updatedData.conversations);

        } catch (error) {
            console.error(error.message);
        }
    }

    function getOtherUser(conversation) {
        return conversation?.participants.find(
            user => user._id !== currentUser?.id
        );
    }

    function renderAvatar(user) {
        return (
            <div className="chat-avatar">
                {user?.avatar ? (
                    <img src={user.avatar} alt={user.username} />
                ) : (
                    user?.username?.charAt(0).toUpperCase() || "?"
                )}
            </div>
        );
    }

    const selectedUser = getOtherUser(selectedConversation);

    return (
        <div className="chat-page">

            {/* Left sidebar */}
            <aside className="chat-sidebar">

                <div className="chat-sidebar-header">
                    <MessageCircle size={25} />
                    <h2>Chat</h2>
                </div>

                {/* User search */}
                <form className="chat-search" onSubmit={handleSearch}>
                    <input
                        type="text"
                        placeholder="Find users..."
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                    />

                    <button type="submit" aria-label="Search">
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
                        const otherUser = getOtherUser(conversation);

                        return (
                            <button
                                key={conversation._id}
                                className={`chat-user-item ${
                                    selectedConversation?._id ===
                                    conversation._id ? "active" : ""
                                }`}
                                onClick={() =>
                                    setSelectedConversation(conversation)
                                }
                            >
                                {renderAvatar(otherUser)}

                                <div className="chat-user-info">
                                    <strong>
                                        {otherUser?.username || "Unknown user"}
                                    </strong>

                                    <span>Private chat</span>
                                </div>
                            </button>
                        );
                    })}
                </div>

            </aside>

            {/* Right messaging area */}
            <main className="chat-main">

                {selectedConversation ? (
                    <>
                        <div className="chat-header">
                            {renderAvatar(selectedUser)}

                            <div>
                                <h3>{selectedUser?.username}</h3>
                                <span>Private conversation</span>
                            </div>
                        </div>

                        <div className="chat-messages">
                            {messages.length === 0 ? (
                                <div className="chat-empty">
                                    <MessageCircle size={48} />
                                    <h3>Start a conversation</h3>
                                    <p>Your messages will appear here.</p>
                                </div>
                            ) : (
                                messages
                                    .filter(message =>
                                        message.conversationId === selectedConversation._id
                                    )
                                    .map(message => (
                                        <div
                                            key={message._id}
                                            className={`chat-message ${
                                                message.sender === currentUser?.id
                                                    ? "sent"
                                                    : "received"
                                            }`}
                                        >
                                            <div className="message-bubble">
                                                {message.content}
                                            </div>

                                            <span className="message-time">
                        {new Date(message.createdAt).toLocaleTimeString(
                            [],
                            { hour: "2-digit", minute: "2-digit" }
                        )}
                    </span>
                                        </div>
                                    ))
                            )}
                        </div>

                        <form className="chat-input" onSubmit={handleSendMessage}>
                            <input
                                type="text"
                                placeholder="Write a message..."
                                value={content}
                                onChange={e => setContent(e.target.value)}
                            />

                            <button
                                type="submit"
                                disabled={!content.trim()}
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
                            Select a conversation or search for a user
                            to start chatting.
                        </p>
                    </div>
                )}

            </main>
        </div>
    );
}

export default Chat;