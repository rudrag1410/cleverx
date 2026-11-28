"use strict";

// Stand-in for the device-intelligence service we call before paying anyone.
// The real one is an HTTP call that takes 10-30 ms; this keeps the timing.
function sleep(ms) {
    return new Promise(function (resolve) {
        setTimeout(resolve, ms);
    });
}

async function check(participant) {
    await sleep(10 + Math.floor(Math.random() * 20));
    if (!participant || participant.status === "blocked") {
        return { ok: false, reason: "blocked" };
    }
    return { ok: true };
}

module.exports = { check: check };
