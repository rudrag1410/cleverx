"use strict";

// The survey tool retries slow calls and four copies of the service run at
// once, so the same event and the same study are often handled concurrently.

var h = require("./helpers");

var app;
beforeAll(async function () { app = await h.start(); });
afterAll(h.stop);
beforeEach(h.reset);

async function sumLedger(field, id) {
    var rows = await h.models.LedgerEntry.aggregate([{ $match: { [field]: id } }, { $group: { _id: null, s: { $sum: "$amountCents" } } }]);
    return rows.length ? rows[0].s : 0;
}

describe("completions under concurrency", function () {
    test("the same event sent several times at once pays once", async function () {
        var owner = await h.makeResearcher({ balanceCents: 0 });
        var study = await h.makeLiveStudy(owner, { incentiveCents: 1000 });
        var p = await h.makeParticipant();
        await h.invite(study, p, "started");

        var results = await Promise.all([1, 2, 3, 4, 5].map(function () { return h.complete(app, study, p, "evt-1"); }));
        var bodies = results.map(function (r) { return r.body.data; });
        expect(bodies.filter(function (d) { return d.accepted && !d.duplicate; })).toHaveLength(1);
        expect(bodies.filter(function (d) { return d.duplicate; })).toHaveLength(4);

        expect((await h.models.Participant.findById(p._id)).walletCents).toBe(1000);
        expect((await h.models.Researcher.findById(owner._id)).balanceCents).toBe(-1120);
        expect(await h.models.LedgerEntry.countDocuments({ kind: "payout" })).toBe(1);
        expect(await h.models.LedgerEntry.countDocuments({ kind: "charge" })).toBe(1);
        expect((await h.models.Study.findById(study._id)).completedCount).toBe(1);
    });

    test("a burst of completions with retries never goes over quota and keeps the money rules", async function () {
        var owner = await h.makeResearcher({ balanceCents: 0 });
        var study = await h.makeLiveStudy(owner, { quota: 5, incentiveCents: 500 });
        var people = [];
        for (var i = 0; i < 12; i++) {
            var p = await h.makeParticipant();
            await h.invite(study, p);
            people.push(p);
        }

        var calls = [];
        people.forEach(function (p) {
            calls.push(h.complete(app, study, p, "evt-" + p._id));
            calls.push(h.complete(app, study, p, "evt-" + p._id)); // the retry
        });
        await Promise.all(calls);

        var after = await h.models.Study.findById(study._id);
        expect(after.completedCount).toBe(5);
        expect(after.status).toBe("closed");
        expect(after.closedBy).toBe("quota");
        expect(await h.models.Response.countDocuments({ study: study._id, status: "completed" })).toBe(5);
        expect(await h.models.LedgerEntry.countDocuments({ kind: "payout" })).toBe(5);

        var researcher = await h.models.Researcher.findById(owner._id);
        expect(researcher.balanceCents).toBe(-5 * 560);
        expect(researcher.balanceCents).toBe(await sumLedger("researcher", owner._id));
        for (var j = 0; j < people.length; j++) {
            var w = (await h.models.Participant.findById(people[j]._id)).walletCents;
            expect(w).toBe(await sumLedger("participant", people[j]._id));
            expect([0, 500]).toContain(w);
        }
    });

    test("nothing is written when part of a completion fails", async function () {
        var owner = await h.makeResearcher({ balanceCents: 0 });
        var study = await h.makeLiveStudy(owner);
        var p = await h.makeParticipant();
        await h.invite(study, p);
        // The researcher disappears between the checks and the payment.
        var processes = require("../src/lib/processes");
        await h.models.Researcher.deleteOne({ _id: owner._id });
        var response = await h.models.Response.findOne({ participant: p._id });

        await expect(processes.completeResponse(study, response, "evt-x")).rejects.toThrow(/researcher missing/);

        expect((await h.models.Participant.findById(p._id)).walletCents).toBe(0);
        expect(await h.models.LedgerEntry.countDocuments({})).toBe(0);
        expect((await h.models.Response.findById(response._id)).status).toBe("invited");
        expect((await h.models.Study.findById(study._id)).completedCount).toBe(0);
    });

    test("a late survey-start does not undo a completion", async function () {
        var owner = await h.makeResearcher();
        var study = await h.makeLiveStudy(owner);
        var p = await h.makeParticipant();
        await h.invite(study, p);
        await h.complete(app, study, p);

        var start = await require("supertest")(app)
            .post("/api/hooks/survey-start")
            .set("x-hook-secret", process.env.HOOK_SECRET)
            .send({ studyId: String(study._id), participantId: String(p._id) });
        expect(start.body.data.accepted).toBe(true);
        expect((await h.models.Response.findOne({ participant: p._id })).status).toBe("completed");
    });
});

describe("invites under concurrency", function () {
    test("inviting the same person twice at once creates one response", async function () {
        var me = await h.makeResearcher();
        var live = await h.makeLiveStudy(me);
        var p = await h.makeParticipant();
        var body = { participantIds: [String(p._id)] };

        var results = await Promise.all([1, 2, 3].map(function () { return h.as(app, me).post("/api/studies/" + live._id + "/invite", body); }));
        var invited = results.reduce(function (n, r) { return n + r.body.data.invited; }, 0);
        expect(invited).toBe(1);
        expect(await h.models.Response.countDocuments({ study: live._id, participant: p._id })).toBe(1);
    });
});

describe("tenant isolation", function () {
    test("a researcher cannot read another researcher's responses or export", async function () {
        var me = await h.makeResearcher();
        var other = await h.makeResearcher();
        var theirs = await h.makeLiveStudy(other);
        var p = await h.makeParticipant({ name: "Private Person" });
        await h.invite(theirs, p);

        var responses = await h.as(app, me).get("/api/studies/" + theirs._id + "/responses");
        expect(responses.status).toBe(404);
        expect(JSON.stringify(responses.body)).not.toMatch(/Private Person/);

        var csv = await h.as(app, me).get("/api/studies/" + theirs._id + "/export.csv");
        expect(csv.status).toBe(404);
        expect(csv.text).not.toMatch(/Private Person/);

        expect((await h.as(app, other).get("/api/studies/" + theirs._id + "/responses")).body.data.responses).toHaveLength(1);
    });
});
