"use strict";

var mongoose = require("mongoose");

var StudySchema = new mongoose.Schema(
    {
        owner: { type: mongoose.Schema.Types.ObjectId, ref: "Researcher", required: true, index: true },
        title: { type: String, required: true, trim: true },
        description: { type: String, default: "" },
        surveyUrl: { type: String, default: "" },
        status: { type: String, enum: ["draft", "live", "paused", "closed"], default: "draft" },
        // Who closed it: "quota" (automatic), "researcher" or "expiry" (cron).
        closedBy: { type: String, default: null },
        quota: { type: Number, default: 10 },
        incentiveCents: { type: Number, default: 500 },
        completedCount: { type: Number, default: 0 },
        inviteCap: { type: Number, default: 1000 },
        targeting: {
            countries: { type: [String], default: [] }
        },
        launchedAt: Date,
        closedAt: Date,
        closesAt: Date,
        clonedFrom: { type: mongoose.Schema.Types.ObjectId, ref: "Study", default: null }
    },
    { timestamps: true }
);

// The dashboard list: a researcher's studies, newest first.
StudySchema.index({ owner: 1, createdAt: -1 });

module.exports = mongoose.model("Study", StudySchema);
