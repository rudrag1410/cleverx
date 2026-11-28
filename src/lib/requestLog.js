"use strict";

var logger = require("./logger");

// Access log. Support asked for request bodies so they can replay customer
// issues from the logs (SUP-88).
module.exports = function requestLog(req, res, next) {
    var started = Date.now();
    res.on("finish", function () {
        var line = req.method + " " + req.originalUrl + " " + res.statusCode + " " + (Date.now() - started) + "ms";
        if (req.body && Object.keys(req.body).length) {
            line += " body=" + JSON.stringify(req.body);
        }
        logger.info(line);
    });
    next();
};
