const workerModule = require("./worker");

const rooms = new Map();

/* CREATE ROOM */
async function createRoom(roomId) {

    if (rooms.has(roomId)) {
        return rooms.get(roomId);
    }

    const worker = workerModule.worker;

    if (!worker) {
        throw new Error("Worker no inicializado. Llama createWorker() primero.");
    }

    const mediaCodecs = [
        {
            kind: "audio",
            mimeType: "audio/opus",
            clockRate: 48000,
            channels: 2
        },
        {
            kind: "video",
            mimeType: "video/VP8",
            clockRate: 90000
        }
    ];

    const router = await worker.createRouter({
        mediaCodecs
    });

    rooms.set(roomId, { router });

    console.log("ROOM CREADA:", roomId);

    return router;
}

/* GET ROUTER */
async function getRouter(roomId) {

    if (!rooms.has(roomId)) {
        await createRoom(roomId);
    }

    return rooms.get(roomId).router;
}

/* RTP CAPABILITIES */
async function getRouterRtpCapabilities(roomId) {

    const router = await getRouter(roomId);

    if (!router) {
        throw new Error("Router no disponible");
    }

    return router.rtpCapabilities;
}

module.exports = {
    rooms,
    createRoom,
    getRouter,
    getRouterRtpCapabilities
};
