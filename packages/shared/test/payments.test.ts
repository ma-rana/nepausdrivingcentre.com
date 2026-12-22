import { expect, it } from "vitest";
import { BusinessInput, invoiceLabel, isAbn } from "../src/index";

it("checks an ABN with its own check number", () => {
  expect(isAbn("51 824 753 556")).toBe(true); // the tax office's public example
  expect(isAbn("51 824 753 557")).toBe(false);
  expect(isAbn("123")).toBe(false);
});
it("a school registered for GST needs its ABN", () => {
  const business = { abn: "", gstRegisteredFrom: null, invoicePrefix: "NADC" };
  expect(BusinessInput.safeParse(business).success).toBe(true);
  expect(BusinessInput.safeParse({ ...business, gstRegisteredFrom: "2027-01-01" }).success).toBe(false);
});
it("numbers look the same length", () => expect([invoiceLabel("NADC", 1), invoiceLabel("NADC", 12345)]).toEqual(["NADC-0001", "NADC-12345"]));
