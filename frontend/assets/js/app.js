const mediasoupClient = window.mediasoupClient?.default
    ? window.mediasoupClient.default
    : window.mediasoupClient;

/* MEDIASOUP */

let device;

let producerTransport;
let consumerTransport;

let videoProducer;
let audioProducer;

let screenProducer = null;

let isScreenSharing = false;

/* USER DATA */

const ROOM_ID =
    localStorage.getItem("roomId") ||
    "meet-room-1";

const USER_NAME =
    localStorage.getItem("userName") ||
    "Usuario";

/* SOCKET */

const socket = io(
    "http://192.168.18.144:3000",
    {
        transports: ["websocket"],
        reconnection: true
    }
);

/* ELEMENTS */

const videoGrid =
    document.getElementById("videoGrid");

const participantsCount =
    document.getElementById("participantsCount");

const micButton =
    document.getElementById("micButton");

const cameraButton =
    document.getElementById("cameraButton");

const screenButton =
    document.getElementById("screenButton");

const leaveButton =
    document.getElementById("leaveButton");

/* SIDEBAR */

const sidebar =
    document.getElementById("sidebar");

const chatToggle =
    document.getElementById("chatToggle");

const participantsToggle =
    document.getElementById("participantsToggle");

const closeSidebar =
    document.getElementById("closeSidebar");

const sidebarTitle =
    document.getElementById("sidebarTitle");

const chatPanel =
    document.getElementById("chatPanel");

const participantsPanel =
    document.getElementById("participantsPanel");

/* CHAT */

const messagesContainer =
    document.getElementById("messages");

const messageInput =
    document.getElementById("messageInput");

const sendMessageButton =
    document.getElementById("sendMessage");

/* PARTICIPANTS */

const participantsList =
    document.getElementById("participantsList");

const statusPicker = document.getElementById("statusPicker");
let myParticipationStatus = "neutral";

function applyParticipationStatus(userId, status = "neutral") {
    const normalized = status || "neutral";
    const peer = participants.find(p => p.id === userId);

    document.querySelectorAll(".participant-card").forEach(card => {
        const cardUserId = card.dataset.userId;
        const nameEl = card.querySelector(".participant-name");

        const matchesById = cardUserId && cardUserId === userId;
        const matchesByName =
            peer &&
            nameEl &&
            nameEl.textContent.trim().includes(peer.name);

        if (matchesById || matchesByName) {
            card.dataset.status = normalized;
        }
    });

    if (userId === socket.id) {
        const localCard = document.getElementById("localParticipantCard");
        if (localCard) {
            localCard.dataset.status = normalized;
            localCard.dataset.userId = socket.id;
        }
    }
}

function updateStatusPicker(status) {
    document.querySelectorAll(".status-dot-btn").forEach(btn => {
        btn.classList.toggle("selected", btn.dataset.status === status);
    });
}

function setMicIndicatorState(button, enabled) {
    if (!button) return;

    button.classList.toggle("muted", !enabled);

    button.innerHTML = enabled
        ? `<i class="fa-solid fa-microphone"></i>`
        : `<i class="fa-solid fa-microphone-slash"></i>`;
}

function applyRemoteMicStatus(userId, enabled) {
    document.querySelectorAll(".participant-card").forEach(card => {
        if (card.dataset.userId !== userId) return;

        const mic = card.querySelector(".mic-btn");
        setMicIndicatorState(mic, enabled);
    });
}


function escapeHTML(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function renderChatMessage(message) {
    if (!messagesContainer || !message) return;

    const time = new Date(message.createdAt || Date.now())
        .toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit"
        });

    const messageElement = document.createElement("div");
    messageElement.classList.add("message");

    messageElement.innerHTML = `
        <div class="message-header">
            <span class="message-user">${escapeHTML(message.userName || "Usuario")}</span>
            <span class="message-time">${time}</span>
        </div>
        <div class="message-text">${escapeHTML(message.text || "")}</div>
    `;

    messagesContainer.appendChild(messageElement);
    messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

/* STATES */

let participants = [];
let consumers = [];

let localStream = null;
let cameraStream = null;
let screenStream = null;
let pendingProducers = [];

let screenSharing = false;
let joinedRoom = false;

let micEnabled =
    JSON.parse(
        localStorage.getItem("micEnabled")
    ) || false;

let cameraEnabled =
    JSON.parse(
        localStorage.getItem("cameraEnabled")
    ) || false;

/* SOCKET CONNECT */

socket.on(
    "connect",
    () => {

        console.log(
            "Socket conectado:",
            socket.id
        );

        socket.emit(
            "join-room",
            {
                roomId: ROOM_ID,
                userName: USER_NAME,
                micEnabled
            }
        );

        joinedRoom = true;
    }
);

//ACTUALIZAR LISTA Y CONTADOR DE PARTICIPANTES EN LA UI

