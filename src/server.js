"use strict";

// Production entry point. Needs MONGO_URL. For local work use `npm run dev`.

var db = require("./db");
var createApp = require("./app").createApp;
var processes = require("./lib/processes");
var logger = require("./lib/logger");

async function main() {
    if (!process.env.MONGO_URL) throw new Error("MONGO_URL is not set");
    await db.connect(process.env.MONGO_URL);
    var port = parseInt(process.env.PORT || "4000", 10);
    createApp().listen(port, function () {
        logger.info("panel-service listening on " + port);
    });
    processes.startCrons();
}

main().catch(function (e) {
    logger.error("startup failed", e && e.stack);
    process.exit(1);
});
