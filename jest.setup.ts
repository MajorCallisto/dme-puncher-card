/*
 * Runs before every test file.
 *
 * No test may reach a real service. The network is closed here: a test that needs `fetch` replaces it
 * with its own mock, and anything that slips through fails loudly instead of sending a request.
 * The Sanity clients (sanity/client.ts) are mocked in the test files that touch them.
 */
const blockedFetch: typeof fetch = async (input) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  throw new Error(`A test called fetch(${url}) without mocking it. Tests must not call real services.`);
};

beforeEach(() => {
  globalThis.fetch = blockedFetch;
});
