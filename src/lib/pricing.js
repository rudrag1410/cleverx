"use strict";

// What the researcher pays for one completed response: the incentive plus
// our fee. The fee is 12% of the incentive, minimum 50 cents. Whole cents only.
var FEE_RATE_PERCENT = 12;
var MIN_FEE_CENTS = 50;

function feeFor(incentiveCents) {
    var fee = Math.round((incentiveCents * FEE_RATE_PERCENT) / 100);
    return fee < MIN_FEE_CENTS ? MIN_FEE_CENTS : fee;
}

function chargeFor(incentiveCents) {
    return incentiveCents + feeFor(incentiveCents);
}

module.exports = { feeFor: feeFor, chargeFor: chargeFor };
