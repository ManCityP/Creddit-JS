// Compare messages chronologically.
export const compareMessages = (a, b) =>
    new Date(a.createdAt) - new Date(b.createdAt)
    || a._id.localeCompare(b._id);


// Merge messages without duplicates.
export function mergeMessages(previous, incoming) {

    const byId = new Map(
        previous.map(message => [message._id, message])
    );

    for (const message of incoming) {

        const old = byId.get(message._id);

        byId.set(message._id, {
            ...old,
            ...message,
            isRead: Boolean(old?.isRead || message.isRead)
        });
    }

    return [...byId.values()].sort(compareMessages);
}


// Apply a read receipt to the affected messages.
export function applyReceipt(messages, receipt) {

    const boundary = {
        _id: receipt.throughMessageId,
        createdAt: receipt.throughCreatedAt
    };

    return messages.map(message =>
        message.sender !== receipt.readerId &&
        compareMessages(message, boundary) <= 0

            ? { ...message, isRead: true }

            : message
    );
}