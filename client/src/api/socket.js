import { io } from "socket.io-client";
import { getToken, SERVER_URL } from "./api.js";

const socket = io(SERVER_URL, {
    autoConnect: false,

    auth: (callback) => {
        callback({ token: getToken() });
    }
});

export default socket;