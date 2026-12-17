/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";

const mockFetch = jest.fn();
const mockSanity = { library: true };

// The real Sanity client is never built: these tests cover what the library page shows in each state.
jest.mock("@sanity-root/client", () => ({
  sanityClient: { fetch: mockFetch },
  get libraryConfigured() {
    return mockSanity.library;
  },
}));

type PageModule = typeof import("./page");
let Patterns: PageModule["default"];
const show = async () => render(await Patterns());

describe("/patterns", () => {
  beforeAll(async () => {
    ({ default: Patterns } = await import("./page"));
  });
  beforeEach(() => {
    mockSanity.library = true;
    mockFetch.mockResolvedValue([]);
  });

  it("says the library isn't set up, without asking Sanity, when it is not configured", async () => {
    mockSanity.library = false;
    await show();
    expect(screen.getByText("The library isn’t set up.")).toBeTruthy();
    expect(screen.queryByText("Nothing saved yet.")).toBeNull();
    expect(screen.getByRole("link", { name: "Back to the editor" }).getAttribute("href")).toBe("/");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("lists saved patterns when it is configured", async () => {
    mockFetch.mockResolvedValue([{ _id: "abc123", title: "Diamonds", _updatedAt: "2026-12-01T10:00:00Z" }]);
    await show();
    expect(screen.getByRole("link", { name: /Diamonds/ }).getAttribute("href")).toBe("/patterns/abc123");
    expect(screen.queryByText("The library isn’t set up.")).toBeNull();
  });

  it("says nothing is saved yet when it is configured but empty, or Sanity does not answer", async () => {
    await show();
    expect(screen.getByText("Nothing saved yet.")).toBeTruthy();
    mockFetch.mockRejectedValue(new Error("network"));
    document.body.innerHTML = "";
    await show();
    expect(screen.getByText("Nothing saved yet.")).toBeTruthy();
  });
});
