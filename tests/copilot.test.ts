import { describe, expect, it } from "vitest";
import { masker, splitDraft } from "../src/lib/service/copilot";

describe("copilot masking", () => {
  const mask = masker({ names: ["Priya Sharma", "Priya"], address: ["108, Civil Lines", "Mumbai", "400013"] });

  it("hides names, known address parts, phones and pincodes", () => {
    const out = mask("Namaste Priya ji, deliver to 108, Civil Lines, Mumbai 400013? Call 9876543210 or mail priya@x.com");
    expect(out).not.toMatch(/Priya|Civil Lines|Mumbai|400013|9876543210|priya@x\.com/);
    expect(out).toContain("[address]");
    expect(out).toContain("[name]");
  });

  it("keeps dates and slots so a summary still makes sense", () => {
    expect(mask("Re-delivery on Monday, 28 Dec, evening (4–8 pm)")).toBe("Re-delivery on Monday, 28 Dec, evening (4–8 pm)");
  });

  it("hides house numbers a customer types that we didn't know yet", () => {
    const out = mask("flat B-204, Sunrise Apts near 12th cross", true);
    expect(out).not.toContain("B-204");
    expect(out).toContain("[num]");
  });
});

describe("copilot drafts", () => {
  it("pulls the draft out and fills in the first name", () => {
    const r = splitDraft("Here you go:\n<draft>Namaste [name] ji, kab deliver karein?</draft>", "Priya");
    expect(r.draft).toBe("Namaste Priya ji, kab deliver karein?");
    expect(r.text).toBe("Here you go:");
  });

  it("drops a draft that promises a refund or discount", () => {
    const r = splitDraft("<draft>Sorry [name], we will give you a 10% discount on this order.</draft>", "Priya");
    expect(r.draft).toBeUndefined();
    expect(r.text).toMatch(/left it out/);
  });

  it("passes plain answers through", () => {
    expect(splitDraft("5 conversations need a human.")).toEqual({ text: "5 conversations need a human." });
  });
});
