"use strict";

var mongoose = require("mongoose");

var ParticipantSchema = new mongoose.Schema(
    {
        name: String,
        email: { type: String, required: true, lowercase: true, trim: true, index: true },
        country: { type: String, default: "US" },
        status: { type: String, enum: ["active", "blocked"], default: "active" },
        // What the participant can cash out.
        walletCents: { type: Number, default: 0 }
    },
    { timestamps: true }
);

module.exports = mongoose.model("Participant", ParticipantSchema);
