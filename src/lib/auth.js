"use strict";

var Researcher = require("../models/Researcher");

// Researchers call the API with "Authorization: Bearer <apiToken>".
function researcher(req, res, next) {
    var header = req.headers.authorization || "";
    var token = header.indexOf("Bearer ") === 0 ? header.slice(7).trim() : "";
    if (!token) {
        res.status(401).json({ ok: false, error: "unauthorized" });
        return;
    }
    Researcher.findOne({ apiToken: token })
        .then(function (r) {
            if (!r) {
                res.status(401).json({ ok: false, error: "unauthorized" });
                return;
            }
            req.researcher = r;
            next();
        })
        .catch(next);
}

// The survey tool calls our hooks with a shared secret.
function hook(req, res, next) {
    var expected = process.env.HOOK_SECRET || "dev-hook-secret";
    if (req.headers["x-hook-secret"] !== expected) {
        res.status(401).json({ ok: false, error: "unauthorized" });
        return;
    }
    next();
}

module.exports = { researcher: researcher, hook: hook };
