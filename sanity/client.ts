import { createClient } from "next-sanity";

export const projectId = process.env.NEXT_PUBLIC_SANITY_PROJECT_ID || "placeholder";
export const dataset = process.env.NEXT_PUBLIC_SANITY_DATASET || "production";
export const apiVersion = process.env.NEXT_PUBLIC_SANITY_API_VERSION || "2025-01-01";

/** Read-only client, safe for server components and the browser. */
export const sanityClient = createClient({ projectId, dataset, apiVersion, useCdn: false });

/** Write client, server-only: it carries the token from the environment. */
export const writeClient = createClient({ projectId, dataset, apiVersion, useCdn: false, token: process.env.SANITY_WRITE_TOKEN });
