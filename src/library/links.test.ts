import {it, expect} from "vitest";
import {assetMarkdown, linkId, referencedIds, isPicture} from "./links";
import {image, note} from "./library.fixture";

it("accepts only local IDs and escapes Markdown delimiters", () => {
  expect(linkId("attachment:" + image.id)).toBe(image.id);
  expect(linkId("attachment:../" + image.id)).toBe("");
  expect(linkId("https://example.org/" + image.id)).toBe("");
  expect(note.body).toBe("![scan \\[2\\].png](attachment:" + image.id + ")");
  expect(isPicture({...image, type: "image/svg+xml"})).toBe(false);
  const ids = referencedIds({
    ...note,
    attachments: [image.id],
    body: note.body + " " + assetMarkdown(image, false)
  });
  expect([...ids]).toEqual([image.id]);
});
