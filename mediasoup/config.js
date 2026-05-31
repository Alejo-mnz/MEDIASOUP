module.exports = {

    mediasoup: {

        worker: {

            rtcMinPort: 40000,

            rtcMaxPort: 40100,

            logLevel: "warn",

            logTags: [
                "info",
                "ice",
                "dtls",
                "rtp",
                "srtp",
                "rtcp"
            ]

        },

        router: {

            mediaCodecs: [

                {
                    kind: "audio",
                    mimeType: "audio/opus",
                    clockRate: 48000,
                    channels: 2
                },

                {
                    kind: "video",
                    mimeType: "video/VP8",
                    clockRate: 90000,
                    parameters: {
                        "x-google-start-bitrate": 1000
                    }
                }

            ]

        },

        webRtcTransport: {

            listenIps: [
                {
                    ip: "0.0.0.0",
                    announcedIp: "192.168.56.4"
                }
            ],

            enableUdp: true,

            enableTcp: true,

            preferUdp: true

        }

    }

};
