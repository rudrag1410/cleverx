"use strict";

var h = require("./helpers");

var app;
beforeAll(async function () { app = await h.start(); });
afterAll(h.stop);
beforeEach(h.reset);

async function ledgerSum(field, id) {
    var rows = await h.models.LedgerEntry.aggregate([{ $match: { [field]: id } }, { $group: { _id: null, s: { $sum: "$amountCents" } } }]);
    return rows.length ? rows[0].s : 0;
}

// A researcher whose balance matches the ledger, a live study and one
// completed response.
async function setup(studyFields) {
    var owner = await h.makeResearcher({ balanceCents: 100000 });
    await h.models.LedgerEntry.create({ researcher: owner._id, kind: "topup", amountCents: 100000 });
    var study = await h.makeLiveStudy(owner, Object.assign({ incentiveCents: 1000 }, studyFields || {}));
    var p = await h.makeParticipant();
    await h.invite(study, p);
    await h.complete(app, study, p);
    var response = await h.models.Response.findOne({ participant: p._id });
    return { owner: owner, study: study, p: p, response: response, url: "/api/studies/" + study._id + "/responses/" + response._id + "/reject" };
}

describe("reject a completed response", function () {
    test("takes the payout back, refunds the charge, frees the slot and keeps the money rules", async function () {
        var s = await setup();
        var res = await h.as(app, s.owner).post(s.url, { reason: "  Gave the same answer to every question " });
        expect(res.body.ok).toBe(true);
        expect(res.body.data.response).toMatchObject({ _id: String(s.response._id), status: "rejected", rejectionReason: "Gave the same answer to every question" });
        expect(res.body.data.response.rejectedAt).toBeTruthy();

        var p = await h.models.Participant.findById(s.p._id);
        var owner = await h.models.Researcher.findById(s.owner._id);
        expect(p.walletCents).toBe(0);
        expect(owner.balanceCents).toBe(100000);
        expect(p.walletCents).toBe(await ledgerSum("participant", s.p._id));
        expect(owner.balanceCents).toBe(await ledgerSum("researcher", s.owner._id));
        var kinds = (await h.models.LedgerEntry.find({ response: s.response._id }).sort({ kind: 1 })).map(function (e) { return [e.kind, e.amountCents]; });
        expect(kinds).toEqual([["charge", -1120], ["payout", 1000], ["payout_reversal", -1000], ["refund", 1120]]);
        expect((await h.models.Study.findById(s.study._id)).completedCount).toBe(0);
    });

    test("no longer counts as a complete in the list, responses or stats", async function () {
        var s = await setup();
        await h.as(app, s.owner).post(s.url, { reason: "Speeder" });

        var list = (await h.as(app, s.owner).get("/api/studies")).body.data;
        expect(list[0]).toMatchObject({ completes: 0, spendCents: 0, countries: {} });
        var page = (await h.as(app, s.owner).get("/api/studies/" + s.study._id + "/responses")).body.data;
        expect(page.counts).toMatchObject({ completed: 0, rejected: 1 });
        expect(page.responses[0]).toMatchObject({ status: "rejected", rejectionReason: "Speeder" });
        var csv = (await h.as(app, s.owner).get("/api/studies/" + s.study._id + "/export.csv")).text;
        expect(csv.split("\n")[1]).toMatch(/,rejected,.*,0\.00$/);
        var stats = (await h.as(app, s.owner).get("/api/studies/" + s.study._id + "/stats")).body.data;
        expect(stats).toMatchObject({ completedCount: 0, completed: 0, rejected: 1 });
    });

    test("a study that closed on its quota accepts completions again", async function () {
        var s = await setup({ quota: 1 });
        expect((await h.models.Study.findById(s.study._id)).status).toBe("closed");
        await h.as(app, s.owner).post(s.url, { reason: "Speeder" });

        var reopened = await h.models.Study.findById(s.study._id);
        expect(reopened).toMatchObject({ status: "live", closedBy: null, completedCount: 0 });
        var next = await h.makeParticipant();
        await h.invite(s.study, next);
        expect((await h.complete(app, s.study, next)).body.data).toMatchObject({ accepted: true, studyStatus: "closed" });
    });

    test("a study still over quota after the rejection stays closed and gets the right count", async function () {
        // As the old double-completion bug left some studies: 3 completed
        // responses on a quota of 2, but completedCount says 2.
        var s = await setup({ quota: 1 });
        await h.models.Study.updateOne({ _id: s.study._id }, { quota: 2 });
        for (var i = 0; i < 2; i++) {
            var extra = await h.makeParticipant();
            await h.models.Response.create({ study: s.study._id, participant: extra._id, status: "completed", payoutCents: 1000, chargeCents: 1120 });
        }
        await h.models.Study.updateOne({ _id: s.study._id }, { completedCount: 2, status: "closed", closedBy: "quota" });

        await h.as(app, s.owner).post(s.url, { reason: "Speeder" });
        var after = await h.models.Study.findById(s.study._id);
        expect(after).toMatchObject({ status: "closed", closedBy: "quota", completedCount: 2 });
    });

    test("a study the researcher closed by hand stays closed", async function () {
        var s = await setup();
        await h.as(app, s.owner).post("/api/studies/" + s.study._id + "/close");
        await h.as(app, s.owner).post(s.url, { reason: "Speeder" });
        expect((await h.models.Study.findById(s.study._id)).status).toBe("closed");
        expect((await h.models.Researcher.findById(s.owner._id)).balanceCents).toBe(100000);
    });

    test("twice, or twice at the same moment, rejects once and moves the money once", async function () {
        var s = await setup();
        var results = await Promise.all([1, 2, 3, 4].map(function () { return h.as(app, s.owner).post(s.url, { reason: "Double click" }); }));
        results.forEach(function (r) {
            expect(r.body.ok).toBe(true);
            expect(r.body.data.response.status).toBe("rejected");
        });
        var again = await h.as(app, s.owner).post(s.url, { reason: "Another reason" });
        expect(again.body.data.response.rejectionReason).toBe("Double click");

        expect(await h.models.LedgerEntry.countDocuments({ kind: "refund" })).toBe(1);
        expect(await h.models.LedgerEntry.countDocuments({ kind: "payout_reversal" })).toBe(1);
        expect((await h.models.Researcher.findById(s.owner._id)).balanceCents).toBe(100000);
        expect((await h.models.Study.findById(s.study._id)).completedCount).toBe(0);
    });

    test("a participant who already cashed out ends with a negative wallet that matches the ledger", async function () {
        var s = await setup();
        await h.models.Participant.updateOne({ _id: s.p._id }, { $inc: { walletCents: -1000 } });
        await h.models.LedgerEntry.create({ participant: s.p._id, kind: "cashout", amountCents: -1000 });
        await h.as(app, s.owner).post(s.url, { reason: "Speeder" });
        var p = await h.models.Participant.findById(s.p._id);
        expect(p.walletCents).toBe(-1000);
        expect(p.walletCents).toBe(await ledgerSum("participant", s.p._id));
    });

    test("a rejected participant cannot start or complete the study again", async function () {
        var s = await setup();
        await h.as(app, s.owner).post(s.url, { reason: "Speeder" });
        var start = await require("supertest")(app)
            .post("/api/hooks/survey-start")
            .set("x-hook-secret", process.env.HOOK_SECRET)
            .send({ studyId: String(s.study._id), participantId: String(s.p._id) });
        expect(start.body.data).toEqual({ accepted: false, reason: "rejected" });
        expect((await h.complete(app, s.study, s.p, "evt-again")).body.data).toEqual({ accepted: false, reason: "rejected" });
        expect(await h.models.LedgerEntry.countDocuments({ kind: "payout" })).toBe(1);
    });

    test("validates the reason and the response", async function () {
        var s = await setup();
        var me = h.as(app, s.owner);
        expect((await me.post(s.url, {})).body.error).toBe("invalidreason");
        expect((await me.post(s.url, { reason: "   " })).body.error).toBe("invalidreason");
        expect((await me.post(s.url, { reason: "x".repeat(501) })).body.error).toBe("invalidreason");
        expect((await me.post(s.url, { reason: 42 })).body.error).toBe("invalidreason");
        expect((await me.post(s.url, { reason: "x".repeat(500) })).body.ok).toBe(true);

        var other = await h.makeParticipant();
        var invited = await h.invite(s.study, other);
        expect((await me.post("/api/studies/" + s.study._id + "/responses/" + invited._id + "/reject", { reason: "No" })).body.error).toBe("notcompleted");
        expect((await me.post("/api/studies/" + s.study._id + "/responses/nope/reject", { reason: "No" })).status).toBe(404);
    });

    test("only the study's owner can reject, and only responses of that study", async function () {
        var s = await setup();
        var stranger = await h.makeResearcher();
        expect((await h.as(app, stranger).post(s.url, { reason: "Mine now" })).status).toBe(404);

        var mine = await h.makeLiveStudy(stranger);
        var viaOwnStudy = await h.as(app, stranger).post("/api/studies/" + mine._id + "/responses/" + s.response._id + "/reject", { reason: "Mine now" });
        expect(viaOwnStudy.status).toBe(404);
        expect((await h.models.Response.findById(s.response._id)).status).toBe("completed");
    });
});
