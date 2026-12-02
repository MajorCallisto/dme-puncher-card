"use client";

import { defineConfig } from "sanity";
import { structureTool } from "sanity/structure";
import { visionTool } from "@sanity/vision";
import { schemaTypes } from "./sanity/schemas";
import { apiVersion, dataset, projectId } from "./sanity/client";

export default defineConfig({
  name: "punchcard-studio",
  title: "Punch card studio",
  basePath: "/studio",
  projectId,
  dataset,
  schema: { types: schemaTypes },
  // Vision (a query console for the dataset) is a development tool: it is left out of production builds
  plugins: [structureTool(), ...(process.env.NODE_ENV === "development" ? [visionTool({ defaultApiVersion: apiVersion })] : [])],
});
