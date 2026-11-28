"use strict";

var logger = require("./logger");

// Stand-in for the mail service. Keeps what it "sent" in memory so tests and
// local runs can look at it.
var outbox = [];

async function send(template, participant, data) {
    outbox.push({ template: template, to: participant.email, data: data || {}, at: new Date() });
    if (outbox.length > 5000) outbox.shift();
    logger.debug("mail " + template + " participant=" + participant._id);
}

module.exports = { send: send, outbox: outbox };
