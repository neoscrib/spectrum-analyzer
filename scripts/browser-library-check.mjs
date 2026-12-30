import assert from "node:assert/strict";
import {mkdir, readFile} from "node:fs/promises";
import {chromium, expect} from "@playwright/test";
const dir = "artifacts/library";
await mkdir(dir, {recursive: true});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome"
});
const page = await browser.newPage({
  viewport: {width: 1320, height: 900},
  serviceWorkers: "block"
});
page.setDefaultTimeout(8000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const btn = (name, root = page) =>
  root.getByRole("button", {name, exact: true});
const dialog = (name) => page.getByRole("dialog", {name, exact: true});
const library = dialog("Recording library");
const notes = dialog("Operator's Notes");
const snap = async (name) =>
  page.screenshot({path: dir + "/" + name + ".png", animations: "disabled"});
const status = page.getByTestId("iq-recording-status");
async function exportFile(button) {
  const next = button.page().waitForEvent("download");
  await button.click();
  const file = await next;
  return {
    name: file.suggestedFilename(),
    buffer: await readFile(await file.path())
  };
}
async function checkWidth(element) {
  expect(
    await element.evaluate(
      (p) =>
        p.scrollWidth <= p.clientWidth &&
        document.documentElement.scrollWidth <= innerWidth
    )
  ).toBeTruthy();
}
try {
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  await page.locator("#decoder").selectOption("nfm");
  await btn("Try NFM test signal").click();
  await page.getByLabel("Recording format").selectOption("iq");
  await page.getByLabel("Save destination").selectOption("library");
  await page.getByLabel("Recording duration").selectOption("2");
  await page.getByLabel("Create notebook entry").uncheck();
  await btn("Record IQ").click();
  await expect(status).toHaveText("Saved to library", {timeout: 12000});
  await btn("Open library").click();
  await expect(btn("Replay NFM", library)).toBeDisabled();
  await btn("Close library").click();
  await btn("Stop test signal").click();
  await page.reload();
  await btn("Recording library").click();
  await expect(library).toContainText("9.6 MB");
  const iq = await exportFile(btn("Export IQ", library));
  const meta = await exportFile(btn("SigMF", library));
  assert.equal(iq.buffer.length, 9600000);
  const sig = JSON.parse(meta.buffer);
  assert.equal(sig.global["core:dataset"], iq.name);
  assert.equal(sig.annotations[0]["core:sample_count"], 4800000);
  await btn("Add description").click();
  await library.getByLabel("File description").fill("Weather test at home");
  await btn("Save", library).click();
  await expect(library).toContainText("Weather test at home");
  await snap("recording");
  await btn("Replay NFM").click();
  await expect(library).toHaveCount(0);
  await expect(page.getByText(/Replay complete/).first()).toBeAttached({
    timeout: 9000
  });
  // A draft survives closing the drawer. Opening a library report must
  // wait for a decision before replacing it.
  await btn("Operator's Notes").click();
  await btn("New note", notes).click();
  await expect(notes.getByLabel("Note title")).toBeFocused();
  await notes.getByLabel("Note Markdown").fill("Unfinished log");
  await expect(notes.getByLabel("Note Markdown")).toHaveValue("Unfinished log");
  await btn("Close notes").click();
  const discard = page.getByRole("alertdialog", {name: "Discard changes?"});
  await btn("Recording library").click();
  await btn("New note", library).click();
  await btn("Cancel", discard).click();
  await expect(notes.getByLabel("Note Markdown")).toHaveValue("Unfinished log");
  await btn("Close notes").click();
  await btn("Recording library").click();
  await btn("New note", library).click();
  await btn("Discard changes", discard).click();
  await expect(notes.getByLabel("Note Markdown")).toHaveValue(/attachment:/);
  await notes.getByLabel("Note title").fill("Test report");
  await btn("Save note").click();
  await expect(notes.locator(".note-markdown .note-file-link")).toHaveCount(1);
  await notes.locator(".note-markdown .note-file-link").click();
  await expect(library).toContainText("Used in");
  await expect(btn("Delete " + iq.name)).toHaveCount(0);
  await btn("Close library").click();
  await btn("New folder").click();
  await notes.getByLabel("Folder path").fill("Meteor-M/Pictures");
  await btn("Create", notes).click();
  await expect(notes.locator(".note-row")).toHaveCount(0);
  await btn("New note", notes).click();
  await notes.getByLabel("Note title").fill("Morning over Minnesota");
  const text = notes.getByLabel("Note Markdown");
  await text.fill("## Signal log\n\n137.9 MHz (Meteor-M)\n\n");
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 80;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#305c56";
    ctx.fillRect(0, 0, 256, 80);
    ctx.fillStyle = "white";
    ctx.font = "16px sans-serif";
    ctx.fillText("Satellite preview", 50, 45);
    return canvas.toDataURL().split(",")[1];
  });
  const files = [
    {
      name: "capture [1].png",
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64")
    },
    {
      name: "samples.bin",
      mimeType: "application/octet-stream",
      buffer: Buffer.from([0, 2, 5, 255])
    }
  ];
  await notes.getByLabel("Attach files", {exact: true}).setInputFiles(files);
  await btn("Embed capture [1].png").click();
  await btn("Insert link to samples.bin").click();
  await expect(text).toHaveValue(
    /!\[.*attachment:.*\[samples.bin\]\(attachment:/
  );
  await btn("Preview", notes).click();
  await expect
    .poll(() => notes.locator("img").evaluate((i) => i.naturalWidth))
    .toBe(256);
  await btn("Save note", notes).click();
  await expect(notes.locator(".note-row")).toHaveCount(1);
  await snap("image");
  await btn("Close notes").click();
  await page.reload();
  await btn("Operator's Notes").click();
  await expect(notes.locator(".note-row")).toHaveCount(1);
  await btn("Meteor-M", notes).click();
  await btn("Pictures", notes).click();
  await notes.locator(".note-row").click();
  await expect
    .poll(() => notes.locator("img").evaluate((i) => i.naturalWidth))
    .toBe(256);
  await btn("Rename or move folder").click();
  await notes.getByLabel("Folder path").fill("Meteor-M/December");
  await btn("Move", notes).click();
  await expect(notes.locator(".note-path-name")).toHaveText(
    "Meteor-M/December"
  );
  await btn("New note", notes).click();
  await notes.getByLabel("Note title").fill("Shared file");
  await btn("From library").click();
  const chooser = dialog("Attach from library");
  await chooser.getByLabel("Search library").fill("samples.bin");
  await btn("Attach", chooser).click();
  await btn("Insert link to samples.bin").click();
  await btn("Detach samples.bin").click();
  await btn("Save note", notes).click();
  await expect(notes.locator(".note-row")).toHaveCount(2);
  await notes.locator(".note-file-link").click();
  await expect(library).toContainText("Morning over Minnesota");
  await expect(library).toContainText("Shared file");
  assert.deepEqual(
    (await exportFile(btn("Download", library))).buffer,
    files[1].buffer
  );
  await btn("Close library").click();
  await btn("Close notes").click();
  await page.setViewportSize({width: 320, height: 790});
  await btn("Recording library").click();
  await expect(library.locator(".library-item")).toHaveCount(3);
  await checkWidth(library);
  await snap("mobile-library");
  await btn("Close library").click();
  await btn("Operator's Notes").click();
  if (await btn("All notes").isVisible()) {
    await btn("All notes").click();
  }
  await checkWidth(notes);
  await snap("mobile-folders");
  await notes
    .locator(".note-row")
    .filter({hasText: "Morning over Minnesota"})
    .click();
  await expect
    .poll(() => notes.locator("img").evaluate((i) => i.naturalWidth))
    .toBe(256);
  await checkWidth(notes);
  await snap("mobile-note");
  await btn("Edit", notes).click();
  await checkWidth(notes);
  await snap("mobile-edit");
  await btn("Cancel", notes).click();
  await btn("All notes").click();
  await notes.getByLabel(/Include linked files/).check();
  const bundle = await exportFile(btn("Export all notes"));
  assert.match(bundle.name, /\.sdrnotes$/);
  assert(bundle.buffer.length > iq.buffer.length);
  const fresh = await browser.newPage({serviceWorkers: "block"});
  await fresh.goto(page.url());
  // Seed the previous flat notebook before first use. Verify the schema upgrade
  // preserves the old note and that emptying it doesn't remove the new stores.
  await fresh.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("spectrum-operator-notes", 1);
        req.onupgradeneeded = () =>
          req.result.createObjectStore("notes", {keyPath: "id"}).put({
            id: "old",
            title: "Existing notebook",
            body: "Preserved",
            updated: 1000
          });
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          req.result.close();
          resolve();
        };
      })
  );
  await btn("Operator's Notes", fresh).click();
  const freshNotes = fresh.getByRole("dialog", {name: "Operator's Notes"});
  await expect(freshNotes.locator(".note-markdown")).toHaveText("Preserved");
  await btn("Delete note", freshNotes).click();
  await btn("Delete", freshNotes).click();
  const upload = freshNotes.getByLabel("Notes backup file");
  await expect(btn("Import notes", fresh)).toBeEnabled();
  await upload.setInputFiles({
    ...bundle,
    mimeType: "application/octet-stream",
    buffer: bundle.buffer.subarray(0, bundle.buffer.length - 1)
  });
  await expect(freshNotes.getByRole("alert")).toContainText("does not match");
  await expect(freshNotes.locator(".note-row")).toHaveCount(0);
  await upload.setInputFiles({
    ...bundle,
    mimeType: "application/octet-stream"
  });
  await expect(freshNotes.getByRole("status")).toContainText(
    "3 files restored"
  );
  await upload.setInputFiles({
    ...bundle,
    mimeType: "application/octet-stream"
  });
  await expect(freshNotes.getByRole("status")).toHaveText(
    "0 added · 3 skipped"
  );
  await btn("Meteor-M", freshNotes).click();
  await btn("December", freshNotes).click();
  await expect(freshNotes.locator(".note-row")).toHaveCount(2);
  await freshNotes
    .locator(".note-row")
    .filter({hasText: "Morning over Minnesota"})
    .click();
  await expect
    .poll(() => freshNotes.locator("img").evaluate((i) => i.naturalWidth))
    .toBe(256);
  await btn("Close notes", fresh).click();
  await btn("Recording library", fresh).click();
  assert.deepEqual(
    (await exportFile(btn("Export IQ", fresh))).buffer,
    iq.buffer
  );
  await expect(btn("Delete " + iq.name, fresh)).toBeDisabled();
  await fresh.getByLabel("Library upload").setInputFiles({
    name: "unused.html",
    mimeType: "text/html",
    buffer: Buffer.from("<script>throw 1</script>")
  });
  const unused = btn("Delete unused.html", fresh);
  await expect(unused).toBeEnabled();
  await unused.click();
  const deletion = fresh.getByRole("alertdialog", {name: "Delete file?"});
  await expect(deletion).toContainText("unused.html");
  await btn("Cancel", deletion).click();
  await expect(unused).toBeFocused();
  await unused.click();
  await btn("Delete file", deletion).click();
  await expect(unused).toHaveCount(0);
  assert.equal(
    await fresh.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle("spectrum-blobs");
      let count = 0;
      for await (const _key of dir.keys()) {
        count++;
      }
      return count;
    }),
    3
  );
  await fresh.close();
  await page.bringToFront();
  await btn("Close notes").click();
  assert.deepEqual(errors, []);
  console.log(
    "OPFS recording, export, replay, nested folders, inline images, shared files and mobile layouts passed."
  );
} catch (e) {
  console.error(
    errors,
    (await page.locator("dialog[open]").allInnerTexts()).join(" ").slice(0, 900)
  );
  await snap("failure");
  throw e;
} finally {
  await browser.close();
}
