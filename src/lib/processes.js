"use strict";

// Shared business logic. Called from routes and from the cron in server.js.

var models = require("../models");
var pricing = require("./pricing");
var mailer = require("./mailer");
var logger = require("./logger");

var Study = models.Study;
var Response = models.Response;
var Participant = models.Participant;
var Researcher = models.Researcher;
var LedgerEntry = models.LedgerEntry;

// ---------------------------------------------------------------------------
// money
// ---------------------------------------------------------------------------

async function payParticipant(participantId, amountCents, response, study) {
    var participant = await Participant.findById(participantId);
    if (!participant) {
        logger.warn("payParticipant: participant missing " + participantId);
        return null;
    }
    participant.walletCents = participant.walletCents + amountCents;
    await participant.save();
    await LedgerEntry.create({
        participant: participant._id,
        kind: "payout",
        amountCents: amountCents,
        study: study._id,
        response: response._id,
        note: "Completed: " + study.title
    });
    logger.info("payout " + amountCents + " to " + participant.email + " wallet=" + participant.walletCents);
    return participant;
}

async function chargeResearcher(researcherId, amountCents, response, study) {
    var researcher = await Researcher.findById(researcherId);
    if (!researcher) {
        logger.warn("chargeResearcher: researcher missing " + researcherId);
        return null;
    }
    researcher.balanceCents = researcher.balanceCents - amountCents;
    await researcher.save();
    await LedgerEntry.create({
        researcher: researcher._id,
        kind: "charge",
        amountCents: -amountCents,
        study: study._id,
        response: response._id,
        note: "Completed response: " + study.title
    });
    return researcher;
}

// ---------------------------------------------------------------------------
// completion
// ---------------------------------------------------------------------------

// Marks the response completed, counts it against the quota, pays the
// participant and charges the researcher. The caller has already checked that
// the study is live and has room.
async function completeResponse(study, response, eventId) {
    var payout = study.incentiveCents;
    var charge = pricing.chargeFor(study.incentiveCents);

    response.status = "completed";
    response.completedAt = new Date();
    response.payoutCents = payout;
    response.chargeCents = charge;
    response.lastEventId = eventId || response.lastEventId;
    await response.save();

    study.completedCount = study.completedCount + 1;
    if (study.completedCount >= study.quota) {
        study.status = "closed";
        study.closedBy = "quota";
        study.closedAt = new Date();
    }
    await study.save();

    await payParticipant(response.participant, payout, response, study);
    await chargeResearcher(study.owner, charge, response, study);

    return {
        accepted: true,
        responseId: String(response._id),
        payoutCents: payout,
        studyStatus: study.status
    };
}

// ---------------------------------------------------------------------------
// cron
// ---------------------------------------------------------------------------

// Closes live studies whose closesAt has passed.
async function closeExpiredStudies(now) {
    now = now || new Date();
    var expired = await Study.find({ status: { $in: ["live", "paused"] }, closesAt: { $lte: now } });
    for (var i = 0; i < expired.length; i++) {
        var s = expired[i];
        s.status = "closed";
        s.closedBy = "expiry";
        s.closedAt = now;
        await s.save();
        logger.info("closed expired study " + s._id);
    }
    return expired.length;
}

// Nudges people who were invited more than 3 days ago and never started.
async function sendReminders(now) {
    now = now || new Date();
    var cutoff = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    var live = await Study.find({ status: "live" }).select("_id title surveyUrl");
    var sent = 0;
    for (var i = 0; i < live.length; i++) {
        var pending = await Response.find({ study: live[i]._id, status: "invited", invitedAt: { $lte: cutoff } })
            .limit(200)
            .populate("participant");
        for (var j = 0; j < pending.length; j++) {
            if (!pending[j].participant) continue;
            await mailer.send("reminder", pending[j].participant, { studyId: String(live[i]._id), title: live[i].title });
            sent++;
        }
    }
    return sent;
}

var CRONS = [
    { name: "closeExpiredStudies", everyMs: 5 * 60 * 1000, run: closeExpiredStudies },
    { name: "sendReminders", everyMs: 60 * 60 * 1000, run: sendReminders }
];

function startCrons() {
    return CRONS.map(function (c) {
        var t = setInterval(function () {
            c.run().catch(function (e) {
                logger.error("cron " + c.name + " failed", e && e.stack);
            });
        }, c.everyMs);
        if (t.unref) t.unref();
        return t;
    });
}

module.exports = {
    payParticipant: payParticipant,
    chargeResearcher: chargeResearcher,
    completeResponse: completeResponse,
    closeExpiredStudies: closeExpiredStudies,
    sendReminders: sendReminders,
    startCrons: startCrons
};
