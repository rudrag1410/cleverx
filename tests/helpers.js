"use strict";

var request = require("supertest");
var MongoMemoryReplSet = require("mongodb-memory-server").MongoMemoryReplSet;
var db = require("../src/db");
var models = require("../src/models");
var createApp = require("../src/app").createApp;

var mem = null;
var n = 0;

// A one-node replica set, so transactions work in tests too.
async function start() {
    mem = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await db.connect(mem.getUri("test"));
    // autoIndex is off, so build the indexes the schemas declare, as production must.
    await Promise.all(Object.keys(models).map(function (name) { return models[name].createIndexes(); }));
    return createApp();
}

async function stop() {
    await db.disconnect();
    if (mem) await mem.stop();
}

async function reset() {
    await Promise.all(
        Object.keys(models).map(function (name) {
            return models[name].deleteMany({});
        })
    );
}

function makeResearcher(fields) {
    n++;
    return models.Researcher.create(Object.assign({ name: "Researcher " + n, email: "r" + n + "@example.test", apiToken: "token-" + n, balanceCents: 10000000 }, fields || {}));
}

function makeParticipant(fields) {
    n++;
    return models.Participant.create(Object.assign({ name: "Participant " + n, email: "p" + n + "@example.test", country: "US" }, fields || {}));
}

function makeLiveStudy(owner, fields) {
    n++;
    return models.Study.create(Object.assign({ owner: owner._id, title: "Study " + n, surveyUrl: "https://surveys.example.test/s/" + n, status: "live", quota: 5, incentiveCents: 500, launchedAt: new Date() }, fields || {}));
}

function invite(study, participant, status) {
    return models.Response.create({ study: study._id, participant: participant._id, status: status || "invited", invitedAt: new Date() });
}

function as(app, researcher) {
    return {
        get: function (url) { return request(app).get(url).set("Authorization", "Bearer " + researcher.apiToken); },
        post: function (url, body) { return request(app).post(url).set("Authorization", "Bearer " + researcher.apiToken).send(body || {}); },
        put: function (url, body) { return request(app).put(url).set("Authorization", "Bearer " + researcher.apiToken).send(body || {}); }
    };
}

function complete(app, study, participant, eventId) {
    return request(app)
        .post("/api/hooks/survey-complete")
        .set("x-hook-secret", process.env.HOOK_SECRET)
        .send({ eventId: eventId || "evt-" + participant._id, studyId: String(study._id), participantId: String(participant._id) });
}

module.exports = { start: start, stop: stop, reset: reset, makeResearcher: makeResearcher, makeParticipant: makeParticipant, makeLiveStudy: makeLiveStudy, invite: invite, as: as, complete: complete, models: models };
