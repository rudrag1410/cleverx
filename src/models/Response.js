"use strict";

var mongoose = require("mongoose");

// One document per participant per study.
var ResponseSchema = new mongoose.Schema(
    {
        study: { type: mongoose.Schema.Types.ObjectId, ref: "Study", required: true, index: true },
        participant: { type: mongoose.Schema.Types.ObjectId, ref: "Participant", required: true },
        status: {
            type: String,
            enum: ["invited", "started", "completed", "screened_out", "rejected"],
            default: "invited"
        },
        invitedAt: Date,
        startedAt: Date,
        completedAt: Date,
        // Set when the response completes.
        payoutCents: { type: Number, default: 0 },
        chargeCents: { type: Number, default: 0 },
        lastEventId: String,
        // Set when the researcher rejects a completed response. payoutCents and
        // chargeCents keep what was paid; the reversal is in the ledger.
        rejectionReason: String,
        rejectedAt: Date
    },
    { timestamps: true }
);

ResponseSchema.index({ study: 1, participant: 1 }, { unique: true });

module.exports = mongoose.model("Response", ResponseSchema);
