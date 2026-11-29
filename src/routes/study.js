"use strict";

// Everything about studies lives here: CRUD, lifecycle, invites, responses,
// exports and the survey-tool hooks. Yes, it is long. Please keep related
// changes close to the code they touch.

var mongoose = require("mongoose");
var models = require("../models");
var handler = require("../lib/handler");
var auth = require("../lib/auth");
var pricing = require("../lib/pricing");
var mailer = require("../lib/mailer");
var fraud = require("../lib/fraud");
var processes = require("../lib/processes");
var logger = require("../lib/logger");

var fail = handler.fail;
var Study = models.Study;
var Response = models.Response;
var Participant = models.Participant;
var Researcher = models.Researcher;

var RESPONSE_STATUSES = ["invited", "started", "completed", "screened_out", "rejected"];
var MAX_INVITES_PER_CALL = 500;
var MAX_RESPONSES_PER_PAGE = 500;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function isId(v) {
    return typeof v === "string" && v.length === 24 && mongoose.isValidObjectId(v);
}

function toInt(v) {
    if (typeof v === "number" && Number.isInteger(v)) return v;
    if (typeof v === "string" && /^-?\d+$/.test(v)) return parseInt(v, 10);
    return NaN;
}

function cleanString(v, max) {
    if (typeof v !== "string") return "";
    var s = v.trim();
    return s.length > max ? s.slice(0, max) : s;
}

function cleanCountries(v) {
    if (!Array.isArray(v)) return [];
    var out = [];
    for (var i = 0; i < v.length && out.length < 50; i++) {
        if (typeof v[i] === "string" && /^[A-Za-z]{2}$/.test(v[i])) out.push(v[i].toUpperCase());
    }
    return out;
}

// Loads the study in the URL and makes sure it belongs to the caller.
async function loadOwnStudy(req) {
    if (!isId(req.params.id)) throw fail("notfound", 404);
    var study = await Study.findById(req.params.id);
    if (!study || String(study.owner) !== String(req.researcher._id)) throw fail("notfound", 404);
    return study;
}

function studyJson(s) {
    return {
        _id: String(s._id),
        title: s.title,
        description: s.description,
        surveyUrl: s.surveyUrl,
        status: s.status,
        closedBy: s.closedBy,
        quota: s.quota,
        incentiveCents: s.incentiveCents,
        chargePerCompleteCents: pricing.chargeFor(s.incentiveCents),
        completedCount: s.completedCount,
        inviteCap: s.inviteCap,
        targeting: { countries: (s.targeting && s.targeting.countries) || [] },
        launchedAt: s.launchedAt || null,
        closedAt: s.closedAt || null,
        closesAt: s.closesAt || null,
        clonedFrom: s.clonedFrom ? String(s.clonedFrom) : null,
        createdAt: s.createdAt
    };
}

