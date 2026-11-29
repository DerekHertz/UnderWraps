// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import MemberLoading from "@/app/members/[memberId]/loading";

// What a tap shows until a member's list arrives (#75). e2e/loading-shell.spec.ts measures it
// against the loaded page in a browser; LoadingNames.test.tsx checks every loader's status name.
afterEach(cleanup);

describe("route loading states", () => {
  it("a member's list keeps the page's frame: the band, the filter's row, then the pile", () => {
    const { container } = render(<MemberLoading />);
    const skeleton = container.querySelector('[role="status"][aria-label="Loading their list"]');
    expect(skeleton).not.toBeNull();
    expect(skeleton!.querySelector(".band .band-back + .band-row")).not.toBeNull();
    expect(skeleton!.querySelector(".snow-sheet .pile-toolbar + .pile")).not.toBeNull();
  });
});