socket.on("update-user-list", (users) => {
    console.log("Lista actualizada recibida desde el servidor:", users);

    participants = users;

    // Actualizar el contador de la cabecera
    const countText = document.getElementById("participantsCount");
    if (countText) {
        countText.innerText = `${users.length} participante${users.length !== 1 ? 's' : ''}`;
    }

    // Limpiar y re-dibujar la lista en el panel lateral
    const listContainer = document.getElementById("participantsList");
    if (listContainer) {
        listContainer.innerHTML = "";
        users.forEach(user => {
            const userRow = document.createElement("div");
            userRow.className = "participant-item";

            const displayName =
                user.id === socket.id
                    ? `${user.name} (Tú)`
                    : user.name;

            userRow.innerHTML = `
        <div style="display: flex; align-items: center; gap: 10px; padding: 10px 0;">
            <span class="participant-status-dot ${user.status || "neutral"}"></span>
            <i class="fa-solid fa-user" style="color: var(--text-color, #fff);"></i>
            <span>${displayName}</span>
        </div>
    `;

            listContainer.appendChild(userRow);
        });

        users.forEach(user => {
            applyParticipationStatus(user.id, user.status || "neutral");
            applyRemoteMicStatus(user.id, Boolean(user.micEnabled));

            if (user.id === socket.id) {
                myParticipationStatus = user.status || "neutral";
                updateStatusPicker(myParticipationStatus);
            }
        });
    }

    // LIMPIEZA RADICAL DE TARJETAS REMOTAS HUÉRFANAS O CLONES
    const activeCards = document.querySelectorAll('[id^="remote-"]');

    activeCards.forEach(card => {
        const cardProducerId = card.id.replace('remote-', '');

        const isParticipantAlive = users.some(u => card.innerHTML.includes(u.name));

        if (!isParticipantAlive) {
            console.log(`[LIMPIEZA DOM] Destruyendo tarjeta fantasma: ${card.id}`);
            card.remove();
        }
    });

    // NUEVA SINCRONIZACIÓN FORZADA
    if (users.length > 1 && consumerTransport) {
        console.log(`[SYNC] ${users.length} usuarios detectados. Forzando sincronización de producers...`);

        setTimeout(() => {
            socket.emit("get-producers", { roomId: ROOM_ID }, (existingProducers) => {
                console.log(`[SYNC] Producers recibidos del servidor:`, existingProducers || []);

                if (existingProducers && existingProducers.length > 0) {
                    existingProducers.forEach(p => {
                        if (p.userId !== socket.id) {
                            const yaExiste = document.getElementById(`remote-${p.producerId}`);
                            if (!yaExiste) {
                                console.log(`[SYNC] Consumiendo producer faltante: ${p.producerId} del usuario ${p.userId}`);
                                consumeStream(p.producerId, p.userId, p.mediaTag, p.paused);
                            }
                        }
                    });
                }
            });
        }, 800); // Espera un poco para que el otro usuario termine de crear su producer
    }
});

socket.on("participation-status-update", ({ userId, status }) => {
    const participant = participants.find(p => p.id === userId);

    if (participant) {
        participant.status = status;
    }

    applyParticipationStatus(userId, status);
});

socket.on("mic-status-update", ({ userId, micEnabled }) => {
    const participant = participants.find(p => p.id === userId);

    if (participant) {
        participant.micEnabled = micEnabled;
    }

    applyRemoteMicStatus(userId, Boolean(micEnabled));
});

if (statusPicker) {
    statusPicker.addEventListener("click", (event) => {
        const button = event.target.closest(".status-dot-btn");
        if (!button) return;

        const status = button.dataset.status;

        myParticipationStatus = status;
        updateStatusPicker(status);
        applyParticipationStatus(socket.id, status);

        socket.emit("participation-status", {
            roomId: ROOM_ID,
            status
        });
    });
}

/* SOCKET DISCONNECT */

socket.on(
    "disconnect",
    () => {

        console.log(
            "Socket desconectado"
        );

        joinedRoom = false;

    }
);

socket.on("chat-history", (messages = []) => {
    if (!messagesContainer) return;

    messagesContainer.innerHTML = "";

    messages.forEach(renderChatMessage);
});

socket.on("chat-message", (message) => {
    renderChatMessage(message);
});

/* PARTICIPANTS */

socket.on(
    "participants-update",
    (serverParticipants) => {

        console.log("participants-update RAW:", serverParticipants);

        let parsed = serverParticipants;

        if (Array.isArray(serverParticipants)) {
            parsed = serverParticipants;
        }

        else if (serverParticipants?.participants) {
            parsed = serverParticipants.participants;
        }

        else if (serverParticipants?.data) {
            parsed = serverParticipants.data;
        }

        else {
            parsed = [];
        }

        participants = parsed;

        console.log("participants PARSED:", participants);

        participantsCount.innerHTML =
            `${participants.length} participantes`;

        renderParticipantsSidebar();
    }
);

socket.on("producer-closed", ({ producerId, userId, mediaTag }) => {

    console.log(
        "[SOCKET] Producer cerrado:",
        producerId,
        mediaTag
    );

    // SCREEN SHARE

    if (mediaTag === "screen") {

        console.log(
            "[SCREEN] Screen share finalizado"
        );

        // Limpiar video principal
        const screenVideo =
            document.getElementById("screenVideo");

        if (screenVideo) {

            screenVideo.pause();

            screenVideo.srcObject = null;
        }

        setTimeout(() => {
            removeScreenShareLayout();
        }, 300);

        return;
    }

    // VIDEO NORMAL

    const cardElem =
        document.getElementById(
            `remote-${producerId}`
        );

    if (!cardElem) return;

    const video =
        cardElem.querySelector("video");

    const avatar =
        cardElem.querySelector(
            `#avatar-${producerId}`
        );

    const cameraStatus =
        cardElem.querySelector(
            `#status-${producerId}`
        );

    // Ocultar video
    if (video) {

        video.pause();

        video.srcObject = null;

        video.style.display = "none";
    }

    // Mostrar avatar
    if (avatar) {

        avatar.style.display = "flex";
    }

    // Actualizar estado
    if (cameraStatus) {

        cameraStatus.innerHTML =
            "Cámara apagada";
    }

});

// CREATE LOCAL CARD 

