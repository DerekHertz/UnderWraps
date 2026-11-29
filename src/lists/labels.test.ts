import { describe, expect, it } from "vitest";
import type { MemberId } from "@/db/ids";
import { firstName, managedBy, privacyNote, storeOf, wishCount } from "./labels";

const person = (id: string, displayName: string) => ({ id: id as MemberId, displayName });
const me = "me" as MemberId;

describe("list labels", () => {
  it("calls people by their first name, whatever letters it has", () => {
    expect(
      [
        "Ruth Castellano",
        "Daniel Castellano",
        "Grandma Ruth",
        "Sam",
        "  Priya   Shah ",
        "Jo-Anne Smith",
      ].map(firstName),
    ).toEqual(["Ruth", "Daniel", "Ruth", "Sam", "Priya", "Jo-Anne"]);
  });

  it("names the member in the privacy note, unless their first name is too long for it", () => {
    expect(privacyNote("Ann Lindqvist")).toBe("Ann can’t see any of the wrapping.");
    const compound =
      "Jean-Christophe-Emmanuel Montgomery-Williams de la Roche Saint-André de Beaumont";
    expect(privacyNote(compound)).toBe("Jean-Christophe-Emmanuel can’t see any of the wrapping.");
    expect(privacyNote("W".repeat(24))).toBe(`${"W".repeat(24)} can’t see any of the wrapping.`);
    expect(privacyNote("W".repeat(25))).toBe("They can’t see any of the wrapping.");
    expect(privacyNote("W".repeat(80))).toBe("They can’t see any of the wrapping.");
  });

  it("counts wishes", () => {
    expect([0, 1, 9].map(wishCount)).toEqual(["No wishes yet", "1 wish", "9 wishes"]);
  });

  it("names a kid's managers, you first", () => {
    expect(managedBy([person("a", "Ann")], me)).toBe("Managed by Ann");
    expect(managedBy([person("a", "Ann"), person("me", "Ben")], me)).toBe("Managed by you and Ann");
    expect(managedBy([person("a", "Ann"), person("b", "Ben"), person("c", "Cal")], me)).toBe(
      "Managed by Ann, Ben and Cal",
    );
  });

  it("reads the shop off a wish's link", () => {
    expect(storeOf("https://www.lecreuset.com/saucepan?x=1")).toBe("lecreuset.com");
    expect(storeOf("http://shop.example.test/a")).toBe("shop.example.test");
    expect(storeOf("https://")).toBeUndefined();
  });
});
