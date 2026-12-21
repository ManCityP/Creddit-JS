import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { getStoredUser, logoutUser, SERVER_URL } from '../api/api';
import { MessageCircle } from "lucide-react";
import SearchBar from "./SearchBar";

function Navbar() {
    const [user, setUser] = useState(getStoredUser);
    const [showMenu, setShowMenu] = useState(false);

    const location = useLocation();
    const navigate = useNavigate();

    // Update the navbar when navigating, including after login.
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setUser(getStoredUser());
    }, [location.pathname]);

    // updates Navbar based on what happens when user first open the webapp if it is expired
    useEffect(() => {
    function handleSessionExpired() {
        setUser(null);
    }

    window.addEventListener("sessionExpired", handleSessionExpired);

    return () => {
        window.removeEventListener("sessionExpired", handleSessionExpired);
    };
    }, []);

    useEffect(() => {
    function handleUserUpdated() {
        setUser(getStoredUser());
    }


    window.addEventListener("userUpdated", handleUserUpdated);

    return () => {
        window.removeEventListener("userUpdated", handleUserUpdated);
    };
    }, []);

    async function handleLogout() {
        try {
            await logoutUser();
        } catch (error) {
            console.error("Logout error:", error);
        } finally {
            window.location.reload();
        }
    }

    
    function handleProfile() {
        setShowMenu(false);
        navigate('/profile');
    }

    const initial = user?.username
        ? user.username.charAt(0).toUpperCase()
        : '';

    return (
        <nav className="navbar">
            <Link to="/" className="navbar-logo">
                <img src="/creddit.png" alt="Creddit" />
                <span>Creddit</span>
            </Link>

            <SearchBar />

            <div className="navbar-actions">
                {user ? (
                    <>
                        <Link to="/CreatePost" className="signup-btn">
                            Create Post
                        </Link>

                        <Link to="/create-community" className="create-btn">
                            <span className="create-btn-plus">+</span>
                            <span className="create-btn-text">Create community</span>
                        </Link>

                        <Link to="/chat" className="chat-btn">
                            <MessageCircle size={21} />
                            <span>Chat</span>
                        </Link>

                        <div className="user-menu">
                            <button
                                className="user-menu-btn"
                                onClick={() => setShowMenu(!showMenu)}
                            >
                                {user.avatar ? (
                                    <img
                                        src={user.avatar.startsWith("http")? user.avatar: `${SERVER_URL}${user.avatar}`}
                                        alt="User avatar"
                                        className="user-avatar"
                                    />
                                ) : (
                                    <span className="user-avatar">
                                        {initial}
                                    </span>
                                )}

                                <span>{user.username}</span>
                            </button>

                            {showMenu && (
                                <div className="user-dropdown">

                                    <button onClick={() => { setShowMenu(false); navigate('/profile');}}>
                                        Profile
                                    </button>

                                    <button onClick={handleLogout}>
                                        Log out
                                    </button>

                                </div>
                            )}
                        </div>
                    </>
                ) : (
                    <>
                        <Link to="/login" className="login-btn">
                            Log in
                        </Link>

                        <Link to="/register" className="signup-btn">
                            Sign up
                        </Link>
                    </>
                )}
            </div>
        </nav>
    );
}

export default Navbar;