function renderLocalParticipant() {

    videoGrid.innerHTML = `

        <div
        class="participant-card"
        id="localParticipantCard"
        data-status="${myParticipationStatus}"
        >

            <div class="video-wrapper">

                <div
                    class="avatar"
                    id="avatar"
                >

                    ${USER_NAME.charAt(0).toUpperCase()}

                </div>

                <video
                    id="localVideo"
                    class="video-mirror"
                    autoplay
                    muted
                    playsinline
                    style="display:none;"
                ></video>

            </div>

            <span
                class="camera-status"
                id="cameraStatus"
            >

                Cámara apagada

            </span>

            <div class="card-footer">

                <div class="participant-info">

                    <span class="participant-name">

                        ${USER_NAME}

                    </span>

                    <span class="you-badge">

                        Tú

                    </span>

                </div>

                <button
                    class="mic-btn muted"
                    id="sideMicIndicator"
                >

                    <i class="
                        fa-solid
                        fa-microphone-slash
                    "></i>

                </button>

            </div>

        </div>

    `;

    updateCameraUI();
    updateMicUI();

}

/* MEDIA */

async function createMediaStream() {

    try {

        cameraStream =
            await navigator.mediaDevices.getUserMedia({

                video: true,
                audio: true

            });

        localStream = cameraStream;

        cameraStream
            .getAudioTracks()
            .forEach(track => {

                track.enabled =
                    micEnabled;

            });

        cameraStream
            .getVideoTracks()
            .forEach(track => {

                track.enabled =
                    cameraEnabled;

            });

        updateCameraUI();
        updateMicUI();

    }

    catch (error) {

        console.error(
            "Media error:",
            error
        );

    }

}

console.log("mediasoupClient global:", mediasoupClient);

/* LOAD DEVICE */

async function loadDevice() {

    try {

        const data =
            await new Promise(resolve => {

                socket.emit(
                    "get-rtp-capabilities",
                    {
                        roomId: ROOM_ID
                    },
                    resolve
                );

            });

        const DeviceClass =
            window.mediasoupClient?.Device ||
            window.mediasoupClient?.default?.Device ||
            mediasoupClient?.Device;

        device = new DeviceClass();

        const rtpCapabilities = data.rtpCapabilities;

        if (rtpCapabilities && rtpCapabilities.headerExtensions) {
            console.log("Aplicando filtro de seguridad WebRTC a las extensiones...");

            rtpCapabilities.headerExtensions = rtpCapabilities.headerExtensions.filter(ext => {
                // Si la extensión no tiene ID, la descartamos de entrada
                if (ext.id === undefined || ext.id === null) return false;

                // Eliminamos específicamente la extensión de orientación de video que causa la colisión
                if (ext.uri === "urn:3gpp:video-orientation") {
                    console.warn("Removiendo de forma segura: urn:3gpp:video-orientation para evitar pánico en SDP");
                    return false;
                }

                return true;
            });

            console.log("Extensiones RTP optimizadas:", rtpCapabilities.headerExtensions);
        }

        // Cargar el device con las capabilities filtradas
        await device.load({
            routerRtpCapabilities: rtpCapabilities
        });

        console.log(
            "Device cargado"
        );

    }

    catch (error) {

        console.error(
            "Device error:",
            error
        );

    }

}

/* CREATE SEND TRANSPORT */

async function createSendTransport() {

    const data =
        await new Promise(resolve => {

            socket.emit(
                "create-transport",
                {
                    roomId: ROOM_ID,
                    consumer: false
                },
                resolve
            );

        });

    console.log("SEND TRANSPORT:", data);

    // AQUÍ VA EL PRIMER CHECK
    if (!device) {
        console.error("Device no inicializado aún");
        return;
    }

    // AQUÍ VA EL SEGUNDO CHECK
    if (!data?.id) {
        console.error("Transport data inválido:", data);
        return;
    }

    producerTransport =
        device.createSendTransport(data);

    producerTransport.on(
        "connect",
        async ({ dtlsParameters }, callback, errback) => {

            try {

                await new Promise(resolve => {

                    socket.emit(
                        "connect-transport",
                        {
                            dtlsParameters,
                            consumer: false
                        },
                        resolve
                    );

                });

                callback();

            } catch (error) {
                errback(error);
            }

        }
    );

    producerTransport.on(
        "produce",
        async ({ kind, rtpParameters, appData }, callback, errback) => {

            try {

                const produceData =
                    await new Promise(resolve => {

                        socket.emit(
                            "produce",
                            {
                                kind,
                                rtpParameters,
                                appData
                            },
                            resolve
                        );

                    });

                callback({ id: produceData.id });

            } catch (error) {
                errback(error);
            }

        }
    );
}

/* PRODUCE MEDIA */

async function produceMedia() {
    if (!cameraStream || !producerTransport) return;

    const videoTrack = cameraStream.getVideoTracks()[0];
    const audioTrack = cameraStream.getAudioTracks()[0];

    if (videoTrack) {
        if (videoProducer) videoProducer.close();

        videoProducer = await producerTransport.produce({
            track: videoTrack,
            appData: {
                mediaTag: "video",
                paused: !cameraEnabled
            }
        });

        // PAUSA INICIAL SI LA CÁMARA ESTÁ APAGADA AL ENTRAR
        if (!cameraEnabled) {
            console.log("Pausando producer de video al iniciar (cámara apagada por defecto)");
            await new Promise(resolve => setTimeout(resolve, 400)); // pequeño delay para estabilidad
            await videoProducer.pause();
            socket.emit("pause-producer", { producerId: videoProducer.id });
        }
    }

    if (audioTrack) {
        if (audioProducer) audioProducer.close();
        audioProducer = await producerTransport.produce({ track: audioTrack });
    }

    console.log("Media propia enviada con éxito.");
}

