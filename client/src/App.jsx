import './App.css'
import Login from './pages/Login.jsx'
import Register from './pages/Register'
import Home from './pages/Home'
import CreatePost from './pages/CreatePost.jsx'
import CommentsPage from './pages/CommentsPage.jsx'
import Navbar from './components/Navbar.jsx'
import CreateCommunity from './pages/CreateCommunity.jsx'
import Community from './pages/Community.jsx'
import SearchResults from './pages/SearchResults.jsx'
import Chat from "./pages/Chat.jsx";
import { Routes, Route, Navigate } from 'react-router-dom';
import Profile from './pages/Profile.jsx';
import { useEffect, useState } from 'react';
import { getToken, getCurrentUser } from './api/api';
import socket from './api/socket.js';


function App() {
    const [authToken, setAuthToken] = useState(getToken);

    // to check if the session stored locally is still valid or expired from back-end
    useEffect(() => {

        async function checkSession() {

            const token = getToken();

            if (!token) return;

            try {
                await getCurrentUser();

            } catch (error) {

                if (
                    error.status === 401 &&
                    getToken() === token
                ) {
                    localStorage.removeItem("token");
                    localStorage.removeItem("user");

                    window.dispatchEvent(
                        new Event("sessionExpired")
                    );
                }
            }
        }

        checkSession();

    }, []);

    useEffect(() => {

        function syncAuth() {
            setAuthToken(getToken());
        }

        window.addEventListener("authChanged", syncAuth);
        window.addEventListener("sessionExpired", syncAuth);
        window.addEventListener("storage", syncAuth);

        return () => {
            window.removeEventListener("authChanged", syncAuth);
            window.removeEventListener("sessionExpired", syncAuth);
            window.removeEventListener("storage", syncAuth);
        };

    }, []);

    useEffect(() => {

        if (!authToken) {
            socket.disconnect();
            return;
        }

        let retry;

        function expireSession() {

            if (getToken() !== authToken) return;

            localStorage.removeItem("token");
            localStorage.removeItem("user");

            window.dispatchEvent(
                new Event("sessionExpired")
            );

            socket.disconnect();
        }

        function onConnectError(error) {

            if ([
                "Authentication required",
                "Invalid or expired session"
            ].includes(error.message)) {

                expireSession();

            } else if (!socket.active) {

                clearTimeout(retry);

                retry = setTimeout(() => {
                    if (getToken() === authToken) {
                        socket.connect();
                    }
                }, 5000);
            }
        }

        function onConnect() {
            clearTimeout(retry);
        }

        socket.on("session_expired", expireSession);
        socket.on("connect_error", onConnectError);
        socket.on("connect", onConnect);

        socket.connect();

        return () => {

            clearTimeout(retry);

            socket.off("session_expired", expireSession);
            socket.off("connect_error", onConnectError);
            socket.off("connect", onConnect);

            socket.disconnect();
        };

    }, [authToken]);

  return (
    <>
        <Navbar />

        <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/CreatePost" element={<CreatePost />} />
            <Route path="/posts/:postId" element={<CommentsPage />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/create-community" element={<CreateCommunity />} />
            <Route path="/r/:name" element={<Community />} />
            <Route path="/search" element={<SearchResults />} />
            <Route
                path="/chat"
                element={
                    authToken
                        ? <Chat key={authToken} />
                        : <Navigate to="/login" replace />
                }
            />
            <Route path="/profile" element={<Profile />} />
        </Routes>
    </>
  )
}

export default App
