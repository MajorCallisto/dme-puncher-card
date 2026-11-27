import { defineField, defineType } from "sanity";

/** Physical card dimensions for a machine. Mirrors `CardSpec` in src/lib/card.ts. */
export const cardSpec = defineType({
  name: "cardSpec",
  title: "Card spec",
  type: "document",
  fields: [
    defineField({ name: "name", type: "string", validation: (r) => r.required() }),
    defineField({ name: "cols", type: "number", initialValue: 24 }),
    defineField({ name: "rows", type: "number", initialValue: 60 }),
    defineField({ name: "holePitchX", type: "number", initialValue: 4.5, description: "mm" }),
    defineField({ name: "holePitchY", type: "number", initialValue: 5, description: "mm" }),
    defineField({ name: "holeDiameter", type: "number", initialValue: 3.5, description: "mm" }),
    defineField({ name: "sprocketDiameter", type: "number", initialValue: 3.5, description: "mm" }),
    defineField({ name: "sprocketInset", type: "number", initialValue: 5, description: "mm from the left edge" }),
    defineField({ name: "patternInset", type: "number", initialValue: 13, description: "mm from the left edge to stitch 1" }),
    defineField({ name: "width", type: "number", initialValue: 134, description: "mm" }),
    defineField({ name: "leadRows", type: "number", initialValue: 2 }),
    defineField({ name: "overlapRows", type: "number", initialValue: 2 }),
    defineField({ name: "cornerRadius", type: "number", initialValue: 3, description: "mm" }),
  ],
});
