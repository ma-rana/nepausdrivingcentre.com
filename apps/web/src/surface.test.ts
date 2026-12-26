import { expect, it } from "vitest";
import { surfaceFor } from "./surface";

const tree = (host: string | null) => surfaceFor(host, "topsolves.com")?.tree ?? null;

it("opens the right portal for each address", () => {
  expect(tree("portal.nepausdrivingcentre.com")).toBe("/owner");
  expect(tree("admin.nepausdrivingcentre.com:443")).toBe("/admin");
  expect(surfaceFor("admin.topsolves.com", "topsolves.com")).toMatchObject({ tree: "/admin", school: "all" });
  expect(surfaceFor("NADC.topsolves.com", "topsolves.com")).toMatchObject({ tree: "/service", subdomain: "nadc" });
});

it("opens nothing for unknown or reserved addresses", () => {
  for (const h of [null, "", "nepausdrivingcentre.com", "security.topsolves.com", "a.b.topsolves.com", "topsolves.com"]) {
    expect(tree(h)).toBeNull();
  }
});
