"use strict";

// Adds one large customer to the dev database, for working on anything that
// has to hold up at size: a researcher with a few thousand studies and their
// responses. Used by `npm run dev:large`.
//
// Token: dev-token-large

var mongoose = require("mongoose");
var pricing = require("../src/lib/pricing");

var TOKEN = "dev-token-large";

async function addLargeAccount(studyCount) {
    studyCount = studyCount || 3000;
    var db = mongoose.connection;
    var people = await db.collection("participants").find({ status: "active" }).project({ _id: 1 }).toArray();
    var now = Date.now();
    var DAY = 24 * 60 * 60 * 1000;
    var oid = function () { return new mongoose.Types.ObjectId(); };
    var seedValue = 42;
    var rand = function () {
        seedValue = (seedValue * 1664525 + 1013904223) % 4294967296;
        return seedValue / 4294967296;
    };
    var int = function (min, max) { return min + Math.floor(rand() * (max - min + 1)); };

    var owner = { _id: oid(), name: "Lena Fischer", email: "lena@bigco.example.test", company: "Bigco Research", apiToken: TOKEN, balanceCents: 0, createdAt: new Date(now - 900 * DAY), updatedAt: new Date(now - 900 * DAY), __v: 0 };
    var studies = [];
    var responses = [];
    var ledger = [];
    var spent = 0;

    async function flush(force) {
        if (responses.length >= 20000 || (force && responses.length)) {
            await db.collection("responses").insertMany(responses, { ordered: false });
            responses = [];
        }
        if (ledger.length >= 20000 || (force && ledger.length)) {
            await db.collection("ledgerentries").insertMany(ledger, { ordered: false });
            ledger = [];
        }
    }

    var wallets = {};
    for (var i = 0; i < studyCount; i++) {
        var quota = int(10, 40);
        var incentive = [300, 500, 750, 1000][int(0, 3)];
        var charge = pricing.chargeFor(incentive);
        var closed = rand() < 0.8;
        var completed = closed ? quota : int(0, quota - 1);
        var created = now - int(5, 880) * DAY;
        var study = { _id: oid(), owner: owner._id, title: "Tracker wave " + (i + 1), description: "", surveyUrl: "https://surveys.example.test/s/" + (700000 + i), status: closed ? "closed" : "live", closedBy: closed ? "quota" : null, quota: quota, incentiveCents: incentive, completedCount: completed, inviteCap: 1000, targeting: { countries: [] }, launchedAt: new Date(created + DAY / 4), closedAt: closed ? new Date(created + 3 * DAY) : null, closesAt: null, clonedFrom: null, createdAt: new Date(created), updatedAt: new Date(created + DAY), __v: 0 };
        studies.push(study);
        var invited = completed + int(8, 25);
        var start = int(0, people.length - 1);
        for (var k = 0; k < invited; k++) {
            var person = people[(start + k * 13) % people.length];
            var when = new Date(created + DAY + k * 60000);
            var done = k < completed;
            var r = { _id: oid(), study: study._id, participant: person._id, status: done ? "completed" : k % 3 ? "invited" : "started", invitedAt: new Date(created + DAY / 2), payoutCents: done ? incentive : 0, chargeCents: done ? charge : 0, createdAt: new Date(created + DAY / 2), updatedAt: when, __v: 0 };
            if (done) {
                r.startedAt = when;
                r.completedAt = when;
                ledger.push({ _id: oid(), participant: person._id, researcher: null, kind: "payout", amountCents: incentive, study: study._id, response: r._id, note: "Completed: " + study.title, createdAt: when, updatedAt: when, __v: 0 });
                ledger.push({ _id: oid(), participant: null, researcher: owner._id, kind: "charge", amountCents: -charge, study: study._id, response: r._id, note: "Completed response: " + study.title, createdAt: when, updatedAt: when, __v: 0 });
                wallets[String(person._id)] = (wallets[String(person._id)] || 0) + incentive;
                spent += charge;
            }
            responses.push(r);
        }
        await flush(false);
    }
    await flush(true);

    owner.balanceCents = 5000000;
    await db.collection("ledgerentries").insertOne({ _id: oid(), participant: null, researcher: owner._id, kind: "topup", amountCents: spent + 5000000, study: null, response: null, note: "Card top-up", createdAt: owner.createdAt, updatedAt: owner.createdAt, __v: 0 });
    await db.collection("researchers").insertOne(owner);
    await db.collection("studies").insertMany(studies, { ordered: false });
    var ids = Object.keys(wallets);
    for (var w = 0; w < ids.length; w += 1000) {
        await db.collection("participants").bulkWrite(
            ids.slice(w, w + 1000).map(function (id) {
                return { updateOne: { filter: { _id: new mongoose.Types.ObjectId(id) }, update: { $inc: { walletCents: wallets[id] } } } };
            }),
            { ordered: false }
        );
    }
    return { name: owner.name, company: owner.company, apiToken: TOKEN, studies: studyCount };
}

module.exports = { addLargeAccount: addLargeAccount, TOKEN: TOKEN };
