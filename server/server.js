import express from 'express';
import cors from 'cors';
import dotenv from "dotenv";
import connectDB from "./config/db.js";
import User from "./models/User.js";
import bcrypt from "bcryptjs";
import communityRoutes from "./routes/communityRoutes.js";
import postRoutes from "./routes/postRoutes.js";
import chatRoutes from "./routes/chatRoutes.js";
import path from "path";
import { fileURLToPath } from "url";
import Auth from "./helpers/Auth.js";
import Upload from "./helpers/upload.js";
import Post from "./models/Post.js";
import Session from "./models/Session.js";
import jwt from "jsonwebtoken";
import http from "http";
import { Server } from "socket.io";


dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const httpServer = http.createServer(app);

const io = new Server(httpServer, {
    cors: {
        origin: "*" //todo should be restricted to only
    }               //todo our URLs after deployment
});

app.set("io", io); //send the io to routes

io.use(async (socket, next) => {
    try {
        const token = socket.handshake.auth.token;

        if (!token) {
            return next(new Error("Authentication required"));
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        const session = await Session.findById(decoded.sessionId);

        if (!session ||
            session.userId.toString() !== decoded.userId ||
            session.expiresAt.getTime() <= Date.now()) {
            return next(new Error("Invalid or expired session"));
        }

        socket.data.userId = decoded.userId;
        socket.data.sessionId = decoded.sessionId;

        next();

    } catch (error) {
        next(new Error("Authentication failed"));
    }
});

io.on("connection", (socket) => {
    const userId = socket.data.userId;

    socket.join(`user:${userId}`);

    console.log("User connected:", userId);

    socket.on("disconnect", () => {
        console.log("User disconnected:", userId);
    });
});

app.use(cors());
app.use(express.json());

app.use(express.urlencoded({ extended: true }));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.use("/api/communities", communityRoutes);
app.use("/api/post", postRoutes);
app.use("/api/chat", chatRoutes);

app.use((err, _req, res, next) => {
    if (err && err.name === "MulterError") {
        return res.status(400).json({ message: err.message });
    }
    if (err && err.message === "Unsupported file type") {
        return res.status(400).json({ message: err.message });
    }
    next(err);
});

function resolveMediaType(mimeType = "") {
    if (mimeType.startsWith("image/")) return "image";
    if (mimeType.startsWith("video/")) return "video";
    if (mimeType.startsWith("audio/")) return "audio";
    if (mimeType.startsWith("application/") || mimeType.startsWith("text/")) {
        return "file";
    }
    return "other";
}


app.get("/", (req, res) => {
    res.send("Creddit Backend is running");
});

app.get("/api/test", (req, res) => {
    res.json({
        success: true,
        message: "Hello from Creddit"
    });
});

app.post("/api/auth/login", async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                success: false,
                message: "Please fill all fields"
            });
        }

        const user = await User.findOne({
            email: email.trim().toLowerCase()
        }).select("+passwordHash");

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        const isPasswordCorrect = await bcrypt.compare(
            password,
            user.passwordHash
        );

        if (!isPasswordCorrect) {
            return res.status(401).json({
                success: false,
                message: "Invalid email or password"
            });
        }

        // Create a new session with a 60-minute inactivity timeout.
        const expiresAt = new Date(Date.now() + 60 * 60 * 1000);

        const session = await Session.create({
            userId: user._id,
            lastActivityAt: new Date(),
            expiresAt
        });

        // Generate a token linked to this specific session.
        const token = jwt.sign(
            {
                userId: user._id.toString(),
                sessionId: session._id.toString()
            },
            process.env.JWT_SECRET
        );

        return res.status(200).json({
            success: true,
            message: "Login successful",
            token,
            user: {
               id: user._id,
                username: user.username,
                email: user.email,
                avatar: user.avatar,
            }
        });

    } catch (error) {
        console.error("Login error:", error);

        return res.status(500).json({
            success: false,
            message: "Server error during login"
        });
    }
});

// Get the currently authenticated user's information used mainly for when user opens webpage to check if he has a valid session or no
app.get("/api/auth/me", Auth, async (req, res) => {
    try {
        const user = await User.findById(req.userId).select(
            "username email avatar bio"
        );

        if (!user) {
            return res.status(401).json({
                success: false,
                message: "User not found. Please log in again."
            });
        }

        return res.status(200).json({
            success: true,
            user: {
                id: user._id,
                username: user.username,
                email: user.email,
                avatar: user.avatar,
                bio: user.bio
            }
        });

    } catch (error) {
        console.error("Get current user error:", error);

        return res.status(500).json({
            success: false,
            message: "Server error while retrieving user information"
        });
    }
});


