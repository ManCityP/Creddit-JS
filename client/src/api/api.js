export const SERVER_URL = 'http://localhost:5000';


// Check the response and show useful server errors.
const checkResponse = async (response) => {
    if (!response.ok) {
        let message = `Request failed (${response.status})`;

        try {
            const errorData = await response.json();
            if (errorData.message) {
                message = errorData.message;
            }
        } catch {
            // The response may not contain JSON.
        }

        const error = new Error(message);
        error.status = response.status;
        throw error;
    }

    // DELETE returns status 204, which has no response body.
    if (response.status === 204) {
        return null;
    }

    return response.json();
};

const authHeaders = () => {
    const token = localStorage.getItem('token');
    return token ? { Authorization: `Bearer ${token}` } : {};
};

// Retrieve the saved token.
export const getToken = () => {
    return localStorage.getItem("token");
};

// Retrieve the saved user information.
export const getStoredUser = () => {
    const user = localStorage.getItem("user");
    return user ? JSON.parse(user) : null;
};

// The login token saved by Login.jsx
export const isLoggedIn = () => Boolean(localStorage.getItem('token'));

// Clear login information.
export const logoutUser = async () => {
    const token = getToken();

    try {
        if (token) {
            const response = await fetch(`${SERVER_URL}/api/auth/logout`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${token}`
                }
            });

            await checkResponse(response);
        }
    } finally {
        // Always clear local login information,
        // even if the server request fails.
        localStorage.removeItem("token");
        localStorage.removeItem("user");
        window.dispatchEvent(new Event("authChanged"));
    }
};

// Login API
export const loginUser = async (email, password) => {
    const response = await fetch(`${SERVER_URL}/api/auth/login`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ email, password })
    });

    const data = await checkResponse(response);

    // Save the token and user information after successful login.
    localStorage.setItem("token", data.token);
    localStorage.setItem("user", JSON.stringify(data.user));
    window.dispatchEvent(new Event("authChanged"));

    return data;
};

// Get the currently authenticated user to check for when firstly openning the webapp
export const getCurrentUser = async () => {
    const token = getToken();

    if (!token) {
        return null;
    }

    const response = await fetch(`${SERVER_URL}/api/auth/me`, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${token}`
        }
    });

    const data = await checkResponse(response);

    // Update stored user information with the latest database data.
    localStorage.setItem("user", JSON.stringify(data.user));

    return data.user;
};



// Update the currently authenticated user's profile
export const updateCurrentUser = async (formData) => {
    const response = await fetch(`${SERVER_URL}/api/auth/me`, {
        method: "PUT",
        headers: authHeaders(),
        body: formData
    });

    const data = await checkResponse(response);

    // Keep the locally stored user information updated.
    localStorage.setItem("user", JSON.stringify(data.user));

    return data.user;
};



// Register API
export const registerUser = async (username, email, password) => {
    const response = await fetch(`${SERVER_URL}/api/auth/register`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ username, email, password })
    });

    return checkResponse(response);
};


/* region Posts API */

