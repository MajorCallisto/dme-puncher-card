import Link from "next/link";
import { libraryConfigured } from "@sanity-root/client";

/** Shown for a pattern that is not in the library, cannot be read, or when the library is not reachable or not set up. */
const PatternNotFound = () => (
  <main className="mx-auto max-w-3xl px-6 py-12 font-[Inter,Arial,sans-serif]">
    <div className="mb-3 h-3 w-3 rounded-full bg-[#ffdc00] shadow-[0_0_0_6px_rgba(255,220,0,.25)]" />
    <h1 className="mb-4 text-3xl font-medium">Pattern not found</h1>
    <p>
      {libraryConfigured
        ? "This pattern isn’t in the library. It may have been removed, the link may be incomplete, or the library may not be available right now."
        : "The library isn’t set up, so saved patterns can’t be opened."}
    </p>
    <p className="mt-8 flex flex-wrap gap-x-6 gap-y-2">
      {libraryConfigured && <Link href="/patterns" className="underline underline-offset-4">Pattern library</Link>}
      <Link href="/" className="underline underline-offset-4">Back to the editor</Link>
    </p>
  </main>
);

export default PatternNotFound;
