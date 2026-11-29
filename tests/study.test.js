"use strict";

var h = require("./helpers");

var app;
beforeAll(async function () { app = await h.start(); });
afterAll(h.stop);
beforeEach(h.reset);

describe("studies", function () {
    test("create, read and update a draft", async function () {
        var me = await h.makeResearcher();
        var created = await h.as(app, me).post("/api/studies", { title: "  Card sort  ", quota: 12, incentiveCents: 750 });
        expect(created.body.ok).toBe(true);
        expect(created.body.data.title).toBe("Card sort");
        expect(created.body.data.status).toBe("draft");
        expect(created.body.data.chargePerCompleteCents).toBe(840);

        var id = created.body.data._id;
        var updated = await h.as(app, me).put("/api/studies/" + id, { quota: 20, surveyUrl: "https://surveys.example.test/s/1" });
        expect(updated.body.data.quota).toBe(20);

        var read = await h.as(app, me).get("/api/studies/" + id);
        expect(read.body.data.surveyUrl).toBe("https://surveys.example.test/s/1");
    });

    test("rejects bad input", async function () {
        var me = await h.makeResearcher();
        expect((await h.as(app, me).post("/api/studies", { title: "" })).body.error).toBe("invalidtitle");
        expect((await h.as(app, me).post("/api/studies", { title: "x", quota: 0 })).body.error).toBe("invalidquota");
        expect((await h.as(app, me).post("/api/studies", { title: "x", incentiveCents: 5 })).body.error).toBe("invalidincentive");
    });

    test("a researcher cannot read or change someone else's study", async function () {
        var me = await h.makeResearcher();
        var other = await h.makeResearcher();
        var theirs = await h.makeLiveStudy(other);
        expect((await h.as(app, me).get("/api/studies/" + theirs._id)).status).toBe(404);
        expect((await h.as(app, me).put("/api/studies/" + theirs._id, { title: "mine now" })).status).toBe(404);
        expect((await h.as(app, me).post("/api/studies/" + theirs._id + "/close")).status).toBe(404);
    });

    test("launch needs a survey link and enough balance", async function () {
        var me = await h.makeResearcher({ balanceCents: 1000 });
        var draft = (await h.as(app, me).post("/api/studies", { title: "Diary", quota: 10, incentiveCents: 500 })).body.data;
        expect((await h.as(app, me).post("/api/studies/" + draft._id + "/launch")).body.error).toBe("missingsurveyurl");
        await h.as(app, me).put("/api/studies/" + draft._id, { surveyUrl: "https://surveys.example.test/s/2" });
        expect((await h.as(app, me).post("/api/studies/" + draft._id + "/launch")).body.error).toBe("insufficientbalance");
        await h.models.Researcher.updateOne({ _id: me._id }, { balanceCents: 10000 });
        expect((await h.as(app, me).post("/api/studies/" + draft._id + "/launch")).body.data.status).toBe("live");
    });

    test("a launched study only allows a few edits", async function () {
        var me = await h.makeResearcher();
        var live = await h.makeLiveStudy(me, { quota: 10 });
        expect((await h.as(app, me).put("/api/studies/" + live._id, { incentiveCents: 900 })).body.error).toBe("studylocked");
        expect((await h.as(app, me).put("/api/studies/" + live._id, { quota: 5 })).body.error).toBe("quotacannotshrink");
        expect((await h.as(app, me).put("/api/studies/" + live._id, { quota: 15 })).body.data.quota).toBe(15);
    });

    test("clone copies the set-up into a new draft", async function () {
        var me = await h.makeResearcher();
        var live = await h.makeLiveStudy(me, { quota: 7, incentiveCents: 1500, completedCount: 3, targeting: { countries: ["IN"] } });
        var copy = (await h.as(app, me).post("/api/studies/" + live._id + "/clone")).body.data;
        expect(copy.status).toBe("draft");
        expect(copy.quota).toBe(7);
        expect(copy.incentiveCents).toBe(1500);
        expect(copy.completedCount).toBe(0);
        expect(copy.targeting.countries).toEqual(["IN"]);
        expect(copy.clonedFrom).toBe(String(live._id));
    });

    test("invite creates one response per person and skips the wrong country", async function () {
        var me = await h.makeResearcher();
        var live = await h.makeLiveStudy(me, { targeting: { countries: ["US"] } });
        var known = await h.makeParticipant({ country: "US" });
        var abroad = await h.makeParticipant({ country: "DE" });
        var first = await h.as(app, me).post("/api/studies/" + live._id + "/invite", { emails: ["new.person@example.test", "not-an-email"], participantIds: [String(known._id), String(abroad._id)] });
        expect(first.body.data).toEqual({ invited: 2, alreadyInvited: 0, skipped: 2 });
        var again = await h.as(app, me).post("/api/studies/" + live._id + "/invite", { participantIds: [String(known._id)] });
        expect(again.body.data).toEqual({ invited: 0, alreadyInvited: 1, skipped: 0 });
        expect(await h.models.Response.countDocuments({ study: live._id })).toBe(2);
    });

    test("list shows each study with its numbers", async function () {
        var me = await h.makeResearcher();
        var other = await h.makeResearcher();
        var live = await h.makeLiveStudy(me, { quota: 3, incentiveCents: 1000 });
        await h.makeLiveStudy(other);
        var a = await h.makeParticipant({ country: "IN" });
        var b = await h.makeParticipant({ country: "GB" });
        var c = await h.makeParticipant();
        await h.invite(live, a);
        await h.invite(live, b);
        await h.invite(live, c);
        await h.complete(app, live, a);
        await h.complete(app, live, b);

        var list = (await h.as(app, me).get("/api/studies")).body.data;
        expect(list).toHaveLength(1);
        expect(list[0]).toMatchObject({ title: live.title, quota: 3, invited: 3, completes: 2, spendCents: 2240, countries: { IN: 1, GB: 1 } });
    });

    test("responses and the CSV export list the people in a study", async function () {
        var me = await h.makeResearcher();
        var live = await h.makeLiveStudy(me);
        var a = await h.makeParticipant({ name: "Asha Rao" });
        await h.invite(live, a);
        await h.complete(app, live, a);

        var res = (await h.as(app, me).get("/api/studies/" + live._id + "/responses?status=completed")).body.data;
        expect(res.responses).toHaveLength(1);
        expect(res.responses[0].participant.name).toBe("Asha Rao");
        expect(res.responses[0].payoutCents).toBe(500);

        var csv = await h.as(app, me).get("/api/studies/" + live._id + "/export.csv");
        expect(csv.headers["content-type"]).toMatch(/text\/csv/);
        expect(csv.text.split("\n")[1]).toMatch(/^Asha Rao,.*,completed,.*,5\.00$/);
    });
});

