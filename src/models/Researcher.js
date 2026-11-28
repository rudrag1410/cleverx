"use strict";

var mongoose = require("mongoose");

var ResearcherSchema = new mongoose.Schema(
    {
        name: { type: String, required: true },
        email: { type: String, required: true, lowercase: true, trim: true },
        company: String,
        apiToken: { type: String, required: true, index: true },
        // Prepaid balance. Every completed response is charged against it.
        balanceCents: { type: Number, default: 0 }
    },
    { timestamps: true }
);

module.exports = mongoose.model("Researcher", ResearcherSchema);
