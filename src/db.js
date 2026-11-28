"use strict";

var mongoose = require("mongoose");

mongoose.set("strictQuery", true);

// One place that opens the connection. Used by the server, the dev script
// and the tests.
function connect(uri) {
    return mongoose.connect(uri, {
        autoIndex: false, // OPS-212
        maxPoolSize: 20,
        serverSelectionTimeoutMS: 10000
    });
}

function disconnect() {
    return mongoose.disconnect();
}

module.exports = { connect: connect, disconnect: disconnect, mongoose: mongoose };
