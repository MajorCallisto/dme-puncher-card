import Link from "next/link";
import { libraryConfigured, sanityClient } from "@sanity-root/client";

export const revalidate = 0;

type Row = { _id: string; title: string; _updatedAt: string };

const Patterns = async () => {
  let rows: Row[] = [];
  try {
    if (libraryConfigured) rows = await sanityClient.fetch<Row[]>(`*[_type == "pattern"] | order(_updatedAt desc){_id, title, _updatedAt}`);
  } catch {
    rows = [];
  }
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 font-[Inter,Arial,sans-serif]">
      <div className="mb-3 h-3 w-3 rounded-full bg-[#ffdc00] shadow-[0_0_0_6px_rgba(255,220,0,.25)]" />
      <h1 className="mb-8 text-3xl font-medium">Pattern library</h1>
      {!libraryConfigured && <p>The library isn’t set up.</p>}
      {libraryConfigured && rows.length === 0 && <p>Nothing saved yet.</p>}
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <li key={r._id}>
            <Link href={`/patterns/${r._id}`} className="flex items-baseline justify-between rounded-xl bg-white px-4 py-3 shadow-sm hover:bg-[#eef7fd]">
              <span className="font-medium">{r.title}</span>
              <span className="text-sm">{new Date(r._updatedAt).toLocaleDateString()}</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="mt-8"><Link href="/" className="underline underline-offset-4">Back to the editor</Link></p>
    </main>
  );
};

export default Patterns;
