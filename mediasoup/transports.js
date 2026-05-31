const { getRouter, rooms } = require("./rooms");

/* PEERS */
const peers = new Map();

/* CREATE TRANSPORT */
async function createTransport(roomId, socketId) {

    const router = await getRouter(roomId);

    const transport = await router.createWebRtcTransport({
        listenIps: [
            {
                ip: "0.0.0.0",
                announcedIp: "192.168.18.144"
            }
        ],
        enableUdp: true,
        enableTcp: true,
        preferUdp: true
    });

    if (!peers.has(socketId)) {
        peers.set(socketId, {
            producerTransport: null,
            consumerTransport: null,
            producers: [],
            consumers: [],
            roomId
        });
    }

    console.log("Transport creado:", transport.id);

    return {
        transport,
        params: {
            id: transport.id,
            iceParameters: transport.iceParameters,
            iceCandidates: transport.iceCandidates,
            dtlsParameters: transport.dtlsParameters
        }
    };
}

/* ADD TRANSPORTS */
function addProducerTransport(socketId, transport) {
    const peer = peers.get(socketId);
    if (!peer) return;

    peer.producerTransport = transport;
}

function addConsumerTransport(socketId, transport) {
    const peer = peers.get(socketId);
    if (!peer) return;

    peer.consumerTransport = transport;
}

/* CONNECT TRANSPORT */
async function connectTransport(socketId, dtlsParameters, consumer) {

    const peer = peers.get(socketId);
    if (!peer) throw new Error("Peer no encontrado");

    const transport = consumer
        ? peer.consumerTransport
        : peer.producerTransport;

    if (!transport) throw new Error("Transport no encontrado");

    await transport.connect({ dtlsParameters });

    console.log("Transport conectado");
}

/* PRODUCE */
async function produce(
    socketId,
    kind,
    rtpParameters,
    appData = {}
) {

    const peer = peers.get(socketId);
    if (!peer || !peer.producerTransport) {
        throw new Error("Producer transport no encontrado");
    }

const producer = await peer.producerTransport.produce({
    kind,
    rtpParameters,
    appData
});
    peer.producers.push(producer);

    console.log("Producer creado:", producer.id);

    return producer;
}

/* CONSUME */
async function consume(socketId, producerId, rtpCapabilities) {

    const peer = peers.get(socketId);
    if (!peer || !peer.consumerTransport) {
        throw new Error("Consumer transport no encontrado");
    }

    const room = rooms.get(peer.roomId);
    if (!room) throw new Error("Room no encontrada");

    const router = room.router;

    if (!router.canConsume({
        producerId,
        rtpCapabilities
    })) {
        throw new Error("No se puede consumir");
    }

    const consumer = await peer.consumerTransport.consume({
        producerId,
        rtpCapabilities,
        paused: false
    });

    peer.consumers.push(consumer);

    console.log("Consumer creado:", consumer.id);

    return {
        id: consumer.id,
        producerId,
        kind: consumer.kind,
        rtpParameters: consumer.rtpParameters
    };
}

/* REMOVE PEER */
function removePeer(socketId) {

    const peer = peers.get(socketId);
    if (!peer) return;

    peer.producers.forEach(p => p.close());
    peer.consumers.forEach(c => c.close());

    if (peer.producerTransport) peer.producerTransport.close();
    if (peer.consumerTransport) peer.consumerTransport.close();

    peers.delete(socketId);

    console.log("Peer removido:", socketId);
}

// Agregar en mediasoup/transports.js antes de "module.exports"
function resumeConsumer(socketId, consumerId) {
    const peer = peers.get(socketId);
    if (!peer) return;
    const consumer = peer.consumers.find(c => c.id === consumerId);
    if (consumer) {
        consumer.resume();
        console.log("[MEDIASOUP] Consumer despertado y fluyendo en hardware:", consumerId);
    }
}

module.exports = {
    createTransport,
    addProducerTransport,
    addConsumerTransport,
    connectTransport,
    produce,
    consume,
    removePeer,
    resumeConsumer
};