// Create Post API
export const createPost = async (formData) => {
    const token = getToken();

    const response = await fetch(`${SERVER_URL}/api/post/create`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`
        },
        body: formData
    });

    return checkResponse(response);
};

export const updatePost = async (postId, formData) => {
    const response = await fetch(`${SERVER_URL}/api/post/${postId}`, {
        method: "PUT",
        headers: authHeaders(),
        body: formData,
    });
    return checkResponse(response);
};

export const deletePost = async (postId) => {
    const response = await fetch(`${SERVER_URL}/api/post/${postId}`, {
        method: "DELETE",
        headers: authHeaders(),
    });
    return checkResponse(response);
};

export const fetchLatestPosts = async (limit = 10, sort = "newest", page = 1) => {
    const params = new URLSearchParams({
        limit: String(limit),
        sort,
        page: String(page),
    });
    const response = await fetch(`${SERVER_URL}/api/post/latest?${params.toString()}`, {
        headers: {
            ...authHeaders(),
        },
    });
    const data = await checkResponse(response);

    if (Array.isArray(data)) {
        return { posts: data, hasMore: data.length === limit };
    }

    const posts = Array.isArray(data?.posts) ? data.posts : [];
    const hasMore = typeof data?.hasMore === "boolean" ? data.hasMore : posts.length === limit;
    return { posts, hasMore };
};

export const getPostById = async (postId) => {
    const response = await fetch(`${SERVER_URL}/api/post/${postId}/get`, {
        headers: authHeaders()
    });
    return checkResponse(response);
};

export const votePost = async (postId, value) => {
    const response = await fetch(`${SERVER_URL}/api/post/${postId}/vote`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...authHeaders(),
        },
        body: JSON.stringify({ value }),
    });
    return checkResponse(response);
};
//summarize post with AI
export const summarizePost = async (postId) => {
    const response = await fetch(`${SERVER_URL}/api/post/${postId}/summarize`, {
        method: "POST",
        headers: {
            ...authHeaders(),
        },
    });
    return checkResponse(response);
};

/* endregion */


/* region Comments API */

export const getComments = async (postId) => {
    const response = await fetch(`${SERVER_URL}/api/post/${postId}/comments`, {
        headers: authHeaders()
    });
    return checkResponse(response);
};

export const createComment = async (postId, content, parentComment = null) => {
    const response = await fetch(`${SERVER_URL}/api/post/${postId}/comments/create`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...authHeaders()
        },
        body: JSON.stringify({ content, parentComment })
    });

    return checkResponse(response);
};

export const updateComment = async (commentId, content) => {
    const response = await fetch(`${SERVER_URL}/api/comments/${commentId}`, {
        method: 'PATCH',
        headers: {
            'Content-Type': 'application/json',
            ...authHeaders()
        },
        body: JSON.stringify({ content })
    });

    return checkResponse(response);
};

export const deleteComment = async (commentId) => {
    const response = await fetch(`${SERVER_URL}/api/comments/${commentId}`, {
        method: 'DELETE',
        headers: authHeaders()
    });

    return checkResponse(response);
};

/* endregion */


/* region Communities API */

export const createCommunity = async (name, description) => {
    const response = await fetch(`${SERVER_URL}/api/communities`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...authHeaders()
        },
        body: JSON.stringify({ name, description })
    });

    return checkResponse(response);
};

export const getCommunity = async (name) => {
    const response = await fetch(`${SERVER_URL}/api/communities/${encodeURIComponent(name)}`);

    return checkResponse(response);
};

export const getMembership = async (name) => {
    const response = await fetch(`${SERVER_URL}/api/communities/${encodeURIComponent(name)}/membership`, {
        headers: authHeaders()
    });

    return checkResponse(response);
};

export const joinCommunity = async (name) => {
    const response = await fetch(`${SERVER_URL}/api/communities/${encodeURIComponent(name)}/join`, {
        method: 'POST',
        headers: authHeaders()
    });

    return checkResponse(response);
};

export const leaveCommunity = async (name) => {
    const response = await fetch(`${SERVER_URL}/api/communities/${encodeURIComponent(name)}/leave`, {
        method: 'POST',
        headers: authHeaders()
    });

    return checkResponse(response);
};

// -> { communities: [{ _id, name, memberCount }] } the logged-in user has joined
export const getMyCommunities = async () => {
    const response = await fetch(`${SERVER_URL}/api/communities/me/joined`, {
        headers: authHeaders()
    });

    return checkResponse(response);
};

// -> { posts, page, hasMore, isModerator }
export const getCommunityPosts = async (name, { sort = 'newest', page = 1, limit = 10 } = {}) => {
    const params = new URLSearchParams({ sort, page: String(page), limit: String(limit) });
    const response = await fetch(`${SERVER_URL}/api/communities/${encodeURIComponent(name)}/posts?${params}`, {
        headers: authHeaders()
    });

    return checkResponse(response);
};

// Moderator only: hide a post in their community
export const removeCommunityPost = async (name, postId) => {
    const response = await fetch(`${SERVER_URL}/api/communities/${encodeURIComponent(name)}/posts/${postId}`, {
        method: 'DELETE',
        headers: authHeaders()
    });

    return checkResponse(response);
};

// Moderator only: hide a comment on a post in their community
export const removeCommunityComment = async (name, commentId) => {
    const response = await fetch(`${SERVER_URL}/api/communities/${encodeURIComponent(name)}/comments/${commentId}`, {
        method: 'DELETE',
        headers: authHeaders()
    });

    return checkResponse(response);
};

// ---------- Search ----------

// type 'all' -> { communities, people } with the first 5 of each (search box suggestions)
// type 'communities' or 'people' -> one page of that kind
// Each part is { results, total, hasMore }
export const searchCreddit = async (query, { type = 'all', page = 1, limit } = {}) => {
    const params = new URLSearchParams({ q: query, type, page: String(page) });
    if (limit) params.set('limit', String(limit));

    const response = await fetch(`${SERVER_URL}/api/search?${params}`, {
        headers: authHeaders()
    });

    return checkResponse(response);
};

/* endregion */

export const searchUsers = async (search) => {
    const response = await fetch(
        `${SERVER_URL}/api/chat/users?search=${encodeURIComponent(search)}`,
        {
            method: "GET",
            headers: authHeaders()
        }
    );

    return checkResponse(response);
};

export const startConversation = async (receiverId) => {
    const response = await fetch(
        `${SERVER_URL}/api/chat/conversations`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...authHeaders()
            },
            body: JSON.stringify({ receiverId })
        }
    );

    return checkResponse(response);
};

export const getConversations = async () => {
    const response = await fetch(
        `${SERVER_URL}/api/chat/conversations`,
        {
            method: "GET",
            headers: authHeaders()
        }
    );

    return checkResponse(response);
};

export const getMessages = async (conversationId, before = null) => {
    const query = before
        ? `?before=${encodeURIComponent(before)}`
        : "";

    const response = await fetch(
        `${SERVER_URL}/api/chat/${conversationId}/messages${query}`,
        {
            method: "GET",
            headers: authHeaders()
        }
    );

    return checkResponse(response);
};

export const sendMessage = async (conversationId, content) => {
    const response = await fetch(
        `${SERVER_URL}/api/chat/${conversationId}/messages`,
        {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...authHeaders()
            },
            body: JSON.stringify({ content })
        }
    );

    return checkResponse(response);
};

export const markAsRead = async (
    conversationId,
    throughMessageId
) => {
    const response = await fetch(
        `${SERVER_URL}/api/chat/${conversationId}/read`,
        {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                ...authHeaders()
            },
            body: JSON.stringify({ throughMessageId })
        }
    );

    return checkResponse(response);
};