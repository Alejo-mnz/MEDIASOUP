const mediasoup = require("mediasoup");

let worker;

/* CREATE WORKER */
async function createWorker() {
    worker = await mediasoup.createWorker({
        rtcMinPort: 2000,
        rtcMaxPort: 2020
    });

    console.log("Mediasoup Worker creado");

    return worker;
}

module.exports = {
    createWorker,
    get worker() {
        return worker;
    }
};
