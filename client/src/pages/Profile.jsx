
import "./Profile.css";

import { useState, useEffect } from "react";
import {
    getCurrentUser,
    updateCurrentUser,
    SERVER_URL
} from "../api/api";

const USERNAME_REGEX = /^[a-zA-Z0-9_]{3,20}$/;
const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

function Profile() {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [isEditing, setIsEditing] = useState(false);

    const [formData, setFormData] = useState({
        username: "",
        email: "",
        bio: ""
    });

    const [avatarFile, setAvatarFile] = useState(null);
    const [avatarPreview, setAvatarPreview] = useState("");

    const [errors, setErrors] = useState({});

    useEffect(() => {
        async function fetchProfile() {
            try {
                const currentUser = await getCurrentUser();

                if (currentUser) {
                    setUser(currentUser);

                    setFormData({
                        username: currentUser.username,
                        email: currentUser.email,
                        bio: currentUser.bio || ""
                    });
                }
            } catch (error) {
                console.error("Failed to load profile:", error);
            } finally {
                setLoading(false);
            }
        }

        fetchProfile();
    }, []);

    function handleChange(event) {
        const { name, value } = event.target;

        setFormData((previousData) => ({
            ...previousData,
            [name]: value
        }));

        setErrors((previousErrors) => ({
            ...previousErrors,
            [name]: ""
        }));
    }

    function handleAvatarChange(event) {
        const file = event.target.files[0];

        if (!file) return;

        if (!file.type.startsWith("image/")) {
            setErrors((previousErrors) => ({
                ...previousErrors,
                avatar: "Please select a valid image."
            }));
            return;
        }

        setAvatarFile(file);
        setErrors((previousErrors) => ({
            ...previousErrors,
            avatar: ""
        }));

        const reader = new FileReader();

        reader.onloadend = () => {
            setAvatarPreview(reader.result);
        };

        reader.readAsDataURL(file);
    }

    function handleEdit() {
        setIsEditing(true);
        setErrors({});
    }

    function handleCancel() {
        setFormData({
            username: user.username,
            email: user.email,
            bio: user.bio || ""
        });

        setAvatarFile(null);
        setAvatarPreview("");
        setErrors({});
        setIsEditing(false);
    }

    function validateForm() {
        const newErrors = {};

        const username = formData.username.trim();
        const email = formData.email.trim();

        if (!username) {
            newErrors.username = "Username is required.";
        } else if (!USERNAME_REGEX.test(username)) {
            newErrors.username =
                "Username must be 3-20 characters and contain only letters, numbers, and underscores.";
        }

        if (!email) {
            newErrors.email = "Email is required.";
        } else if (!EMAIL_REGEX.test(email)) {
            newErrors.email = "Please enter a valid email address.";
        }

        setErrors(newErrors);

        return Object.keys(newErrors).length === 0;
    }

    async function handleSave() {
        if (!validateForm()) return;

        const data = new FormData();

        data.append("username", formData.username.trim());
        data.append("email", formData.email.trim());
        data.append("bio", formData.bio.trim());

        if (avatarFile) {
            data.append("avatar", avatarFile);
        }

        try {
            setSaving(true);

            const updatedUser = await updateCurrentUser(data);

            setUser(updatedUser);

            setFormData({
                username: updatedUser.username,
                email: updatedUser.email,
                bio: updatedUser.bio || ""
            });

            setAvatarFile(null);
            setAvatarPreview("");
            setErrors({});
            setIsEditing(false);

            // Notify the Navbar that the user information changed.
            window.dispatchEvent(new Event("userUpdated"));

        } catch (error) {
            if (error.status === 409) {
                if (error.message.toLowerCase().includes("username")) {
                    setErrors({
                        username: error.message
                    });
                } else if (error.message.toLowerCase().includes("email")) {
                    setErrors({
                        email: error.message
                    });
                } else {
                    setErrors({
                        general: error.message
                    });
                }
            } else {
                setErrors({
                    general: error.message || "Failed to update profile."
                });
            }
        } finally {
            setSaving(false);
        }
    }

    if (loading) {
        return <p>Loading profile...</p>;
    }

    if (!user) {
        return <p>Unable to load profile.</p>;
    }

    const initial = user.username
        ? user.username.charAt(0).toUpperCase()
        : "";

    const avatarSource = avatarPreview ||
        (user.avatar
            ? user.avatar.startsWith("http")
                ? user.avatar
                : `${SERVER_URL}${user.avatar}`
            : "");

    return (
        <div className="profile-page">
            <div className="profile-card">

                <div className="profile-header">
                    {avatarSource ? (
                        <img
                            src={avatarSource}
                            alt="Profile avatar"
                            className="profile-avatar"
                        />
                    ) : (
                        <div className="profile-avatar">
                            {initial}
                        </div>
                    )}

                    {isEditing && (
                        <>
                            <label className="change-avatar-btn">
                                Change photo
                                <input
                                    type="file"
                                    accept="image/*"
                                    onChange={handleAvatarChange}
                                    hidden
                                />
                            </label>

                            {errors.avatar && (
                                <p className="profile-error">
                                    {errors.avatar}
                                </p>
                            )}
                        </>
                    )}

                    <h1>{user.username}</h1>
                    <p>Member profile</p>
                </div>

                <div className="profile-details">

                    <div className="profile-field">
                        <h3>Username</h3>

                        {isEditing ? (
                            <>
                                <input
                                    type="text"
                                    name="username"
                                    value={formData.username}
                                    onChange={handleChange}
                                />

                                {errors.username && (
                                    <p className="profile-error">
                                        {errors.username}
                                    </p>
                                )}
                            </>
                        ) : (
                            <p>{user.username}</p>
                        )}
                    </div>

                    <div className="profile-field">
                        <h3>Email</h3>

                        {isEditing ? (
                            <>
                                <input
                                    type="email"
                                    name="email"
                                    value={formData.email}
                                    onChange={handleChange}
                                />

                                {errors.email && (
                                    <p className="profile-error">
                                        {errors.email}
                                    </p>
                                )}
                            </>
                        ) : (
                            <p>{user.email}</p>
                        )}
                    </div>

                    <div className="profile-field">
                        <h3>Bio</h3>

                        {isEditing ? (
                            <textarea
                                name="bio"
                                value={formData.bio}
                                onChange={handleChange}
                                placeholder="Tell us about yourself..."
                            />
                        ) : (
                            <p className="profile-bio">{user.bio || "Tell us about yourself..."}</p>
                        )}
                    </div>

                </div>

                {errors.general && (
                    <p className="profile-error">
                        {errors.general}
                    </p>
                )}

                {isEditing ? (
                    <div className="profile-actions">
                        <button
                            className="profile-edit-btn"
                            onClick={handleSave}
                            disabled={saving}
                        >
                            {saving ? "Saving..." : "Save"}
                        </button>

                        <button
                            className="profile-cancel-btn"
                            onClick={handleCancel}
                            disabled={saving}
                        >
                            Cancel
                        </button>
                    </div>
                ) : (
                    <button
                        className="profile-edit-btn"
                        onClick={handleEdit}
                    >
                        Edit
                    </button>
                )}

            </div>
        </div>
    );
}

export default Profile;