app.put("/api/auth/me", Auth, Upload.single("avatar"), async (req, res) => {
    try {
        const user = await User.findById(req.userId);

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        const username = req.body.username.trim();
        const email = req.body.email.trim().toLowerCase();
        const bio = req.body.bio || "";

        // Check if another user already uses this username or email
        const existingUser = await User.findOne({
            _id: { $ne: req.userId },
            $or: [
                { username },
                { email }
            ]
        });

        if (existingUser) {
            if (existingUser.username === username) {
                return res.status(409).json({
                    success: false,
                    message: "Username already exists"
                });
            }

            return res.status(409).json({
                success: false,
                message: "Email already exists"
            });
        }

        // Update profile information
        user.username = username;
        user.email = email;
        user.bio = bio.trim();

        // Update avatar only if a new image was uploaded
        if (req.file) {
            user.avatar = `/uploads/${req.file.filename}`;
        }

        await user.save();

        return res.status(200).json({
            success: true,
            message: "Profile updated successfully",
            user: {
                id: user._id,
                username: user.username,
                email: user.email,
                bio: user.bio,
                avatar: user.avatar
            }
        });

    } catch (error) {
        console.error("Profile update error:", error);

        if (error.code === 11000) {
            return res.status(409).json({
                success: false,
                message: "Username or email already exists"
            });
        }

        return res.status(500).json({
            success: false,
            message: "Server error while updating profile"
        });
    }
});




app.post("/api/auth/register", async (req, res) => {
    try {
        const { username, email, password } = req.body;

        const cleanUsername = username.trim();
        const cleanEmail = email.trim().toLowerCase();

        // Check if username or email already exists
        const existingUser = await User.findOne({
            $or: [
                { username: cleanUsername },
                { email: cleanEmail }
            ]
        });

        if (existingUser) {
            if (existingUser.username === cleanUsername) {
                return res.status(409).json({
                    success: false,
                    message: "Username already exists"
                });
            }

            return res.status(409).json({
                success: false,
                message: "Email already exists"
            });
        }

        // Hash the password
        const passwordHash = await bcrypt.hash(password, 10);

        // Create the new user
        const user = await User.create({
            username: cleanUsername,
            email: cleanEmail,
            passwordHash
        });

        return res.status(201).json({
            success: true,
            message: "Registration successful",
            user: {
                id: user._id,
                username: user.username,
                email: user.email
            }
        });

    } catch (error) {
        console.error("Registration error:", error);

        // Handle duplicate entries
        if (error.code === 11000) {
            const field = Object.keys(error.keyPattern)[0];

            return res.status(409).json({
                success: false,
                message: `${field} already exists`
            });
        }

        return res.status(500).json({
            success: false,
            message: "Server error during registration"
        });
    }
});

app.post("/api/auth/logout", Auth, async (req, res) => {
    try {
        await Session.findByIdAndDelete(req.sessionId);

        return res.status(200).json({
            success: true,
            message: "Logout successful"
        });

    } catch (error) {
        console.error("Logout error:", error);

        return res.status(500).json({
            success: false,
            message: "Server error during logout"
        });
    }
});



app.post("/api/post/create", Auth, Upload.array("media", 20), async (req, res) => {
    try {
        const { title, content, community } = req.body;

        if (!title || !title.trim()) {
            return res.status(400).json({ message: "Title is required" });
        }

        const media = (req.files || []).map((file) => ({
            url: `/uploads/${file.filename}`,
            type: resolveMediaType(file.mimetype),
            mimeType: file.mimetype
        }));

        const post = new Post({
            title: title.trim(),
            content: content ? content.trim() : "",
            author: req.userId,
            community: community || null,
            media
        });

        await post.save();
        await post.populate("author", "username");
        if (post.community) {
            await post.populate("community", "name");
        }

        return res.status(201).json({
            message: "Post created successfully",
            post,
        });
    } catch (err) {
        if (err.name === "ValidationError" || err.name === "CastError") {
            return res.status(400).json({ message: err.message });
        }
        return res
            .status(500)
            .json({ message: "Failed to create post", error: err.message });
    }
})

await connectDB();
const PORT = process.env.PORT || 5000;

httpServer.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