/* CREATE RECEIVE TRANSPORT */

async function createReceiveTransport() {
    try {

        // DEVICE CHECK

        if (!device) {
            console.warn("Device no listo aún. Cancelando transporte de recepción.");
            return;
        }

        // REQUEST TRANSPORT

        const data = await new Promise(resolve => {
            socket.emit(
                "create-transport",
                {
                    roomId: ROOM_ID,
                    consumer: true
                },
                resolve
            );
        });

        if (!data || data.error) {
            console.error("RECV transport error:", data?.error);
            return;
        }

        console.log("RECV TRANSPORT:", data);

        // CREATE TRANSPORT (MEDIASOUP-CLIENT)

        consumerTransport = device.createRecvTransport(data);

        //CONNECT EVENT

        consumerTransport.on(
            "connect",
            async ({ dtlsParameters }, callback, errback) => {
                try {
                    await new Promise(resolve => {
                        socket.emit(
                            "connect-transport",
                            {
                                dtlsParameters,
                                consumer: true
                            },
                            resolve
                        );
                    });

                    callback();
                } catch (error) {
                    errback(error);
                }
            }
        );

        console.log("Consumer transport READY (Estructura base)");

        // Convertimos el emit con callback en una Promesa para obligar a JavaScript
        // a esperar a que el servidor responda de manera síncrona y ordenada.
        const existingProducers = await new Promise(resolve => {
            socket.emit("get-producers", { roomId: ROOM_ID }, resolve);
        });

        console.log("Producers viejos en la sala recibidos de forma síncrona:", existingProducers);

        if (existingProducers && existingProducers.length > 0) {
            // CRUCIAL: Usamos un bucle for...of clásico en lugar de forEach.
            // Esto asegura que cada stream se consuma uno por uno, respetando el await.
            for (const p of existingProducers) {
                if (p.userId !== socket.id) {
                    console.log(`[RECV] Consumiendo stream previo de forma secuencial: ${p.producerId}`);
                    await consumeStream(p.producerId, p.userId, p.mediaTag, p.paused);
                }
            }
        }

        // PROCESS PENDING PRODUCERS (ALERTAS EN TIEMPO REAL PARALELAS)

        if (Array.isArray(pendingProducers) && pendingProducers.length > 0) {
            console.log(`[COLA] Procesando ${pendingProducers.length} productores acumulados en tiempo real...`);
            for (const item of pendingProducers) {
                if (item && typeof item === "object" && item.producerId) {
                    await consumeStream(item.producerId, item.userId, item.mediaTag, item.paused);
                } else if (typeof item === "string") {
                    // Respaldo por si quedaba algún string residual
                    await consumeStream(item, null);
                }
            }
        }

        // Vaciamos la cola de forma segura
        pendingProducers = [];

        // Forzar re-sincronización si hay usuarios pero no producers visibles
        setTimeout(() => {
            if (participants.length > 1 && document.querySelectorAll('[id^="remote-"]').length === 0) {
                console.log("[SYNC] Forzando re-sincronización de producers...");
                socket.emit("get-producers", { roomId: ROOM_ID }, (producers) => {
                    if (producers && producers.length > 0) {
                        producers.forEach(p => {
                            if (p.userId !== socket.id) {
                                consumeStream(p.producerId, p.userId, p.mediaTag, p.paused);
                            }
                        });
                    }
                });
            }
        }, 1500);
        console.log("[TRANSPORT] Todo el historial y flujos de la sala sincronizados.");

    } catch (err) {
        console.error("createReceiveTransport error:", err);
    }
}

/* NEW PRODUCER */
socket.on("new-producer", async ({ producerId, userId, kind, mediaTag = "video", paused = false }) => {
    console.log(`[NEW-PRODUCER] → ${kind}/${mediaTag} | ${producerId} | User: ${userId}`);

    if (document.getElementById(`remote-${producerId}`) && mediaTag !== "screen") {
        return;
    }

    if (!consumerTransport) {
        pendingProducers.push({ producerId, userId, mediaTag, paused });
        return;
    }

    try {
        await consumeStream(producerId, userId, mediaTag, paused);
    } catch (e) {
        console.error("Error en new-producer:", e);
    }
});

socket.on("producer-paused", ({ producerId }) => {
    console.log(`[PAUSED] Forzando avatar para ${producerId}`);
    const card = document.getElementById(`remote-${producerId}`);
    if (!card) return;

    const video = card.querySelector("video");
    const avatar = card.querySelector(`#avatar-${producerId}`);
    const status = card.querySelector(`#status-${producerId}`);

    if (video) video.style.display = "none";
    if (avatar) avatar.style.display = "flex";
    if (status) status.textContent = "Cámara apagada";
});

socket.on("producer-resumed", ({ producerId }) => {
    const card = document.getElementById(`remote-${producerId}`);
    if (!card) return;

    const video = card.querySelector("video");
    const avatar = card.querySelector(`#avatar-${producerId}`);
    const status = card.querySelector(`#status-${producerId}`);

    if (video) video.style.display = "block";
    if (avatar) avatar.style.display = "none";
    if (status) status.textContent = "Cámara encendida";
});

