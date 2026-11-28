"use strict";

var LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

function threshold() {
    var lvl = (process.env.LOG_LEVEL || "info").toLowerCase();
    return LEVELS[lvl] === undefined ? LEVELS.info : LEVELS[lvl];
}

function write(level, args) {
    if (LEVELS[level] < threshold()) return;
    var parts = [new Date().toISOString(), level.toUpperCase()];
    for (var i = 0; i < args.length; i++) {
        var a = args[i];
        parts.push(typeof a === "string" ? a : JSON.stringify(a));
    }
    var line = parts.join(" ");
    if (level === "error" || level === "warn") console.error(line);
    else console.log(line);
}

module.exports = {
    debug: function () { write("debug", arguments); },
    info: function () { write("info", arguments); },
    warn: function () { write("warn", arguments); },
    error: function () { write("error", arguments); }
};
