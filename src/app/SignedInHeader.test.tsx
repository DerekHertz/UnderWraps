// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { cloneElement, Suspense, use, type ReactElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getCurrentUser } from "@/auth/current";
import type { Destination } from "@/ui/shell/AppBar";

// The session read waits until a test lets it through.
vi.mock("@/auth/current", () => ({ getCurrentUser: vi.fn() }));
vi.mock("@/family/queries", () => ({ getMyMember: vi.fn(async () => ({ id: "member-ann" })) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn(), useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { SignedInHeader } = await import("./SignedInHeader");

afterEach(cleanup);

type User = Awaited<ReturnType<typeof getCurrentUser>>;
type Viewer = ReactElement<object, (props: object) => Promise<ReactNode>>;
type Bar = ReactElement<{ me: ReactElement<{ children: Viewer }> }>;

/**
 * The bar as the page streams it, with the session still being read: the server renders the
 * viewer part on its own, and its output comes into the bar's boundary when `signIn` lets the read
 * finish.
 */
async function renderWaitingForSession(current: Destination) {
  let signIn!: (user: User) => void;
  vi.mocked(getCurrentUser).mockReturnValue(new Promise((resolve) => (signIn = resolve)));
  const bar = SignedInHeader({ current }) as Bar;
  const boundary = bar.props.me;
  expect(boundary.type).toBe(Suspense);
  const viewer = boundary.props.children;
  const streamed = viewer.type(viewer.props);
  function Streamed() {
    return use(streamed);
  }
  await act(async () => {
    render(cloneElement(bar, { me: cloneElement(boundary, {}, <Streamed />) }));
  });
  return (user: User) =>
    act(async () => {
      signIn(user);
      await streamed;
    });
}

const tabBar = () => within(screen.getByRole("banner")).getAllByRole("navigation").at(-1)!;
const ANN = { id: "user-ann", name: "Ann Whitfield", email: "ann@example.test" } as User;

describe("SignedInHeader (#89, #94)", () => {
  it.each([
    ["family", "Family"],
    ["my-list", "My list"],
    ["shopping", "Shopping"],
    ["account", "Account"],
  ] as const)(
    "is the tab bar with %s marked, before the session is read",
    async (current, label) => {
      await renderWaitingForSession(current);
      expect(
        within(tabBar())
          .getAllByRole("link")
          .map((a) => a.textContent),
      ).toEqual(["Family", "My list", "Shopping", "Account"]);
      expect(within(tabBar()).getByRole("link", { name: label })).toHaveProperty(
        "ariaCurrent",
        "page",
      );
      // Nothing about the viewer: their bundle and name come with the session.
      expect(screen.getByRole("banner").querySelector("svg use[href='#uw-body']")).toBeNull();
      expect(screen.getByRole("banner").innerHTML).not.toContain("Signed in as");
    },
  );

  it("keeps its links, and the focus on one, when the viewer comes", async () => {
    const signIn = await renderWaitingForSession("shopping");
    const links = screen.getAllByRole("link");
    const myList = within(tabBar()).getByRole("link", { name: "My list" });
    myList.focus();

    await signIn(ANN);

    // Both account links, the tab and the desktop disc, say who is signed in.
    const description = "Signed in as Ann Whitfield";
    expect(screen.getAllByRole("link", { name: "Account", description })).toHaveLength(2);
    expect(screen.getByRole("banner").querySelector("svg use[href='#uw-body']")).not.toBeNull();
    // The same elements, not new ones in their place.
    expect(screen.getAllByRole("link")).toEqual(links);
    expect(links.every((a) => a.isConnected)).toBe(true);
    expect(document.activeElement).toBe(myList);
  });
});