/* CONSUME STREAM (RECIBIR AUDIO/VIDEO DE OTROS PARTICIPANTES) */
async function consumeStream(producerId, userId = null, mediaTag = "video", paused = false) {
    try {
        if (!consumerTransport) {
            console.warn("ConsumerTransport no listo");
            return;
        }

        const consumerData = await new Promise((resolve) => {
            socket.emit("consume", {
                roomId: ROOM_ID,
                producerId: producerId,
                rtpCapabilities: device.rtpCapabilities
            }, resolve);
        });

        if (!consumerData || consumerData.error) {
            console.error("Error en consume:", consumerData?.error);
            return;
        }

        const consumer = await consumerTransport.consume({
            id: consumerData.id,
            producerId: consumerData.producerId,
            kind: consumerData.kind,
            rtpParameters: consumerData.rtpParameters
        });

        consumers.push(consumer);

        const { track } = consumer;
        const stream = new MediaStream([track]);

        if (mediaTag === "screen") {
            console.log("[SCREEN SHARE] Recibido en vivo");
            createRemoteVideo(stream, producerId, userId, "screen");
        } else if (consumer.kind === "video") {
            createRemoteVideo(stream, producerId, userId, "video", paused);
        } else if (consumer.kind === "audio") {
            const audioElem = document.createElement("audio");
            audioElem.srcObject = stream;
            audioElem.autoplay = true;
            document.body.appendChild(audioElem);
        }

        socket.emit("resume-consumer", {
            roomId: ROOM_ID,
            consumerId: consumer.id
        });

    } catch (error) {
        console.error("Error en consumeStream:", error);
    }
}

// CORRECCIÓN: Añadimos 'userId' como tercer parámetro para asociar el video con el nombre real
function createRemoteVideo(
    stream,
    producerId,
    userId = null,
    mediaTag = "video",
    paused = false
) {


    //SCREEN SHARE

    if (mediaTag === "screen") {
        console.log("[SCREEN SHARE] Renderizando pantalla principal");
        screenSharing = true;
        renderScreenShareLayout();

        requestAnimationFrame(() => {
            const screenVideo = document.getElementById("screenVideo");
            if (screenVideo) {
                screenVideo.srcObject = stream;
                screenVideo.setAttribute("data-screen", "true");
                screenVideo.autoplay = true;
                screenVideo.playsInline = true;
                screenVideo.play().catch(console.error);
            }
        });
        return;
    }

    // VIDEO NORMAL (CÁMARA)

    const cardId = `remote-${producerId}`;
    let card = document.getElementById(cardId);

    if (card) {
        const existingVideo = card.querySelector("video");
        if (existingVideo) existingVideo.srcObject = stream;
        return;
    }

    const peer = participants.find(p => p.id === userId) || {};
    const name = peer.name || "Participante";
    const inicial = name.charAt(0).toUpperCase();

    card = document.createElement("div");
    card.className = "participant-card";
    card.id = cardId;
    card.dataset.userId = userId || "";
    card.dataset.status = peer.status || "neutral";

    card.innerHTML = `
        <div class="video-wrapper">
            <!-- Avatar visible por defecto -->
            <div class="avatar" id="avatar-${producerId}" style="display: flex;">
                ${inicial}
            </div>
            <!-- Video oculto inicialmente -->
            <video
                autoplay
                playsinline
                muted
                style="display: none;"
            ></video>
        </div>

        <span class="camera-status" id="status-${producerId}">Cámara apagada</span>

        <div class="card-footer">
            <div class="participant-info">
                <span class="participant-name">${name}</span>
            </div>
            <button class="mic-btn ${peer.micEnabled ? "" : "muted"}" id="mic-${producerId}">
                <i class="fa-solid ${peer.micEnabled ? "fa-microphone" : "fa-microphone-slash"}"></i>
            </button>
        </div>
    `;

    // Insertar en el grid o sidebar según corresponda
    const sideParticipants = document.querySelector(".side-participants");
    if (screenSharing && sideParticipants) {
        sideParticipants.appendChild(card);
    } else {
        document.getElementById("videoGrid").appendChild(card);
    }

    const video = card.querySelector("video");
    const avatar = card.querySelector(`#avatar-${producerId}`);
    const statusEl = card.querySelector(`#status-${producerId}`);

    video.srcObject = stream;

    const updateState = () => {
        if (paused) {
            video.style.display = "none";
            avatar.style.display = "flex";
            statusEl.textContent = "Cámara apagada";
            return;
        }
        const track = stream.getVideoTracks()[0];
        const hasRealVideo = track && track.enabled && video.videoWidth > 100;

        if (hasRealVideo) {
            video.style.display = "block";
            avatar.style.display = "none";
            statusEl.textContent = "Cámara encendida";
        } else {
            video.style.display = "none";
            avatar.style.display = "flex";
            statusEl.textContent = "Cámara apagada";
        }
    };

    // Eventos
    video.onloadedmetadata = updateState;
    video.onresize = updateState;
    video.onplay = updateState;

    // Forzar avatar al inicio
    setTimeout(updateState, 100);
    setTimeout(updateState, 500);
    setTimeout(updateState, 1200);
    setTimeout(updateState, 2500);

    applyParticipationStatus(userId, peer.status || "neutral");

    console.log(`[CREATE VIDEO] Tarjeta creada para ${name} (${producerId})`);
}

