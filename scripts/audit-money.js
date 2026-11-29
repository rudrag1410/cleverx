"use strict";

// Read-only report of the damage the old survey-complete hook did. Changes
// nothing.
//
//   node scripts/audit-money.js                 # against the dev database
//   MONGO_URL=mongodb://... node scripts/audit-money.js
//
// It lists:
//   - responses paid or charged more than once (duplicate ledger entries),
//     with the amount to take back or refund;
//   - studies with more completed responses than their quota, or whose
//     completedCount disagrees with the completed responses;
//   - participants and researchers whose wallet or balance is not the sum of
//     their ledger entries (the money rules in docs/DATA.md);
//   - duplicate responses for the same (study, participant), which stop the
//     unique index from being built.

var fs = require("fs");
var path = require("path");
var mongoose = require("mongoose");

function devUri() {
    try {
        return JSON.parse(fs.readFileSync(path.join(__dirname, "..", ".dev.json"), "utf8")).mongoUri;
    } catch (e) {
        return null;
    }
}

function dollars(cents) {
    return (cents < 0 ? "-$" : "$") + (Math.abs(cents) / 100).toFixed(2);
}

async function main() {
    var uri = process.env.MONGO_URL || devUri();
    if (!uri) throw new Error("Set MONGO_URL or start `npm run dev` first.");
    await mongoose.connect(uri);
    var db = mongoose.connection.db;

    console.log("== Responses paid or charged more than once");
    var dups = await db
        .collection("ledgerentries")
        .aggregate([
            { $match: { response: { $ne: null }, kind: { $in: ["payout", "charge"] } } },
            { $group: { _id: { response: "$response", kind: "$kind" }, n: { $sum: 1 }, amount: { $first: "$amountCents" }, study: { $first: "$study" }, who: { $first: { $ifNull: ["$participant", "$researcher"] } } } },
            { $match: { n: { $gt: 1 } } },
            { $lookup: { from: "studies", localField: "study", foreignField: "_id", as: "s" } },
            { $sort: { "_id.kind": 1 } }
        ])
        .toArray();
    dups.forEach(function (d) {
        var extra = d.amount * (d.n - 1);
        console.log(
            "  " + d._id.kind + " x" + d.n + "  response " + d._id.response + "  " + (d._id.kind === "payout" ? "participant " : "researcher ") + d.who +
                "  extra " + dollars(extra) + "  (" + ((d.s[0] && d.s[0].title) || d.study) + ")"
        );
    });
    if (!dups.length) console.log("  none");

    console.log("== Studies over quota or with a wrong completedCount");
    var studies = await db
        .collection("studies")
        .aggregate([
            { $lookup: { from: "responses", let: { s: "$_id" }, pipeline: [{ $match: { $expr: { $and: [{ $eq: ["$study", "$$s"] }, { $eq: ["$status", "completed"] }] } } }, { $count: "n" }], as: "c" } },
            { $project: { title: 1, quota: 1, completedCount: 1, completed: { $ifNull: [{ $first: "$c.n" }, 0] } } },
            { $match: { $expr: { $or: [{ $gt: ["$completed", "$quota"] }, { $ne: ["$completed", "$completedCount"] }] } } }
        ])
        .toArray();
    studies.forEach(function (s) {
        console.log("  " + s.title + "  quota " + s.quota + "  completedCount " + s.completedCount + "  completed responses " + s.completed);
    });
    if (!studies.length) console.log("  none");

    var pairs = [
        ["participants", "participant", "walletCents"],
        ["researchers", "researcher", "balanceCents"]
    ];
    for (var i = 0; i < pairs.length; i++) {
        var coll = pairs[i][0];
        var field = pairs[i][1];
        var money = pairs[i][2];
        console.log("== " + coll + " whose " + money + " is not the sum of their ledger");
        var off = await db
            .collection(coll)
            .aggregate([
                { $lookup: { from: "ledgerentries", localField: "_id", foreignField: field, as: "l" } },
                { $project: { email: 1, have: "$" + money, ledger: { $sum: "$l.amountCents" } } },
                { $match: { $expr: { $ne: ["$have", "$ledger"] } } }
            ])
            .toArray();
        off.forEach(function (o) {
            console.log("  " + o._id + " " + o.email + "  " + money + " " + dollars(o.have) + "  ledger " + dollars(o.ledger) + "  difference " + dollars(o.have - o.ledger));
        });
        console.log("  " + off.length + " found");
    }

    console.log("== Duplicate responses for the same study and participant");
    var twins = await db
        .collection("responses")
        .aggregate([
            { $group: { _id: { study: "$study", participant: "$participant" }, ids: { $push: "$_id" }, statuses: { $push: "$status" }, n: { $sum: 1 } } },
            { $match: { n: { $gt: 1 } } }
        ])
        .toArray();
    twins.forEach(function (t) {
        console.log("  study " + t._id.study + "  participant " + t._id.participant + "  " + t.statuses.join(", "));
    });
    console.log("  " + twins.length + " found");

    await mongoose.disconnect();
}

main().catch(function (e) {
    console.error(e.message);
    process.exit(1);
});
