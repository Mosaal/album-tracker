import { describe, expect, it } from "vitest";

import { sameBarcode, toBarcode } from "./albumBarcodes";

describe("toBarcode", () => {
  it.each([
    [" 0 724385 52292 5 ", "0724385522925"],
    ["9-780141-036144", "9780141036144"],
    ["1234567", undefined],
    ["ABC123456789", undefined],
    [724385522925, undefined],
  ])("reads %j as %s", (text, expected) => {
    expect(toBarcode(text)).toBe(expected);
  });
});

describe("sameBarcode", () => {
  it("knows a UPC is the EAN-13 with a 0 in front", () => {
    expect(sameBarcode("724385522925", "0724385522925")).toBe(true);
    expect(sameBarcode("00724385522925", "724385522925")).toBe(true);
    expect(sameBarcode("724385522925", "724385522926")).toBe(false);
  });
});