function createScreenSharePreview(stream) {

    // Evitar duplicado
    const old =
        document.getElementById("local-screen-share");

    if (old) {
        old.remove();
    }

    const card =
        document.createElement("div");

    card.className =
        "participant-card screen-share-card";

    card.id =
        "local-screen-share";

    card.innerHTML = `
        <div class="video-wrapper">

            <video
                autoplay
                playsinline
                muted
                style="
                    width:100%;
                    height:100%;
                    object-fit:contain;
                    background:black;
                    display:block;
                "
            ></video>

        </div>

        <span class="camera-status">
            Compartiendo pantalla
        </span>

        <div class="card-footer">

            <div class="participant-info">
                <span class="participant-name">
                    ${USER_NAME} (Pantalla)
                </span>
            </div>

        </div>
    `;

    document
        .getElementById("videoGrid")
        .appendChild(card);

    const video =
        card.querySelector("video");

    video.srcObject = stream;
}

/* CAMERA UI */

function updateCameraUI() {
    const video = document.getElementById("localVideo");
    const avatar = document.getElementById("avatar");
    const cameraStatus = document.getElementById("cameraStatus");

    if (!video || !avatar) return;

    if (cameraEnabled) {
        // Si el stream de la cámara no está asignado al elemento de video actual, lo asignamos
        if (video.srcObject !== cameraStream) {
            video.srcObject = cameraStream;
        }

        video.style.display = "block";
        avatar.style.display = "none";

        if (cameraStatus) {
            cameraStatus.innerHTML = "Cámara encendida";
        }

        // Evita duplicaciones extrañas de audio local en tu propia reproducción
        video.muted = true;
    }
    else {
        if (video.srcObject) {
            video.srcObject = null;
        }

        video.style.display = "none";
        avatar.style.display = "flex";

        if (cameraStatus) {
            cameraStatus.innerHTML = "Cámara apagada";
        }
    }

    // Actualiza el estado visual del botón físico de la cámara
    if (cameraButton) {
        cameraButton.classList.toggle("active-control", cameraEnabled);
    }
}

/* MIC UI */

function updateMicUI() {

    const micIndicator =
        document.getElementById("micIndicator")
        || document.getElementById("sideMicIndicator")
        || document.querySelector(".mic-btn");

    if (!micIndicator) return;

    /* SIEMPRE controlar el stream REAL */

    const audioStream =
        cameraStream || localStream;

    if (audioStream) {

        audioStream
            .getAudioTracks()
            .forEach(track => {

                track.enabled =
                    micEnabled;

            });

    }

    if (micEnabled) {

        micIndicator.classList.remove(
            "muted"
        );

        micIndicator.innerHTML = `

            <i class="
                fa-solid
                fa-microphone
            "></i>

        `;

    }

    else {

        micIndicator.classList.add(
            "muted"
        );

        micIndicator.innerHTML = `

            <i class="
                fa-solid
                fa-microphone-slash
            "></i>

        `;

    }

    micButton.classList.toggle(
        "active-control",
        micEnabled
    );

}

/* CAMERA TOGGLE - CORREGIDO */
cameraButton.addEventListener("click", async () => {
    if (!cameraStream || !videoProducer) return;

    cameraEnabled = !cameraEnabled;

    // Cambiar el track local
    cameraStream.getVideoTracks().forEach(track => {
        track.enabled = cameraEnabled;
    });

    localStorage.setItem("cameraEnabled", JSON.stringify(cameraEnabled));

    // PAUSAR / REANUDAR EL PRODUCER DE MEDIASOUP
    try {
        if (cameraEnabled) {
            await videoProducer.resume();
            socket.emit("resume-producer", { producerId: videoProducer.id });
            console.log("Producer reanudado");
        } else {
            await videoProducer.pause();
            socket.emit("pause-producer", { producerId: videoProducer.id });
            console.log("Producer pausado");
        }
    } catch (err) {
        console.error("Error al pausar/resumir producer:", err);
    }

    updateCameraUI();
});

/* MIC TOGGLE */

micButton.addEventListener(
    "click",
    () => {

        const audioStream =
            cameraStream || localStream;

        if (!audioStream) return;

        micEnabled =
            !micEnabled;

        audioStream
            .getAudioTracks()
            .forEach(track => {

                track.enabled =
                    micEnabled;

            });

        localStorage.setItem(
            "micEnabled",
            JSON.stringify(
                micEnabled
            )
        );

        updateMicUI();

        socket.emit("mic-status", {
            roomId: ROOM_ID,
            micEnabled
        });

    }
);

/* CHAT */

chatToggle.addEventListener(
    "click",
    () => {

        sidebar.classList.add(
            "open"
        );

        sidebarTitle.innerHTML =
            "Chat";

        chatPanel.style.display =
            "flex";

        participantsPanel.style.display =
            "none";

    }
);

participantsToggle.addEventListener(
    "click",
    () => {

        sidebar.classList.add(
            "open"
        );

        sidebarTitle.innerHTML =
            "Participantes";

        participantsPanel.style.display =
            "block";

        chatPanel.style.display =
            "none";

    }
);

closeSidebar.addEventListener(
    "click",
    () => {

        sidebar.classList.remove(
            "open"
        );

    }
);

/* SEND MESSAGE */

sendMessageButton.addEventListener(
    "click",
    sendMessage
);

messageInput.addEventListener(
    "keypress",
    (event) => {

        if (event.key === "Enter") {

            sendMessage();

        }

    }
);

function sendMessage() {
    const text = messageInput.value.trim();

    if (!text) return;

    socket.emit(
        "chat-message",
        {
            roomId: ROOM_ID,
            userName: USER_NAME,
            text
        },
        (response) => {
            if (response?.error) {
                console.error("Error enviando mensaje:", response.error);
            }
        }
    );

    messageInput.value = "";
}

/* PARTICIPANTS SIDEBAR */

function renderParticipantsSidebar() {


}

/* SCREEN SHARE */

