const {

    addParticipant,

    removeParticipant,

    getParticipants

} = require("../rooms/roomManager");

module.exports = (io, socket) => {

    console.log(
        `Usuario conectado: ${socket.id}`
    );

    /* CONNECTION SUCCESS */

    socket.emit(
        "connection-success",
        {
            socketId: socket.id
        }
    );

    /* JOIN ROOM */

    socket.on(
        "join-room",
        ({
            roomId,
            userName
        }) => {

            socket.join(roomId);

            addParticipant(
                roomId,
                {
                    socketId: socket.id,
                    userName,
                    micEnabled: false,
                    cameraEnabled: false
                }
            );

            const participants =
                getParticipants(roomId);

            /* SEND PARTICIPANTS */

            io.to(roomId).emit(
                "participants-update",
                participants
            );

            console.log(
                `${userName} joined room ${roomId}`
            );

        }
    );

    /* DISCONNECT */

    socket.on(
        "disconnect",
        () => {

            removeParticipant(
                socket.id
            );

            console.log(
                `Usuario desconectado: ${socket.id}`
            );

        }
    );

};
