import { createClient } from "next-sanity";

/** False until a real project id is set: pages skip Sanity altogether rather than wait on a request that cannot succeed. */
export const sanityConfigured = Boolean(process.env.NEXT_PUBLIC_SANITY_PROJECT_ID) && process.env.NEXT_PUBLIC_SANITY_PROJECT_ID !== "your-project-id";
/**
 * True when the library can save as well as read: a real project id and a write token. Server-only in effect: the token is
 * not public, so in a browser bundle this is always false. Pages pass the answer to the editor as a plain boolean.
 */
export const libraryConfigured = sanityConfigured && Boolean(process.env.SANITY_WRITE_TOKEN);
export const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || "placeholder";
export const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET || "production";
export const apiVersion = process.env.NEXT_PUBLIC_SANITY_API_VERSION || "2025-01-01";

/** Read-only client, safe for server components and the browser. */
export const sanityClient = createClient({ projectId, dataset, apiVersion, useCdn: false });

/** Write client, server-only: it carries the token from the environment. */
export const writeClient = createClient({ projectId, dataset, apiVersion, useCdn: false, token: process.env.SANITY_WRITE_TOKEN });
