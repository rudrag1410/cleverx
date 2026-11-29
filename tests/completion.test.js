"use strict";

var request = require("supertest");
var h = require("./helpers");

var app;
beforeAll(async function () { app = await h.start(); });
afterAll(h.stop);
beforeEach(h.reset);

describe("survey-complete hook", function () {
    test("needs the hook secret", async function () {
        var res = await request(app).post("/api/hooks/survey-complete").send({});
        expect(res.status).toBe(401);
    });

    test("completes the response, pays the participant and charges the researcher", async function () {
        var owner = await h.makeResearcher({ balanceCents: 100000 });
        var study = await h.makeLiveStudy(owner, { incentiveCents: 1000 });
        var p = await h.makeParticipant();
        await h.invite(study, p);

        var res = await h.complete(app, study, p);
        expect(res.body.data).toMatchObject({ accepted: true, payoutCents: 1000, studyStatus: "live" });

        expect((await h.models.Participant.findById(p._id)).walletCents).toBe(1000);
        expect((await h.models.Researcher.findById(owner._id)).balanceCents).toBe(100000 - 1120);
        expect((await h.models.Study.findById(study._id)).completedCount).toBe(1);
        var entries = await h.models.LedgerEntry.find({}).sort({ kind: 1 });
        expect(entries.map(function (e) { return [e.kind, e.amountCents]; })).toEqual([["charge", -1120], ["payout", 1000]]);
    });

    test("ignores a duplicate completion event", async function () {
        var owner = await h.makeResearcher();
        var study = await h.makeLiveStudy(owner);
        var p = await h.makeParticipant();
        await h.invite(study, p);

        var first = await h.complete(app, study, p, "evt-1");
        var second = await h.complete(app, study, p, "evt-1");
        expect(first.body.data.accepted).toBe(true);
        expect(second.body.data).toMatchObject({ accepted: true, duplicate: true });

        expect((await h.models.Participant.findById(p._id)).walletCents).toBe(500);
        expect(await h.models.LedgerEntry.countDocuments({ kind: "payout" })).toBe(1);
    });

    test("does not accept completions beyond the quota and closes the study", async function () {
        var owner = await h.makeResearcher();
        var study = await h.makeLiveStudy(owner, { quota: 3 });
        var people = [];
        for (var i = 0; i < 5; i++) {
            var p = await h.makeParticipant();
            await h.invite(study, p);
            people.push(p);
        }

        var accepted = 0;
        for (var j = 0; j < people.length; j++) {
            var res = await h.complete(app, study, people[j]);
            if (res.body.data.accepted) accepted++;
        }
        expect(accepted).toBe(3);

        var after = await h.models.Study.findById(study._id);
        expect(after.completedCount).toBe(3);
        expect(after.status).toBe("closed");
        expect(after.closedBy).toBe("quota");
        expect(await h.models.Response.countDocuments({ study: study._id, status: "completed" })).toBe(3);
    });

    test("refuses people who were not invited and blocked participants", async function () {
        var owner = await h.makeResearcher();
        var study = await h.makeLiveStudy(owner);
        var stranger = await h.makeParticipant();
        var blocked = await h.makeParticipant({ status: "blocked" });
        await h.invite(study, blocked);

        expect((await h.complete(app, study, stranger)).body.data).toEqual({ accepted: false, reason: "notinvited" });
        expect((await h.complete(app, study, blocked)).body.data).toEqual({ accepted: false, reason: "screenedout" });
        expect((await h.models.Participant.findById(blocked._id)).walletCents).toBe(0);
    });

    test("refuses completions for a study that is not live", async function () {
        var owner = await h.makeResearcher();
        var study = await h.makeLiveStudy(owner, { status: "paused" });
        var p = await h.makeParticipant();
        await h.invite(study, p);
        expect((await h.complete(app, study, p)).body.data).toEqual({ accepted: false, reason: "studynotlive" });
    });
});

describe("survey hooks after the quota closes the study", function () {
    test("a retry of the completion that filled the quota is still answered as a duplicate", async function () {
        var owner = await h.makeResearcher();
        var study = await h.makeLiveStudy(owner, { quota: 1 });
        var p = await h.makeParticipant();
        await h.invite(study, p);
        expect((await h.complete(app, study, p, "evt-last")).body.data).toMatchObject({ accepted: true, studyStatus: "closed" });

        var retry = await h.complete(app, study, p, "evt-last");
        expect(retry.body.data).toMatchObject({ accepted: true, duplicate: true });
        expect(await h.models.LedgerEntry.countDocuments({ kind: "payout" })).toBe(1);
    });
});
