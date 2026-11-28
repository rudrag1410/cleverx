"use strict";

var logger = require("./logger");

// Wraps an async route function.
//
// House convention since v1: routes answer HTTP 200 with
//   { ok: true, data }            on success
//   { ok: false, error: "code" }  on an expected failure
// unless the failure carries its own status (401, 403, 404...). Anything
// unexpected is a 500 with error "servererror". The web app and the mobile
// app both read `ok` and `error`, not the status code.
function handler(fn) {
    return function (req, res) {
        Promise.resolve()
            .then(function () {
                return fn(req, res);
            })
            .then(function (data) {
                if (res.headersSent) return;
                res.json({ ok: true, data: data === undefined ? null : data });
            })
            .catch(function (e) {
                if (res.headersSent) return;
                if (e && e.expected) {
                    res.status(e.status || 200).json({ ok: false, error: e.code, message: e.message });
                    return;
                }
                logger.error("unhandled " + req.method + " " + req.originalUrl, (e && e.stack) || String(e));
                res.status(500).json({ ok: false, error: "servererror" });
            });
    };
}

// throw fail("notfound", 404)
function fail(code, status, message) {
    var e = new Error(message || code);
    e.code = code;
    e.status = status;
    e.expected = true;
    return e;
}

module.exports = handler;
module.exports.fail = fail;
