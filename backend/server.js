const {
    createTransport,
    connectTransport,
    produce,
    consume,
    addConsumerTransport,
    addProducerTransport,
    removePeer,
    resumeConsumer
} = require("./mediasoup/transports");

const {
    getRouterRtpCapabilities
} = require("./mediasoup/rooms");

const {
    createWorker
} = require("./mediasoup/worker");

const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const cors = require("cors");

const app = express();
app.use(cors());

const server = http.createServer(app);
const io = new Server(server, {
    cors: { origin: "*" }
});

const PORT = 3000;

const rooms = {};

function getUsersWithStatuses(room) {
    return room.users.map(user => ({
        ...user,
        status: room.statuses[user.id] || "neutral"
    }));
}

function ensureRoom(roomId) {
    if (!rooms[roomId]) {
        rooms[roomId] = {
            users: [],
            producers: [],
            messages: [],
            statuses: {}
        };

        console.log(`ROOM CREADA EN BD TEMPORAL: ${roomId}`);
    }

    return rooms[roomId];
}

function cleanupSocketFromRoom(socket) {
    const { roomId, id } = socket;

    if (!roomId || !rooms[roomId]) return;

    const room = rooms[roomId];
    const userProducers = room.producers.filter(p => p.userId === id);

    userProducers.forEach(p => {
        socket.to(roomId).emit("producer-closed", {
            producerId: p.producerId,
            userId: id,
            kind: p.kind,
            mediaTag: p.mediaTag
        });
    });

    room.producers = room.producers.filter(p => p.userId !== id);
    room.users = room.users.filter(u => u.id !== id);
    delete room.statuses[id];

    io.to(roomId).emit("update-user-list", getUsersWithStatuses(room));

    console.log(`[SERVER] sala ${roomId} usuarios restantes: ${room.users.length}`);
}

