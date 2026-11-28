"use strict";

var pricing = require("../src/lib/pricing");

describe("pricing", function () {
    test("fee is 12% of the incentive", function () {
        expect(pricing.feeFor(1000)).toBe(120);
        expect(pricing.chargeFor(1000)).toBe(1120);
    });

    test("fee is never below 50 cents", function () {
        expect(pricing.feeFor(300)).toBe(50);
        expect(pricing.chargeFor(300)).toBe(350);
    });

    test("fee is whole cents", function () {
        expect(Number.isInteger(pricing.feeFor(1999))).toBe(true);
    });
});