screenButton.addEventListener(
    "click",
    async () => {

        try {

            /* DETENER SHARE */

            if (isScreenSharing) {

                if (screenProducer) {

                    socket.emit(
                        "close-producer",
                        {
                            producerId:
                                screenProducer.id
                        }
                    );

                    screenProducer.close();

                    const localPreview =
                        document.getElementById(
                            "local-screen-share"
                        );

                    if (localPreview) {
                        localPreview.remove();
                    }

                    screenProducer = null;
                }

                isScreenSharing = false;
                screenSharing = false;
                screenStream = null;

                screenButton.classList.remove("active-control");
                removeScreenShareLayout();

                console.log("Screen share detenido");

                return;
            }

            /* CAPTURAR PANTALLA */

            const stream =
                await navigator.mediaDevices.getDisplayMedia({

                    video: true,

                    audio: false

                });

            const track =
                stream.getVideoTracks()[0];

            /* CREAR PRODUCER */

            screenProducer =
                await producerTransport.produce({

                    track,

                    appData: {

                        mediaTag: "screen"

                    }

                });

            console.log(
                "Screen share iniciado"
            );

            isScreenSharing = true;
            screenSharing = true;
            screenStream = stream;

            renderScreenShareLayout();

            const screenVideo = document.getElementById("screenVideo");
            if (screenVideo) {
                screenVideo.srcObject = stream;
                screenVideo.muted = true;
                screenVideo.play().catch(console.error);
            }

            screenButton.classList.add("active-control");

            /* SI CIERRA SHARE DESDE EL NAVEGADOR */

            track.onended = () => {

                if (screenProducer) {

                    socket.emit(
                        "close-producer",
                        {
                            producerId:
                                screenProducer.id
                        }
                    );

                    screenProducer.close();

                    const localPreview =
                        document.getElementById(
                            "local-screen-share"
                        );

                    if (localPreview) {
                        localPreview.remove();
                    }

                    screenProducer = null;
                }

                isScreenSharing = false;
                screenSharing = false;
                screenStream = null;

                screenButton.classList.remove("active-control");
                removeScreenShareLayout();

                console.log(
                    "Share detenido por navegador"
                );

            };

        }

        catch (error) {

            console.error(
                "Error screen share:",
                error
            );

        }

    }
);

async function startScreenShare() {
    try {
        screenStream = await navigator.mediaDevices.getDisplayMedia({
            video: true
        });

        screenSharing = true;
        updateMicUI();

        screenButton.classList.add("active-control");

        // Renderizar el layout grande primero
        renderScreenShareLayout();

        // Asignar el stream a la pantalla grande
        const screenVideo = document.getElementById("screenVideo");
        if (screenVideo) {
            screenVideo.srcObject = screenStream;
            screenVideo.autoplay = true;
            screenVideo.playsInline = true;
            screenVideo.muted = true; // Evitar eco
        }

        const screenTrack = screenStream.getVideoTracks()[0];
        if (screenTrack) {
            screenTrack.onended = () => {
                stopScreenShare();
            };
        }

        console.log("Screen Share iniciado correctamente");

    } catch (error) {
        console.error("Error al compartir pantalla:", error);
        screenSharing = false;
        screenButton.classList.remove("active-control");
    }
}

function stopScreenShare() {
    console.log("[SCREENSHARE] Deteniendo la pantalla compartida y restaurando cuadrícula...");

    // 1. Quitamos la clase estructural del 70%/30% para volver al grid normal
    const videoGrid = document.getElementById("videoGrid");
    if (videoGrid) {
        videoGrid.classList.remove("screen-sharing-active");
    }

    // 2. Apagamos físicamente el hardware/captura del stream de pantalla
    if (screenStream) {
        screenStream.getTracks().forEach(track => {
            try { track.stop(); } catch (e) { console.warn("Error apagando track de pantalla:", e); }
        });
    }

    screenStream = null;
    screenSharing = false;

    // 3. Sincronizamos estados de los controles locales
    updateMicUI();
    updateCameraUI();

    if (screenButton) {
        screenButton.classList.remove("active-control");
    }

    // 4. Limpieza total de la estructura híbrida para evitar elementos huérfanos
    videoGrid.innerHTML = "";

    // 5. Re-renderizamos tu tarjeta local
    renderLocalParticipant();


    //RE-RENDERIZADO REMOTO SEGURO CON ASOCIACIÓN DE USERID
    consumers.forEach(consumer => {
        // Ignoramos el audio (ya que no lleva tarjeta visual)
        if (consumer.kind !== "video") return;

        const stream = new MediaStream();
        stream.addTrack(consumer.track);

        // ESTRATEGIA: Buscamos en el array global de participantes si alguien coincide 
        // con este producerId para rescatar su userId real (socket.id) antes de pintar la tarjeta.
        const peer = participants.find(p => p.id === consumer.producerId || p.producerId === consumer.producerId);
        const associatedUserId = peer ? peer.id : null;

        console.log(`[UI RESTORE] Re-inyectando video remoto. Producer: ${consumer.producerId} -> Usuario asociado: ${associatedUserId}`);

        // Inyectamos la tarjeta en el grid base respetando el nombre real
        createRemoteVideo(
            stream,
            consumer.producerId,
            associatedUserId
        );

        // MITIGACIÓN DE NAVEGADOR: Forzamos el play preventivo del video remoto clonado
        const tarjetaRecreada = document.getElementById(`remote-${consumer.producerId}`);
        if (tarjetaRecreada) {
            const videoElement = tarjetaRecreada.querySelector("video");
            if (videoElement) {
                videoElement.play().catch(err =>
                    console.warn(`[UI] Auto-play mitigado al restaurar producer: ${consumer.producerId}`, err)
                );
            }
        }
    });

    console.log("[SCREENSHARE] Cuadrícula original normalizada con éxito.");
}