io.on("connection", (socket) => {
    console.log("Usuario conectado:", socket.id);

    socket.emit("connection-success", {
        socketId: socket.id
    });

    socket.on("join-room", ({ roomId, userName, micEnabled = false }) => {
        try {
            console.log(`User [${userName}] se unió a la sala [${roomId}]`);

            socket.join(roomId);

            const room = ensureRoom(roomId);
            const userExists = room.users.some(u => u.id === socket.id);

            if (!userExists) {
                room.users.push({
                    id: socket.id,
                    name: userName,
                    micEnabled: Boolean(micEnabled)
                });
            }

            if (!room.statuses[socket.id]) {
                room.statuses[socket.id] = "neutral";
            }

            socket.roomId = roomId;
            socket.userName = userName;

            io.to(roomId).emit("update-user-list", getUsersWithStatuses(room));
            socket.emit("chat-history", room.messages);
        } catch (e) {
            console.error("Error join-room:", e.message);
        }
    });

    socket.on("leave-room", () => {
        try {
            cleanupSocketFromRoom(socket);
            removePeer(socket.id);

            if (socket.roomId) {
                socket.leave(socket.roomId);
            }

            socket.roomId = null;
            socket.userName = null;
        } catch (e) {
            console.error("Error leave-room:", e.message);
        }
    });

    socket.on("chat-message", ({ roomId, userName, text }, callback) => {
        try {
            const targetRoomId = roomId || socket.roomId;
            const cleanText = String(text || "").trim();

            if (!targetRoomId || !cleanText) {
                callback?.({ error: "Mensaje inválido" });
                return;
            }

            const room = ensureRoom(targetRoomId);

            const message = {
                id: `${Date.now()}-${socket.id}`,
                roomId: targetRoomId,
                userId: socket.id,
                userName: userName || socket.userName || "Usuario",
                text: cleanText,
                createdAt: new Date().toISOString()
            };

            room.messages.push(message);

            io.to(targetRoomId).emit("chat-message", message);

            callback?.({ ok: true, message });
        } catch (e) {
            console.error("Error chat-message:", e.message);
            callback?.({ error: e.message });
        }
    });

    socket.on("get-chat-history", ({ roomId }, callback) => {
        const targetRoomId = roomId || socket.roomId;
        callback?.(rooms[targetRoomId]?.messages || []);
    });

    socket.on("participation-status", ({ roomId, status }, callback) => {
        try {
            const targetRoomId = roomId || socket.roomId;

            if (!targetRoomId || !rooms[targetRoomId]) {
                callback?.({ error: "Sala no encontrada" });
                return;
            }

            const allowedStatuses = ["neutral", "green", "yellow", "red"];

            if (!allowedStatuses.includes(status)) {
                callback?.({ error: "Estado inválido" });
                return;
            }

            rooms[targetRoomId].statuses[socket.id] = status;

            io.to(targetRoomId).emit("participation-status-update", {
                userId: socket.id,
                status
            });

            io.to(targetRoomId).emit(
                "update-user-list",
                getUsersWithStatuses(rooms[targetRoomId])
            );

            callback?.({ ok: true });
        } catch (e) {
            console.error("Error participation-status:", e.message);
            callback?.({ error: e.message });
        }
    });

    socket.on("mic-status", ({ roomId, micEnabled }) => {
        const targetRoomId = roomId || socket.roomId;

        if (!targetRoomId || !rooms[targetRoomId]) return;

        const room = rooms[targetRoomId];
        const user = room.users.find(u => u.id === socket.id);

        if (user) {
            user.micEnabled = Boolean(micEnabled);
        }

        io.to(targetRoomId).emit("mic-status-update", {
            userId: socket.id,
            micEnabled: Boolean(micEnabled)
        });

        io.to(targetRoomId).emit(
            "update-user-list",
            getUsersWithStatuses(room)
        );
    });

    socket.on("get-rtp-capabilities", async ({ roomId }, callback) => {
        try {
            const rtpCapabilities = await getRouterRtpCapabilities(roomId);
            callback({ rtpCapabilities });
        } catch (e) {
            callback({ error: e.message });
        }
    });

    socket.on("create-transport", async (data, callback) => {
        try {
            const result = await createTransport(data.roomId, socket.id);

            if (data.consumer) {
                addConsumerTransport(socket.id, result.transport);
            } else {
                addProducerTransport(socket.id, result.transport);
            }

            callback(result.params);
        } catch (e) {
            callback({ error: e.message });
        }
    });

    socket.on("connect-transport", async (data, callback) => {
        try {
            await connectTransport(socket.id, data.dtlsParameters, data.consumer);
            callback({ connected: true });
        } catch (e) {
            callback({ error: e.message });
        }
    });

    socket.on("produce", async (data, callback) => {
        try {
            const producer = await produce(
                socket.id,
                data.kind,
                data.rtpParameters,
                data.appData
            );

            callback({ id: producer.id });

            if (socket.roomId && rooms[socket.roomId]) {
                const mediaTag = data.appData?.mediaTag || data.kind;
                const paused = Boolean(data.appData?.paused);

                rooms[socket.roomId].producers.push({
                    producerId: producer.id,
                    userId: socket.id,
                    kind: data.kind,
                    mediaTag,
                    paused
                });

                socket.to(socket.roomId).emit("new-producer", {
                    producerId: producer.id,
                    userId: socket.id,
                    kind: data.kind,
                    mediaTag,
                    paused
                });

                console.log(
                    `Producer registrado [${producer.id}] (${data.kind}/${mediaTag}) paused=${paused} en la sala ${socket.roomId}`
                );
            }
        } catch (e) {
            callback({ error: e.message });
        }
    });

    socket.on("close-producer", ({ producerId }) => {
        if (socket.roomId && rooms[socket.roomId]) {
            const room = rooms[socket.roomId];

            const closedProducer = room.producers.find(
                p => p.producerId === producerId
            );

            room.producers = room.producers.filter(
                p => p.producerId !== producerId
            );

            console.log(`Producer removido voluntariamente [${producerId}] de la sala ${socket.roomId}`);

            socket.to(socket.roomId).emit("producer-closed", {
                producerId,
                userId: socket.id,
                kind: closedProducer?.kind,
                mediaTag: closedProducer?.mediaTag || "video"
            });
        }
    });

    socket.on("pause-producer", ({ producerId }) => {
        if (socket.roomId && rooms[socket.roomId]) {
            const producerInfo = rooms[socket.roomId].producers.find(
                p => p.producerId === producerId
            );

            if (producerInfo) {
                producerInfo.paused = true;
            }

            console.log(`Producer pausado [${producerId}] en la sala ${socket.roomId}`);

            socket.to(socket.roomId).emit("producer-paused", {
                producerId,
                userId: socket.id,
                mediaTag: producerInfo?.mediaTag
            });
        }
    });

    socket.on("resume-producer", ({ producerId }) => {
        if (socket.roomId && rooms[socket.roomId]) {
            const producerInfo = rooms[socket.roomId].producers.find(
                p => p.producerId === producerId
            );

            if (producerInfo) {
                producerInfo.paused = false;
            }

            console.log(`Producer reanudado [${producerId}] en la sala ${socket.roomId}`);

            socket.to(socket.roomId).emit("producer-resumed", {
                producerId,
                userId: socket.id,
                mediaTag: producerInfo?.mediaTag
            });
        }
    });

    socket.on("get-producers", (data, callback) => {
        try {
            const roomId = data?.roomId || socket.roomId;

            console.log(`[GET-PRODUCERS] Petición sala: [${roomId}] socket: ${socket.id}`);

            if (!roomId) {
                console.warn(`[GET-PRODUCERS] roomId indefinido en socket ${socket.id}`);
                return callback([]);
            }

            if (rooms[roomId]?.producers) {
                const existing = rooms[roomId].producers.filter(
                    p => p.userId !== socket.id
                );

                console.log(`[GET-PRODUCERS] enviando ${existing.length} streams previos`);

                return callback(existing);
            }

            return callback([]);
        } catch (e) {
            console.error("Error get-producers:", e.message);
            callback([]);
        }
    });

    socket.on("consume", async (data, callback) => {
        try {
            const consumer = await consume(
                socket.id,
                data.producerId,
                data.rtpCapabilities
            );

            callback(consumer);
        } catch (e) {
            callback({ error: e.message });
        }
    });

    socket.on("resume-consumer", async ({ consumerId }, callback) => {
        try {
            console.log(`Reanudando consumer: ${consumerId}`);

            await resumeConsumer(socket.id, consumerId);

            callback?.({ resumed: true });
        } catch (e) {
            console.error("Error resume-consumer:", e.message);
            callback?.({ error: e.message });
        }
    });

    socket.on("disconnect", () => {
        console.log(`[SERVER] desconexión socket: ${socket.id}`);

        try {
            removePeer(socket.id);
        } catch (err) {
            console.error("Error removePeer:", err.message);
        }

        try {
            cleanupSocketFromRoom(socket);
        } catch (err) {
            console.error("Error cleanup room:", err.message);
        }
    });
});

(async () => {
    await createWorker();

    server.listen(PORT, () => {
        console.log(`Servidor corriendo en puerto ${PORT}`);
    });
})();
