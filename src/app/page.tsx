import type { Viewport } from "next";
import Editor from "@/components/Editor";
import { libraryConfigured } from "@sanity-root/client";

// The editor draws edge to edge on a phone and pads itself with the safe-area insets.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

// "Save to library" shows only when the library can save (the server checks its settings; the token never leaves it)
const Home = () => <Editor library={libraryConfigured} />;

export default Home;
