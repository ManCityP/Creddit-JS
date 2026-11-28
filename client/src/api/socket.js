import { io } from "socket.io-client";
import { getToken } from "./api.js";

const socket = io("http://localhost:5000", {
    autoConnect: false,
    auth: (callback) => {
        callback({ token: getToken() });
    }
});

export default socket;