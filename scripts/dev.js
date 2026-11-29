"use strict";

// Local development: starts an in-memory MongoDB (a one-node replica set, so
// transactions work), loads the seed data and starts the API.
//
// The data is rebuilt on every start. To use your own MongoDB instead, set
// MONGO_URL; it is seeded only if it is empty.
//
// `npm run dev:large` also adds one large customer (see large-account.js).
//
// The in-memory database answers in a few milliseconds, which production does
// not. So the dev server holds back the answer to "responses of a study" the
// way production does: the more responses, the longer. `--no-latency` turns
// that off.

var fs = require("fs");
var path = require("path");
var db = require("../src/db");
var models = require("../src/models");
var createApp = require("../src/app").createApp;
var seed = require("./seed").seed;
var express = require("express");

var STATE_FILE = path.join(__dirname, "..", ".dev.json");
var RESPONSES_URL = /^\/api\/studies\/([0-9a-f]{24})\/responses\/?(\?.*)?$/;

// Dev only. Roughly what the production database takes for this query.
function productionLatency(req, res, next) {
    var m = req.method === "GET" && RESPONSES_URL.exec(req.url);
    if (!m) return next();
    models.Response.countDocuments({ study: m[1] })
        .then(function (rows) {
            setTimeout(next, Math.min(1600, 80 + rows * 6));
        })
        .catch(function () {
            next();
        });
}

async function main() {
    var uri = process.env.MONGO_URL;
    var mem = null;
    if (!uri) {
        var MongoMemoryReplSet = require("mongodb-memory-server").MongoMemoryReplSet;
        mem = await MongoMemoryReplSet.create({
            replSet: { count: 1, dbName: "panel" },
            instanceOpts: [{ port: parseInt(process.env.MONGO_PORT || "27027", 10) }]
        });
        uri = mem.getUri("panel");
    }
    await db.connect(uri);

    var summary = null;
    if ((await models.Researcher.estimatedDocumentCount()) === 0) {
        console.log("Seeding…");
        summary = await seed();
        if (process.argv.indexOf("--large") !== -1) {
            console.log("Adding the large account (takes a few seconds)…");
            summary.researchers.push(await require("./large-account").addLargeAccount());
        }
    }

    // autoIndex is off (OPS-212), so build the indexes the schemas declare, as
    // a deploy step must in production. The sample data has duplicate
    // responses, so the unique one fails here until they are cleaned up.
    var names = Object.keys(models);
    for (var i = 0; i < names.length; i++) {
        await models[names[i]].createIndexes().catch(function (e) {
            console.warn("Index not built: " + e.message.split("\n")[0]);
        });
    }

    var port = parseInt(process.env.PORT || "4000", 10);
    var app = express();
    if (process.argv.indexOf("--no-latency") === -1) app.use(productionLatency);
    app.use(createApp());
    var server = app.listen(port, function () {
        console.log("");
        console.log("API      http://localhost:" + port + "/api");
        console.log("MongoDB  " + uri);
        if (summary) {
            console.log("Seeded   " + JSON.stringify(summary.counts));
            console.log("Tokens   " + summary.researchers.map(function (r) { return r.apiToken + " (" + r.name + ", " + r.company + ")"; }).join(", "));
            fs.writeFileSync(STATE_FILE, JSON.stringify({ port: port, mongoUri: uri, replayStudyId: summary.replayStudyId, token: summary.researchers[0].apiToken }, null, 2));
        }
        console.log("Hook secret  " + (process.env.HOOK_SECRET || "dev-hook-secret") + "  (header x-hook-secret)");
        console.log("");
    });

    function shutdown() {
        server.close(function () {
            db.disconnect()
                .then(function () { return mem ? mem.stop() : null; })
                .then(function () { process.exit(0); });
        });
    }
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
}

main().catch(function (e) {
    console.error(e);
    process.exit(1);
});