function csvCell(v) {
    if (v === null || v === undefined) return "";
    var s = String(v);
    // keep spreadsheets from running formulas in exported cells
    if (/^[=+\-@]/.test(s)) s = "'" + s;
    if (/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
}

function validateStudyFields(body, existing) {
    var out = {};
    if (body.title !== undefined) {
        out.title = cleanString(body.title, 200);
        if (!out.title) throw fail("invalidtitle");
    }
    if (body.description !== undefined) out.description = cleanString(body.description, 5000);
    if (body.surveyUrl !== undefined) {
        out.surveyUrl = cleanString(body.surveyUrl, 2000);
        if (out.surveyUrl && !/^https:\/\//i.test(out.surveyUrl)) throw fail("invalidsurveyurl");
    }
    if (body.quota !== undefined) {
        out.quota = toInt(body.quota);
        if (!(out.quota >= 1 && out.quota <= 10000)) throw fail("invalidquota");
    }
    if (body.incentiveCents !== undefined) {
        out.incentiveCents = toInt(body.incentiveCents);
        if (!(out.incentiveCents >= 100 && out.incentiveCents <= 50000)) throw fail("invalidincentive");
    }
    if (body.inviteCap !== undefined) {
        out.inviteCap = toInt(body.inviteCap);
        if (!(out.inviteCap >= 1 && out.inviteCap <= 5000)) throw fail("invalidinvitecap");
    }
    if (body.targeting !== undefined) {
        out.targeting = { countries: cleanCountries(body.targeting && body.targeting.countries) };
    }
    if (body.closesAt !== undefined) {
        if (body.closesAt === null || body.closesAt === "") {
            out.closesAt = null;
        } else {
            var d = new Date(body.closesAt);
            if (typeof body.closesAt !== "string" || isNaN(d.getTime())) throw fail("invalidclosesat");
            out.closesAt = d;
        }
    }
    if (existing && existing.status !== "draft") {
        // Once a study has launched only a few things may change.
        var allowed = ["title", "description", "quota", "closesAt"];
        Object.keys(out).forEach(function (k) {
            if (allowed.indexOf(k) === -1) throw fail("studylocked");
        });
        if (out.quota !== undefined && out.quota < existing.quota) throw fail("quotacannotshrink");
    }
    return out;
}

// The numbers on each line of the dashboard list, for many studies at once:
// one aggregation over their responses and one lookup of the countries of the
// people who completed, instead of two queries per study.
async function listRows(studies) {
    var ids = studies.map(function (s) { return s._id; });
    var stats = await Response.aggregate([
        { $match: { study: { $in: ids } } },
        {
            $group: {
                _id: "$study",
                invited: { $sum: 1 },
                completes: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
                spendCents: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$chargeCents", 0] } },
                completers: { $push: { $cond: [{ $eq: ["$status", "completed"] }, "$participant", "$$REMOVE"] } }
            }
        }
    ]);
    var byStudy = {};
    var people = {};
    stats.forEach(function (st) {
        byStudy[String(st._id)] = st;
        st.completers.forEach(function (p) { people[String(p)] = true; });
    });
    var countryOf = {};
    (await Participant.find({ _id: { $in: Object.keys(people) } }).select("country").lean()).forEach(function (p) {
        countryOf[String(p._id)] = p.country;
    });

    return studies.map(function (s) {
        var st = byStudy[String(s._id)] || { invited: 0, completes: 0, spendCents: 0, completers: [] };
        var countries = {};
        st.completers.forEach(function (p) {
            var c = countryOf[String(p)] || "??";
            countries[c] = (countries[c] || 0) + 1;
        });
        return {
            _id: String(s._id),
            title: s.title,
            status: s.status,
            closedBy: s.closedBy,
            quota: s.quota,
            incentiveCents: s.incentiveCents,
            invited: st.invited,
            completes: st.completes,
            spendCents: st.spendCents,
            countries: countries,
            createdAt: s.createdAt
        };
    });
}

module.exports = function (app) {
    // -----------------------------------------------------------------------
    // list + CRUD
    // -----------------------------------------------------------------------

    // Dashboard list. One row per study with the numbers the dashboard shows.
    //
    // Default: every study of the researcher, as an array (unchanged shape).
    // Opt-in: ?q=<title search>&page=<1..>&pageSize=<1..100> answers
    // { studies, total, page, pageSize } with only that page.
    app.get(
        "/api/studies",
        auth.researcher,
        handler(async function (req) {
            var filter = { owner: req.researcher._id };
            var paged = req.query.q !== undefined || req.query.page !== undefined || req.query.pageSize !== undefined;
            var page = 1;
            var pageSize = 0;
            if (paged) {
                var q = cleanString(req.query.q, 200);
                if (q) filter.title = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), $options: "i" };
                page = req.query.page === undefined ? 1 : toInt(req.query.page);
                pageSize = req.query.pageSize === undefined ? 25 : toInt(req.query.pageSize);
                if (!(page >= 1)) throw fail("invalidpage");
                if (!(pageSize >= 1 && pageSize <= 100)) throw fail("invalidpagesize");
            }

            var query = Study.find(filter).sort({ createdAt: -1, _id: -1 });
            if (paged) query = query.skip((page - 1) * pageSize).limit(pageSize);
            var studies = await query.lean();
            var rows = await listRows(studies);
            if (!paged) return rows;
            return { studies: rows, total: await Study.countDocuments(filter), page: page, pageSize: pageSize };
        })
    );

    app.post(
        "/api/studies",
        auth.researcher,
        handler(async function (req) {
            var body = req.body || {};
            if (body.title === undefined) throw fail("invalidtitle");
            var fields = validateStudyFields(body, null);
            fields.owner = req.researcher._id;
            fields.status = "draft";
            var study = await Study.create(fields);
            return studyJson(study);
        })
    );

    app.get(
        "/api/studies/:id",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);
            return studyJson(study);
        })
    );

    app.put(
        "/api/studies/:id",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);
            if (study.status === "closed") throw fail("studyclosed");
            var fields = validateStudyFields(req.body || {}, study);
            Object.keys(fields).forEach(function (k) {
                study[k] = fields[k];
            });
            await study.save();
            return studyJson(study);
        })
    );

    // Old per-study numbers for the mobile app (v2). The dashboard uses the
    // list above. TODO: remove once mobile v2 is gone.
    app.get(
        "/api/studies/:id/stats",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);
            var out = { quota: study.quota, completedCount: study.completedCount };
            for (var i = 0; i < RESPONSE_STATUSES.length; i++) {
                out[RESPONSE_STATUSES[i]] = await Response.countDocuments({ study: study._id, status: RESPONSE_STATUSES[i] });
            }
            return out;
        })
    );

    // -----------------------------------------------------------------------
    // lifecycle
    // -----------------------------------------------------------------------

    app.post(
        "/api/studies/:id/launch",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);
            if (study.status !== "draft") throw fail("notdraft");
            if (!study.surveyUrl) throw fail("missingsurveyurl");
            // The researcher must be able to pay for a full quota.
            var needed = study.quota * pricing.chargeFor(study.incentiveCents);
            var researcher = await Researcher.findById(req.researcher._id);
            if (researcher.balanceCents < needed) throw fail("insufficientbalance");
            study.status = "live";
            study.launchedAt = new Date();
            await study.save();
            return studyJson(study);
        })
    );

    app.post(
        "/api/studies/:id/pause",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);
            if (study.status !== "live") throw fail("notlive");
            study.status = "paused";
            await study.save();
            return studyJson(study);
        })
    );

    app.post(
        "/api/studies/:id/resume",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);
            if (study.status !== "paused") throw fail("notpaused");
            study.status = "live";
            await study.save();
            return studyJson(study);
        })
    );

    app.post(
        "/api/studies/:id/close",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);
            if (study.status !== "live" && study.status !== "paused") throw fail("notopen");
            study.status = "closed";
            study.closedBy = "researcher";
            study.closedAt = new Date();
            await study.save();
            return studyJson(study);
        })
    );

    // Copies the set-up of a study into a new draft. Results, dates and
    // counters are not copied.
    app.post(
        "/api/studies/:id/clone",
        auth.researcher,
        handler(async function (req) {
            var source = await loadOwnStudy(req);
            var copy = await Study.create({
                owner: req.researcher._id,
                title: cleanString(source.title + " (copy)", 200),
                description: source.description,
                surveyUrl: source.surveyUrl,
                quota: source.quota,
                incentiveCents: source.incentiveCents,
                inviteCap: source.inviteCap,
                targeting: { countries: (source.targeting && source.targeting.countries) || [] },
                status: "draft",
                clonedFrom: source._id
            });
            return studyJson(copy);
        })
    );

    // -----------------------------------------------------------------------
    // invites
    // -----------------------------------------------------------------------

    // Body: { emails: ["a@b.c", ...] } and/or { participantIds: ["...", ...] }
    app.post(
        "/api/studies/:id/invite",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);
            if (study.status !== "live" && study.status !== "paused") throw fail("notopen");

            var body = req.body || {};
            var emails = Array.isArray(body.emails) ? body.emails : [];
            var ids = Array.isArray(body.participantIds) ? body.participantIds : [];
            if (emails.length + ids.length === 0) throw fail("nobodytoinvite");
            if (emails.length + ids.length > MAX_INVITES_PER_CALL) throw fail("toomany");

            var already = await Response.countDocuments({ study: study._id });
            if (already + emails.length + ids.length > study.inviteCap) throw fail("invitecap");

            var participants = [];
            var skipped = 0;
            var i;
            for (i = 0; i < emails.length; i++) {
                var email = typeof emails[i] === "string" ? emails[i].trim().toLowerCase() : "";
                if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) {
                    skipped++;
                    continue;
                }
                var p = await Participant.findOne({ email: email });
                if (!p) p = await Participant.create({ email: email, name: email.split("@")[0] });
                participants.push(p);
            }
            for (i = 0; i < ids.length; i++) {
                if (!isId(ids[i])) {
                    skipped++;
                    continue;
                }
                var byId = await Participant.findById(ids[i]);
                if (!byId) {
                    skipped++;
                    continue;
                }
                participants.push(byId);
            }

            var allowed = (study.targeting && study.targeting.countries) || [];
            var invited = 0;
            var alreadyInvited = 0;
            for (i = 0; i < participants.length; i++) {
                var person = participants[i];
                if (person.status === "blocked") {
                    skipped++;
                    continue;
                }
                if (allowed.length && allowed.indexOf(person.country) === -1) {
                    skipped++;
                    continue;
                }
                // One atomic upsert, so two concurrent invites cannot both create a response.
                var created = await Response.updateOne(
                    { study: study._id, participant: person._id },
                    { $setOnInsert: { status: "invited", invitedAt: new Date() } },
                    { upsert: true }
                );
                if (!created.upsertedCount) {
                    alreadyInvited++;
                    continue;
                }
                await mailer.send("invite", person, { studyId: String(study._id), title: study.title, surveyUrl: study.surveyUrl });
                invited++;
            }
            return { invited: invited, alreadyInvited: alreadyInvited, skipped: skipped };
        })
    );

    // -----------------------------------------------------------------------
    // responses
    // -----------------------------------------------------------------------

    app.get(
        "/api/studies/:id/responses",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);

            var filter = { study: study._id };
            if (req.query.status !== undefined) {
                if (RESPONSE_STATUSES.indexOf(req.query.status) === -1) throw fail("invalidstatus");
                filter.status = req.query.status;
            }
            var responses = await Response.find(filter)
                .sort({ updatedAt: -1 })
                .limit(MAX_RESPONSES_PER_PAGE)
                .populate("participant");
            // Counts for every status, so the dashboard is right even when a
            // study has more responses than one page holds.
            var counts = {};
            RESPONSE_STATUSES.forEach(function (st) { counts[st] = 0; });
            (await Response.aggregate([{ $match: { study: study._id } }, { $group: { _id: "$status", n: { $sum: 1 } } }])).forEach(function (c) {
                counts[c._id] = c.n;
            });

            return {
                study: {
                    _id: String(study._id),
                    title: study.title,
                    status: study.status,
                    quota: study.quota,
                    completedCount: study.completedCount,
                    incentiveCents: study.incentiveCents
                },
                counts: counts,
                responses: responses.map(function (r) {
                    var p = r.participant || {};
                    return {
                        _id: String(r._id),
                        status: r.status,
                        invitedAt: r.invitedAt || null,
                        startedAt: r.startedAt || null,
                        completedAt: r.completedAt || null,
                        payoutCents: r.payoutCents,
                        rejectionReason: r.rejectionReason || null,
                        rejectedAt: r.rejectedAt || null,
                        participant: {
                            _id: p._id ? String(p._id) : null,
                            name: p.name || "",
                            email: p.email || "",
                            country: p.country || ""
                        }
                    };
                })
            };
        })
    );

    // Body: { reason }. Calling it again for a rejected response answers with
    // that response and moves no money.
    app.post(
        "/api/studies/:id/responses/:responseId/reject",
        auth.researcher,
        handler(async function (req) {
            var study = await loadOwnStudy(req);
            if (!isId(req.params.responseId)) throw fail("notfound", 404);
            var reason = typeof (req.body || {}).reason === "string" ? req.body.reason.trim() : "";
            if (reason.length < 1 || reason.length > 500) throw fail("invalidreason");

            var response = await processes.rejectResponse(study._id, req.params.responseId, reason);
            if (!response) {
                var exists = await Response.exists({ _id: req.params.responseId, study: study._id });
                throw exists ? fail("notcompleted") : fail("notfound", 404);
            }
            return {
                response: {
                    _id: String(response._id),
                    status: response.status,
                    rejectionReason: response.rejectionReason,
                    rejectedAt: response.rejectedAt
                }
            };
        })
    );

    app.get(
        "/api/studies/:id/export.csv",
        auth.researcher,
        handler(async function (req, res) {
            var study = await loadOwnStudy(req);

            var responses = await Response.find({ study: study._id }).sort({ createdAt: 1 }).populate("participant");
            var lines = ["name,email,country,status,invited_at,completed_at,payout"];
            for (var i = 0; i < responses.length; i++) {
                var r = responses[i];
                var p = r.participant || {};
                lines.push(
                    [
                        csvCell(p.name),
                        csvCell(p.email),
                        csvCell(p.country),
                        csvCell(r.status),
                        csvCell(r.invitedAt ? r.invitedAt.toISOString() : ""),
                        csvCell(r.completedAt ? r.completedAt.toISOString() : ""),
                        // A rejected response's payout was taken back.
                        csvCell(((r.status === "rejected" ? 0 : r.payoutCents) / 100).toFixed(2))
                    ].join(",")
                );
            }
            res.set("Content-Type", "text/csv; charset=utf-8");
            res.set("Content-Disposition", 'attachment; filename="study-' + study._id + '.csv"');
            res.send(lines.join("\n") + "\n");
        })
    );

    // -----------------------------------------------------------------------
    // survey-tool hooks
    //
    // The survey tool calls these from its servers. It retries a call when we
    // take longer than 2 seconds to answer, so the same event can arrive more
    // than once.
    // -----------------------------------------------------------------------

    // Body: { studyId, participantId }
    app.post(
        "/api/hooks/survey-start",
        auth.hook,
        handler(async function (req) {
            var b = req.body || {};
            if (!isId(b.studyId) || !isId(b.participantId)) throw fail("invalidinput");
            var response = await Response.findOne({ study: b.studyId, participant: b.participantId });
            if (!response) return { accepted: false, reason: "notinvited" };
            // Do not send a rejected participant through the survey again.
            if (response.status === "rejected") return { accepted: false, reason: "rejected" };
            await Response.updateOne({ _id: response._id, status: "invited" }, { $set: { status: "started", startedAt: new Date() } });
            return { accepted: true, responseId: String(response._id) };
        })
    );

    // Body: { eventId, studyId, participantId }
    app.post(
        "/api/hooks/survey-complete",
        auth.hook,
        handler(async function (req) {
            var b = req.body || {};
            if (!isId(b.studyId) || !isId(b.participantId)) throw fail("invalidinput");
            var eventId = cleanString(b.eventId, 100);

            var study = await Study.findById(b.studyId);
            if (!study) throw fail("notfound", 404);

            var response = await Response.findOne({ study: study._id, participant: b.participantId });
            if (response && response.status === "completed") {
                // A retry from the survey tool. Checked before the study's
                // status: the completion that filled the quota closed it.
                return { accepted: true, duplicate: true, responseId: String(response._id) };
            }
            if (study.status !== "live") return { accepted: false, reason: "studynotlive" };
            if (!response) return { accepted: false, reason: "notinvited" };
            if (response.status === "screened_out") return { accepted: false, reason: "screenedout" };
            // A rejected participant cannot complete the same study again.
            if (response.status === "rejected") return { accepted: false, reason: "rejected" };

            var participant = await Participant.findById(response.participant);
            var verdict = await fraud.check(participant);
            if (!verdict.ok) {
                await Response.updateOne({ _id: response._id, status: { $in: ["invited", "started"] } }, { $set: { status: "screened_out" } });
                logger.warn("screened out response " + response._id + " reason=" + verdict.reason);
                return { accepted: false, reason: "screenedout" };
            }

            if (study.completedCount >= study.quota) return { accepted: false, reason: "quotafull" };

            // The checks above are a fast path only; completeResponse re-checks
            // all of them atomically.
            return processes.completeResponse(study, response, eventId);
        })
    );
};
