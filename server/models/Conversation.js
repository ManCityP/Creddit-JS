import mongoose from "mongoose";

const conversationSchema = new mongoose.Schema({
    participants: {
        type: [mongoose.Schema.Types.ObjectId],
        ref: "User",
        required: true,
        validate: {
            validator: function (participants) {
                return participants.length === 2 &&
                    participants[0].toString() !== participants[1].toString();
            },
            message: "A conversation must have two distinct users."
        }
    },
    pairKey: {
        type: String,
        required: true,
        unique: true
    }
}, {
    timestamps: true
});

const Conversation = mongoose.model("Conversation", conversationSchema);

export default Conversation;