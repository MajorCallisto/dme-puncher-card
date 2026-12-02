import type { Viewport } from "next";
import Editor from "@/components/Editor";

// The editor draws edge to edge on a phone and pads itself with the safe-area insets.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

const Home = () => <Editor />;

export default Home;
