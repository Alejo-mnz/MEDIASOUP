/* ROOMS */

const rooms = {};

/* CREATE OR GET ROOM */

function getRoom(roomId) {

    if (!rooms[roomId]) {

        rooms[roomId] = {

            id: roomId,

            participants: [],

            messages: [],

            screenSharingUser: null

        };

    }

    return rooms[roomId];

}

/* ADD PARTICIPANT */

function addParticipant(
    roomId,
    participant
) {

    const room =
        getRoom(roomId);

    room.participants.push(
        participant
    );

    return room;

}

/* REMOVE PARTICIPANT */

function removeParticipant(
    socketId
) {

    for (const roomId in rooms) {

        const room =
            rooms[roomId];

        room.participants =
            room.participants.filter(
                participant =>
                    participant.socketId !== socketId
            );

        /* REMOVE EMPTY ROOM */

        if (
            room.participants.length === 0
        ) {

            delete rooms[roomId];

        }

    }

}

/* GET PARTICIPANTS */

function getParticipants(
    roomId
) {

    const room =
        rooms[roomId];

    if (!room) return [];

    return room.participants;

}

/* EXPORTS */

module.exports = {

    rooms,

    getRoom,

    addParticipant,

    removeParticipant,

    getParticipants

};
