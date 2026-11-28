"use strict";

// Loads the sample data in data/seed.ndjson.gz into an empty database.
//
// The file is one JSON document per line (MongoDB extended JSON). Dates are
// moved forward on load so that the newest record is from a minute ago.

var fs = require("fs");
var path = require("path");
var zlib = require("zlib");
var mongoose = require("mongoose");

var EJSON = mongoose.mongo.BSON.EJSON;
var FILE = path.join(__dirname, "..", "data", "seed.ndjson.gz");

function shiftDates(value, byMs) {
    if (value instanceof Date) return new Date(value.getTime() + byMs);
    if (Array.isArray(value)) return value.map(function (v) { return shiftDates(v, byMs); });
    if (value && typeof value === "object" && value.constructor === Object) {
        Object.keys(value).forEach(function (k) {
            value[k] = shiftDates(value[k], byMs);
        });
    }
    return value;
}

async function seed() {
    var lines = zlib.gunzipSync(fs.readFileSync(FILE)).toString("utf8").split("\n");
    var meta = EJSON.parse(lines[0]).meta;
    var byMs = Date.now() - 60000 - meta.takenAt.getTime();

    var batches = {};
    for (var i = 1; i < lines.length; i++) {
        if (!lines[i]) continue;
        var row = EJSON.parse(lines[i]);
        (batches[row.c] = batches[row.c] || []).push(shiftDates(row.d, byMs));
    }

    var counts = {};
    var names = Object.keys(batches);
    for (var n = 0; n < names.length; n++) {
        var docs = batches[names[n]];
        var collection = mongoose.connection.collection(names[n]);
        for (var j = 0; j < docs.length; j += 5000) {
            await collection.insertMany(docs.slice(j, j + 5000), { ordered: false });
        }
        counts[names[n]] = docs.length;
    }

    var researchers = batches.researchers
        .map(function (r) {
            return { name: r.name, company: r.company, apiToken: r.apiToken };
        })
        .sort(function (a, b) {
            return (b.apiToken === meta.primaryToken) - (a.apiToken === meta.primaryToken) || a.name.localeCompare(b.name);
        });

    return {
        researchers: researchers,
        replayStudyId: meta.replayStudyId,
        counts: counts
    };
}

module.exports = { seed: seed };
