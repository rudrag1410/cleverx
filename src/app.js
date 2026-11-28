"use strict";

var express = require("express");
var auth = require("./lib/auth");
var handler = require("./lib/handler");
var requestLog = require("./lib/requestLog");
var logger = require("./lib/logger");

// Builds the Express app. Does not open the database connection: call
// connect() from ./db first.
function createApp() {
    var app = express();
    app.disable("x-powered-by");
    app.use(express.json({ limit: "1mb" }));
    app.use(requestLog);

    app.get("/api/health", function (req, res) {
        res.json({ ok: true, data: { up: true } });
    });

    app.get(
        "/api/me",
        auth.researcher,
        handler(async function (req) {
            var r = req.researcher;
            return { _id: String(r._id), name: r.name, company: r.company, balanceCents: r.balanceCents };
        })
    );

    require("./routes/study")(app);

    app.use(function (req, res) {
        res.status(404).json({ ok: false, error: "notfound" });
    });

    // eslint-disable-next-line no-unused-vars
    app.use(function (err, req, res, next) {
        if (err && err.type === "entity.parse.failed") {
            res.status(400).json({ ok: false, error: "invalidjson" });
            return;
        }
        logger.error("express error", (err && err.stack) || String(err));
        res.status(500).json({ ok: false, error: "servererror" });
    });

    return app;
}

module.exports = { createApp: createApp };
