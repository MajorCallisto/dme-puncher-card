/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";

const mockSanity = { library: true };
jest.mock("@sanity-root/client", () => ({
  get libraryConfigured() {
    return mockSanity.library;
  },
}));

type PageModule = typeof import("./not-found");
let PatternNotFound: PageModule["default"];

describe("pattern not found", () => {
  beforeAll(async () => {
    ({ default: PatternNotFound } = await import("./not-found"));
  });

  it("links to the library when it is set up", () => {
    mockSanity.library = true;
    render(<PatternNotFound />);
    expect(screen.getByRole("link", { name: "Pattern library" }).getAttribute("href")).toBe("/patterns");
    expect(screen.getByRole("link", { name: "Back to the editor" })).toBeTruthy();
  });

  it("has no library link when it is not set up", () => {
    mockSanity.library = false;
    render(<PatternNotFound />);
    expect(screen.queryByRole("link", { name: "Pattern library" })).toBeNull();
    expect(screen.getByText(/library isn’t set up/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to the editor" })).toBeTruthy();
  });
});
