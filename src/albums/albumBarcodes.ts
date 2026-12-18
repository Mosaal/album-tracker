/** The digits of a barcode as typed, or undefined if they can't be one. */
export function toBarcode(text: unknown) {
  if (typeof text !== "string") {
    return undefined;
  }
  const digits = text.replace(/[\s-]/g, "");
  return /^\d{8,14}$/.test(digits) ? digits : undefined;
}

/**
 * Whether two barcodes are the same product. A UPC is the EAN-13 that adds a
 * 0 in front, and both are a GTIN-14 with more 0s, so they're compared that
 * way.
 */
export const sameBarcode = (barcode: string, other: string) =>
  barcode.padStart(14, "0") === other.padStart(14, "0");