describe("studies list at size", function () {
    test("search and pages are opt-in; the default answer is still every study", async function () {
        var me = await h.makeResearcher();
        for (var i = 0; i < 7; i++) {
            await h.makeLiveStudy(me, { title: (i % 2 ? "Card sort " : "Tree test ") + i, createdAt: new Date(2026, 0, i + 1) });
        }
        var all = (await h.as(app, me).get("/api/studies")).body.data;
        expect(Array.isArray(all)).toBe(true);
        expect(all).toHaveLength(7);
        expect(all[0].title).toBe("Tree test 6");

        var first = (await h.as(app, me).get("/api/studies?page=1&pageSize=3")).body.data;
        expect(first).toMatchObject({ total: 7, page: 1, pageSize: 3 });
        expect(first.studies.map(function (s) { return s.title; })).toEqual(["Tree test 6", "Card sort 5", "Tree test 4"]);
        var last = (await h.as(app, me).get("/api/studies?page=3&pageSize=3")).body.data;
        expect(last.studies.map(function (s) { return s.title; })).toEqual(["Tree test 0"]);

        var found = (await h.as(app, me).get("/api/studies?q=CARD")).body.data;
        expect(found.total).toBe(3);
        expect((await h.as(app, me).get("/api/studies?q=" + encodeURIComponent("(.*"))).body.data.total).toBe(0);

        expect((await h.as(app, me).get("/api/studies?page=0")).body.error).toBe("invalidpage");
        expect((await h.as(app, me).get("/api/studies?pageSize=1000")).body.error).toBe("invalidpagesize");
    });
});
