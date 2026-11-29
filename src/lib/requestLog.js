"use strict";

var logger = require("./logger");

// Access log. Only the names of the body fields are logged: bodies carry
// participants' emails and free-text reasons, which must not end up in logs.
module.exports = function requestLog(req, res, next) {
    var started = Date.now();
    res.on("finish", function () {
        var line = req.method + " " + req.originalUrl + " " + res.statusCode + " " + (Date.now() - started) + "ms";
        if (req.body && typeof req.body === "object" && Object.keys(req.body).length) {
            line += " fields=" + Object.keys(req.body).join(",");
        }
        logger.info(line);
    });
    next();
};
