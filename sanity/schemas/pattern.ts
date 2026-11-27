import { defineField, defineType } from "sanity";

/** A saved punch card design. Hand-punched holes are a 1440-character 0/1 string (row 1 first); the rest is JSON from the editor. */
export const pattern = defineType({
  name: "pattern",
  title: "Pattern",
  type: "document",
  fields: [
    defineField({ name: "title", type: "string", validation: (r) => r.required() }),
    defineField({ name: "rows", type: "number", description: "Card rows (36–200).", initialValue: 60, readOnly: true }),
    defineField({ name: "raster", type: "text", description: "24 × rows holes as 0/1, row 1 first.", readOnly: true }),
    defineField({ name: "layers", type: "text", description: "Vector layers (JSON). Edited in the app.", readOnly: true }),
    defineField({ name: "knit", type: "text", description: "Preview settings: technique, needles, rows, yarns (JSON).", readOnly: true }),
    defineField({ name: "spec", type: "text", description: "Card spec in mm used for laser output (JSON).", readOnly: true }),
    defineField({
      name: "tiling",
      type: "object",
      fields: ["left", "right", "top", "bottom"].map((n) => defineField({ name: n, type: "boolean", initialValue: true })),
    }),
    defineField({ name: "notes", type: "text", description: "Yarn, tension, machine notes." }),
  ],
});
