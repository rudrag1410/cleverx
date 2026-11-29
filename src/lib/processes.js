"use strict";

// Shared business logic. Called from routes and from the cron in server.js.

var mongoose = require("mongoose");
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
//
// Balances move with $inc inside the caller's transaction, never with a
// read-modify-save: four copies of the service write to the same documents.
// ---------------------------------------------------------------------------

async function payParticipant(participantId, amountCents, response, study, session) {
    var participant = await Participant.findOneAndUpdate({ _id: participantId }, { $inc: { walletCents: amountCents } }, { new: true, session: session });
    if (!participant) throw new Error("payParticipant: participant missing " + participantId);
    await LedgerEntry.create(
        [{ participant: participant._id, kind: "payout", amountCents: amountCents, study: study._id, response: response._id, note: "Completed: " + study.title }],
        { session: session }
    );
    return participant;
}

async function chargeResearcher(researcherId, amountCents, response, study, session) {
    var researcher = await Researcher.findOneAndUpdate({ _id: researcherId }, { $inc: { balanceCents: -amountCents } }, { new: true, session: session });
    if (!researcher) throw new Error("chargeResearcher: researcher missing " + researcherId);
    await LedgerEntry.create(
        [{ researcher: researcher._id, kind: "charge", amountCents: -amountCents, study: study._id, response: response._id, note: "Completed response: " + study.title }],
        { session: session }
    );
    return researcher;
}

// ---------------------------------------------------------------------------
// completion
// ---------------------------------------------------------------------------

// Thrown inside a transaction to roll it back and answer with `result`.
function Refusal(result) {
    this.result = result;
}

// Marks the response completed, counts it against the quota, pays the
// participant and charges the researcher, all in one transaction.
//
// Every write is conditional on the state it changes (the response is not yet
// completed, the study is live and has room), so concurrent calls for the same
// response or study conflict and MongoDB retries the loser, which then sees
// the winner's result. A retried survey-tool event therefore pays once, and a
// study never goes over its quota.
async function completeResponse(study, response, eventId) {
    var payout = study.incentiveCents;
    var charge = pricing.chargeFor(study.incentiveCents);
    var session = await mongoose.startSession();
    try {
        var result;
        await session.withTransaction(async function () {
            result = await completeInSession(study._id, response._id, payout, charge, eventId, session);
        });
        return result;
    } catch (e) {
        if (e instanceof Refusal) return e.result;
        throw e;
    } finally {
        await session.endSession();
    }
}

async function completeInSession(studyId, responseId, payout, charge, eventId, session) {
    var now = new Date();
    var set = { status: "completed", completedAt: now, payoutCents: payout, chargeCents: charge };
    if (eventId) set.lastEventId = eventId;
    var response = await Response.findOneAndUpdate({ _id: responseId, status: { $in: ["invited", "started"] } }, { $set: set }, { new: true, session: session });
    if (!response) {
        var current = await Response.findById(responseId).session(session);
        if (current && current.status === "completed") return { accepted: true, duplicate: true, responseId: String(responseId) };
        var reasons = { screened_out: "screenedout", rejected: "rejected" };
        return { accepted: false, reason: (current && reasons[current.status]) || "notinvited" };
    }

    var study = await Study.findOneAndUpdate(
        { _id: studyId, status: "live", $expr: { $lt: ["$completedCount", "$quota"] } },
        { $inc: { completedCount: 1 } },
        { new: true, session: session }
    );
    if (!study) {
        var s = await Study.findById(studyId).session(session);
        throw new Refusal({ accepted: false, reason: s && s.status === "live" ? "quotafull" : "studynotlive" });
    }
    if (study.completedCount >= study.quota) {
        study = await Study.findOneAndUpdate({ _id: studyId }, { $set: { status: "closed", closedBy: "quota", closedAt: now } }, { new: true, session: session });
    }

    await payParticipant(response.participant, payout, response, study, session);
    await chargeResearcher(study.owner, charge, response, study, session);

    return {
        accepted: true,
        responseId: String(response._id),
        payoutCents: payout,
        studyStatus: study.status
    };
}

// Rejects a completed response: takes the payout back from the participant,
// refunds the researcher's charge, frees the slot and reopens the study if it
// had closed itself on its quota. One transaction, conditional on the response
// still being completed, so a double click or a retry moves the money once.
//
// The wallet may go below zero when the participant has already cashed out;
// the ledger then says exactly what they owe.
//
// Returns the rejected response, or null when it is not a completed response
// of this study. Rejecting an already rejected response returns it unchanged.
async function rejectResponse(studyId, responseId, reason) {
    var session = await mongoose.startSession();
    try {
        var result;
        await session.withTransaction(async function () {
            result = await rejectInSession(studyId, responseId, reason, session);
        });
        return result;
    } finally {
        await session.endSession();
    }
}

async function rejectInSession(studyId, responseId, reason, session) {
    var now = new Date();
    var response = await Response.findOneAndUpdate(
        { _id: responseId, study: studyId, status: "completed" },
        { $set: { status: "rejected", rejectionReason: reason, rejectedAt: now } },
        { new: true, session: session }
    );
    if (!response) {
        var current = await Response.findOne({ _id: responseId, study: studyId }).session(session);
        return current && current.status === "rejected" ? current : null;
    }

    // Recount instead of $inc -1: on studies the old double-completion bug left
    // with a wrong completedCount, decrementing would reopen a study that is
    // still over its quota. Every completion and rejection writes this study
    // document in a transaction, so they conflict and the count stays exact.
    var completed = await Response.countDocuments({ study: studyId, status: "completed" }).session(session);
    var study = await Study.findOneAndUpdate({ _id: studyId }, { $set: { completedCount: completed } }, { new: true, session: session });
    if (study.status === "closed" && study.closedBy === "quota" && study.completedCount < study.quota) {
        study = await Study.findOneAndUpdate(
            { _id: studyId },
            { $set: { status: "live", closedBy: null, closedAt: null } },
            { new: true, session: session }
        );
    }

    var note = "Rejected: " + study.title;
    var participant = await Participant.findOneAndUpdate({ _id: response.participant }, { $inc: { walletCents: -response.payoutCents } }, { session: session });
    if (!participant) throw new Error("rejectResponse: participant missing " + response.participant);
    var researcher = await Researcher.findOneAndUpdate({ _id: study.owner }, { $inc: { balanceCents: response.chargeCents } }, { session: session });
    if (!researcher) throw new Error("rejectResponse: researcher missing " + study.owner);
    await LedgerEntry.create(
        [
            { participant: participant._id, kind: "payout_reversal", amountCents: -response.payoutCents, study: study._id, response: response._id, note: note },
            { researcher: researcher._id, kind: "refund", amountCents: response.chargeCents, study: study._id, response: response._id, note: note }
        ],
        { session: session, ordered: true }
    );
    return response;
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
    rejectResponse: rejectResponse,
    closeExpiredStudies: closeExpiredStudies,
    sendReminders: sendReminders,
    startCrons: startCrons
};
