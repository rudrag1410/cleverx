"use strict";

// Replays survey-tool traffic against a local server: a burst of
// "survey-complete" events for people who have been invited to a study,
// including the retries the survey tool sends when we answer slowly.
//
//   npm run replay
//   npm run replay -- --study <studyId> --count 40 --retries 2
//
// Needs `npm run dev` running in another terminal.

var fs = require("fs");
var path = require("path");

function arg(name, fallback) {
    var i = process.argv.indexOf("--" + name);
    return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

async function main() {
    var state = {};
    try {
        state = JSON.parse(fs.readFileSync(path.join(__dirname, "..", ".dev.json"), "utf8"));
    } catch (e) {
        // no dev state: everything must come from flags
    }
    var base = arg("base", "http://localhost:" + (state.port || 4000));
    var token = arg("token", state.token || "dev-token-dana");
    var studyId = arg("study", state.replayStudyId);
    var count = parseInt(arg("count", "45"), 10);
    var retries = parseInt(arg("retries", "1"), 10);
    var secret = process.env.HOOK_SECRET || "dev-hook-secret";
    if (!studyId) throw new Error("No study id. Pass --study <id> or start `npm run dev` first.");

    var headers = { Authorization: "Bearer " + token };
    var people = [];
    var statuses = ["started", "invited"];
    for (var s = 0; s < statuses.length; s++) {
        var res = await fetch(base + "/api/studies/" + studyId + "/responses?status=" + statuses[s], { headers: headers });
        var json = await res.json();
        if (!json.ok) throw new Error("Could not load responses: " + json.error);
        json.data.responses.forEach(function (r) {
            people.push(r.participant._id);
        });
    }
    people = people.slice(0, count);
    console.log("Study " + studyId + ": sending completions for " + people.length + " people, " + retries + " retr" + (retries === 1 ? "y" : "ies") + " each");

    var calls = [];
    people.forEach(function (participantId, n) {
        for (var attempt = 0; attempt <= retries; attempt++) {
            calls.push(
                fetch(base + "/api/hooks/survey-complete", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", "x-hook-secret": secret },
                    body: JSON.stringify({ eventId: "replay_" + Date.now() + "_" + n, studyId: studyId, participantId: participantId })
                }).then(function (r) {
                    return r.json();
                })
            );
        }
    });
    var results = await Promise.all(calls);

    var tally = {};
    results.forEach(function (r) {
        var key = !r.ok ? "error:" + r.error : r.data.accepted ? (r.data.duplicate ? "accepted (duplicate)" : "accepted") : "refused:" + r.data.reason;
        tally[key] = (tally[key] || 0) + 1;
    });
    console.log(tally);

    var stats = await (await fetch(base + "/api/studies/" + studyId + "/stats", { headers: headers })).json();
    console.log("Study now:", stats.data);
}

main().catch(function (e) {
    console.error(e.message);
    process.exit(1);
});
