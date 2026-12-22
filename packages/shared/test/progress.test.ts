import { expect, it } from "vitest";
import { pickQuiz, type Quizzable } from "../src/index";

const q = (id: string, skillId: string, last: Quizzable["last"] = null): Quizzable => ({ id, skillId, last });
const steer = ["s1", "s2", "s3", "s4"].map((id) => q(id, "steer")), park = ["p1", "p2"].map((id) => q(id, "park"));

it("a first lesson has three questions on today's skill", () => {
  const picked = pickQuiz([...steer, ...park], "steer", []);
  expect(new Set(picked).size).toBe(3);
  expect(picked.every((id) => id.startsWith("s"))).toBe(true);
});
it("later, two are on today's skill and one is from an earlier session", () => {
  const picked = pickQuiz([...steer, ...park], "steer", ["park"]);
  expect(picked.map((id) => id[0]).sort()).toEqual(["p", "s", "s"]);
});
it("wrong answers come back first, and right ones last", () => {
  const all = [q("s1", "steer", "RIGHT"), q("s2", "steer", "RIGHT"), q("s3", "steer"), q("s4", "steer", "WRONG"), q("p1", "park"), q("p2", "park", "WRONG")];
  for (let n = 0; n < 20; n++) expect(pickQuiz(all, "steer", ["park"])).toEqual(["s4", "s3", "p2"]);
});
it("fills a gap, and copes with no questions at all", () => {
  expect(pickQuiz([q("s1", "steer"), ...park], "steer", ["park"])).toHaveLength(3);
  expect(pickQuiz([], "steer", ["park"])).toEqual([]);
});