function removeScreenShareLayout() {

    console.log("[SCREEN] Eliminando layout de pantalla compartida");

    const videoGrid =
        document.getElementById("videoGrid");

    if (!videoGrid) return;

    // Quitar modo screen share
    videoGrid.classList.remove(
        "screen-sharing-active"
    );

    // Eliminar contenedor principal
    const mainScreen =
        document.querySelector(
            ".main-screen-container"
        );

    if (mainScreen) {
        mainScreen.remove();
    }

    // Recuperar contenedor lateral
    const sideParticipants =
        document.querySelector(
            ".side-participants"
        );

    if (sideParticipants) {

        // Mover tarjetas de vuelta
        const cards =
            sideParticipants.querySelectorAll(
                ".participant-card"
            );

        cards.forEach(card => {
            videoGrid.appendChild(card);
        });

        sideParticipants.remove();
    }

    // LIMPIAR VIDEO NEGRO FANTASMA
    const screenVideo =
        document.getElementById(
            "screenVideo"
        );

    if (screenVideo) {

        try {

            screenVideo.pause();

            screenVideo.srcObject = null;

        } catch (e) {

            console.warn(
                "Error limpiando screenVideo:",
                e
            );
        }

        screenVideo.remove();
    }

    screenSharing = false;

    console.log(
        "[SCREEN] Layout restaurado correctamente"
    );
}

/* SCREEN SHARE LAYOUT */

function renderScreenShareLayout() {
    console.log("[SCREEN SHARE] Activando layout GRANDE...");

    const videoGrid = document.getElementById("videoGrid");
    if (!videoGrid) return;

    const currentScreenVideo = document.getElementById("screenVideo");
    const currentScreenStream = currentScreenVideo?.srcObject || null;

    const cards = Array.from(videoGrid.querySelectorAll(".participant-card"))
        .filter(card => card.id !== "local-screen-share");

    const mainContainer = document.createElement("div");
    mainContainer.className = "main-screen-container";

    const screenVideo = document.createElement("video");
    screenVideo.id = "screenVideo";
    screenVideo.className = "main-screen-video";
    screenVideo.autoplay = true;
    screenVideo.playsInline = true;
    screenVideo.muted = true;
    screenVideo.setAttribute("data-screen", "true");

    if (currentScreenStream) {
        screenVideo.srcObject = currentScreenStream;
    }

    mainContainer.appendChild(screenVideo);

    const sidePanel = document.createElement("div");
    sidePanel.className = "side-participants";

    videoGrid.classList.add("screen-sharing-active");
    videoGrid.innerHTML = "";

    videoGrid.appendChild(mainContainer);
    videoGrid.appendChild(sidePanel);

    cards.forEach(card => {
        sidePanel.appendChild(card);
    });

    screenSharing = true;

    console.log("[SCREEN SHARE] Layout grande activado");
}

/* LEAVE BUTTON */

leaveButton.addEventListener(
    "click",
    leaveMeeting
);

async function leaveMeeting(event) {

    if (event) {
        event.preventDefault();
    }

    try {

        leaveButton.disabled = true;

        // NOTIFICAR SALIDA
        if (socket.connected) {

            socket.emit(
                "leave-room",
                {
                    roomId: ROOM_ID,
                    userName: USER_NAME
                }
            );

        }

        // STOP MEDIA STREAMS
        if (localStream) {

            localStream.getTracks().forEach(track => {
                try { track.stop(); } catch (e) { }
            });

        }

        if (screenStream) {

            screenStream.getTracks().forEach(track => {
                try { track.stop(); } catch (e) { }
            });

        }

        //CLEAN MEDIASOUP (IMPORTANTE)
        try {

            if (videoProducer) videoProducer.close();
            if (audioProducer) audioProducer.close();

            if (producerTransport) producerTransport.close();
            if (consumerTransport) consumerTransport.close();

            consumers.forEach(c => {
                try { c.close(); } catch (e) { }
            });

            consumers = [];

            videoProducer = null;
            audioProducer = null;
            producerTransport = null;
            consumerTransport = null;
            device = null;

        } catch (e) {
            console.warn("Mediasoup cleanup error:", e);
        }

        //SOCKET CLEANUP
        try {

            socket.removeAllListeners();

            if (socket.connected) {
                socket.disconnect();
            }

        } catch (e) {
            console.warn("Socket cleanup error:", e);
        }


        // LOCAL STORAGE CLEANUP
        localStorage.removeItem("micEnabled");
        localStorage.removeItem("cameraEnabled");
        localStorage.removeItem("roomId");
        localStorage.removeItem("userName");

        sessionStorage.clear();

        //REDIRECT
        setTimeout(() => {
            window.location.replace("index.html");
        }, 150);

    }

    catch (error) {

        console.error("Leave error:", error);

        window.location.replace("index.html");
    }
}

window.addEventListener(
    "load",
    async () => {

        try {

            renderLocalParticipant();

            await createMediaStream();

            await loadDevice();

            await createSendTransport();

            // PRODUCIR PRIMERO
            await produceMedia();

            // DESPUÉS RECIBIR
            await createReceiveTransport();

            console.log(
                "[INIT] Todo el ecosistema WebRTC se ha inicializado correctamente."
            );

        }

        catch (e) {

            console.error(
                "INIT ERROR:",
                e
            );

        }

    }
);