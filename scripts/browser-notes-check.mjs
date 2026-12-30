import assert from "node:assert/strict";
import {mkdir, readFile} from "node:fs/promises";
import {chromium, expect} from "@playwright/test";

const dir = "artifacts/notes";
await mkdir(dir, {recursive: true});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome"
});
try {
  const context = await browser.newContext({
    viewport: {width: 1340, height: 850},
    serviceWorkers: "block"
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (req) => {
    if (req.url().includes("example.invalid")) {
      errors.push("Embedded image requested");
    }
  });
  page.setDefaultTimeout(6500);
  const go = () => page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  const panel = page.getByRole("dialog", {name: "Operator's Notes"});
  const launch = page.getByRole("button", {name: "Operator's Notes"});
  const button = (name) => panel.getByRole("button", {name, exact: true});
  const title = panel.getByLabel("Note title");
  const text = panel.getByLabel("Note Markdown");
  const decoder = page.locator("#decoder");
  const rows = panel.locator(".note-row");
  const current = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem("spectrum-settings")));
  async function open() {
    await launch.click();
    await expect(panel).toBeVisible();
    await expect(panel.getByText("Loading notes…")).toHaveCount(0);
  }
  async function mobile(width) {
    await page.setViewportSize({width, height: 854});
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    );
    assert(
      await panel.evaluate(
        (p) =>
          Math.abs(p.getBoundingClientRect().width - innerWidth * 0.9) < 2 &&
          p.scrollWidth <= p.clientWidth
      )
    );
  }
  await go();
  await open();
  await button("New folder").click();
  await panel.getByLabel("Folder path").fill("Temporary");
  await button("Create").click();
  await button("Delete empty folder").click();
  const folderPrompt = page.getByRole("alertdialog", {
    name: "Delete empty folder?"
  });
  await expect(folderPrompt).toContainText("Temporary");
  await page.mouse.click(4, 4);
  await expect(folderPrompt).toHaveCount(0);
  await expect(button("Delete empty folder")).toBeFocused();
  await button("Delete empty folder").click();
  await folderPrompt.getByRole("button", {name: "Delete folder"}).click();
  await expect(button("Delete empty folder")).toHaveCount(0);
  await expect(button("Temporary")).toHaveCount(0);
  await button("New note").click();
  await title.fill("Local repeaters");
  await panel.getByLabel("Default decoder").selectOption("dmr");
  const body = [
    "## Rest channel survey",
    "",
    "Try **461.1500 MHz** and 460.475 MHz together.",
    "",
    "| Channel | Notes |",
    "| --- | --- |",
    "| 463.5625 MHz | Listen during the morning |",
    "| 162.425 MHz (NFM) | Weather |",
    "",
    "- [x] Recheck color code",
    "- [ ] Compare activity",
    "",
    "Keep `433.92 MHz` and [123 MHz](https://example.com) as text.",
    "",
    "```",
    "100 MHz",
    "```",
    "",
    "<img src=x onerror=alert(1)>",
    "![blocked](https://example.invalid/track)",
    "[unsafe](javascript:alert(1))"
  ].join("\n");
  await text.fill(body);
  await page.screenshot({path: dir + "/editor.png"});
  await button("Preview").click();
  await expect(panel.locator(".note-frequency")).toHaveCount(4);
  await expect(panel.locator("td button")).toHaveCount(2);
  await expect(
    panel.locator("img, a[href^=javascript], pre button, a button, code button")
  ).toHaveCount(0);
  await button("Write").click();
  await expect(text).toHaveValue(body);
  await button("Save note").click();
  await expect(rows).toHaveCount(1);
  await button("New note").click();
  await title.fill("Unsaved draft");
  await rows.first().click();
  const discard = page.getByRole("alertdialog", {name: "Discard changes?"});
  await expect(discard.getByRole("button", {name: "Cancel"})).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(rows.first()).toBeFocused();
  await expect(title).toHaveValue("Unsaved draft");
  await rows.first().click();
  await discard.getByRole("button", {name: "Discard changes"}).click();
  await expect(
    panel.getByRole("heading", {name: "Local repeaters"})
  ).toBeVisible();
  await button("New note").click();
  await title.fill("FM broadcast");
  await panel.locator(".note-insert").click();
  await expect(text).toHaveValue("100.1000 MHz (WFM)");
  await page.keyboard.press("Escape");
  await open();
  await expect(text).toHaveValue("100.1000 MHz (WFM)");
  await text.press("Control+s");
  await expect(rows).toHaveCount(2);
  await page.reload();
  await open();
  await expect(rows).toHaveCount(2);
  await panel.getByLabel("Search notes").fill("weather");
  await expect(rows).toHaveCount(1);
  // The export includes notes hidden by the current search. Restore the
  // actual download in an isolated browser with an empty notebook.
  const downloading = page.waitForEvent("download");
  await button("Export all notes").click();
  const backup = await downloading;
  assert.match(backup.suggestedFilename(), /\.json$/);
  const data = await readFile(await backup.path());
  const saved = JSON.parse(data.toString());
  assert.equal(saved.notes.length, 2);
  assert.equal(saved.notes[1].body, body);
  assert.equal(saved.notes[1].decoder, "dmr");
  const fresh = await browser.newPage({
    viewport: {width: 320, height: 740},
    serviceWorkers: "block"
  });
  fresh.on("pageerror", (e) => errors.push(e.message));
  fresh.setDefaultTimeout(6500);
  await fresh.goto(page.url());
  const notebook = fresh.getByRole("dialog", {name: "Operator's Notes"});
  const launchFresh = fresh.getByRole("button", {name: "Operator's Notes"});
  const imported = notebook.locator(".note-row");
  const status = notebook.getByRole("status");
  await launchFresh.click();
  async function restore(buffer) {
    const choosing = fresh.waitForEvent("filechooser");
    await notebook.getByRole("button", {name: "Import notes"}).click();
    await (
      await choosing
    ).setFiles({name: "notes.json", mimeType: "application/json", buffer});
  }
  await restore(data);
  await expect(status).toHaveText("2 added · 0 skipped");
  await expect(imported).toHaveCount(2);
  await expect(
    notebook.getByRole("button", {name: "Export all notes"})
  ).toBeInViewport();
  await fresh.screenshot({
    path: dir + "/mobile-backup.png",
    animations: "disabled"
  });
  await restore(data);
  await expect(status).toHaveText("0 added · 2 skipped");
  saved.notes[1].body = "Changed on another device";
  const changed = Buffer.from(JSON.stringify(saved));
  await restore(changed);
  await expect(status).toContainText("Kept both versions of 1 note");
  await expect(imported).toHaveCount(3);
  await expect(imported.filter({hasText: "(imported)"})).toContainText(
    "Changed on another device"
  );
  await restore(changed);
  await expect(status).toHaveText("0 added · 2 skipped");
  saved.notes[0] = {
    ...saved.notes[0],
    id: "new",
    title: "Must not be inserted"
  };
  saved.notes[1].decoder = "invalid";
  await restore(Buffer.from(JSON.stringify(saved)));
  await expect(notebook.getByRole("alert")).toContainText(
    "Invalid note at position 2"
  );
  await fresh.reload();
  await launchFresh.click();
  await expect(imported).toHaveCount(3);
  await imported.filter({hasText: "Rest channel survey"}).click();
  await expect(notebook.locator(".note-frequency")).toHaveCount(4);
  await expect(notebook.locator(".note-default")).toContainText("DMR");
  await fresh.close();
  await page.bringToFront();
  await rows.first().click();
  await panel.getByLabel("Search notes").fill("");
  await page.screenshot({path: dir + "/reading.png"});
  const download = page.waitForEvent("download");
  await button("Download Markdown").click();
  assert.equal(
    await readFile(await (await download).path(), "utf8"),
    "# Local repeaters\n\n" + body
  );
  await panel.locator(".note-frequency").first().click();
  await expect(panel).toHaveCount(0);
  await expect(decoder).toHaveValue("dmr");
  await expect
    .poll(current)
    .toMatchObject({decoder: "dmr", channel: 461150000, bandwidth: 12500});
  await open();
  await mobile(390);
  await page.screenshot({path: dir + "/mobile.png", animations: "disabled"});
  await panel.locator(".note-frequency").last().click();
  await expect(decoder).toHaveValue("nfm");
  await expect
    .poll(current)
    .toMatchObject({decoder: "nfm", channel: 162425000});
  await open();
  await button("All notes").click();
  await mobile(320);
  await rows.filter({hasText: "Local repeaters"}).click();
  // Keep an old version open while this tab edits the same note.
  const other = await context.newPage();
  await other.goto(page.url());
  await other.getByRole("button", {name: "Operator's Notes"}).click();
  await other.locator(".note-row").filter({hasText: "Local repeaters"}).click();
  await other
    .getByRole("dialog")
    .getByRole("button", {name: "Edit", exact: true})
    .click();
  await other.getByLabel("Note Markdown").fill("Stale draft");
  await page.bringToFront();
  await button("Edit").click();
  await text.fill("7.2 MHz AM");
  await button("Preview").click();
  await panel.locator(".note-frequency").click();
  await expect(panel.getByRole("alert")).toContainText("tuning range");
  assert.equal((await current()).channel, 162425000);
  await button("Write").click();
  await text.fill("88.5 MHz (WFM)");
  await mobile(390);
  await page.screenshot({path: dir + "/mobile-editor.png"});
  await button("Save note").click();
  await expect(panel.locator(".note-markdown")).toContainText("88.5 MHz");
  await other.getByRole("button", {name: "Save note"}).click();
  await expect(other.getByRole("dialog").getByRole("alert")).toContainText(
    "changed in another tab"
  );
  await expect(other.getByLabel("Note Markdown")).toHaveValue("Stale draft");
  await other.close();
  await button("Delete note").click();
  await button("Cancel").click();
  await button("Delete note").click();
  await button("Delete").click();
  await expect(rows).toHaveCount(1);
  await button("Close notes").click();
  await expect(launch).toBeFocused();
  // A link must never end a recording or move the tuner during replay.
  await page.setViewportSize({width: 1280, height: 880});
  await page.getByRole("button", {name: "Try NFM test signal"}).click();
  await page.getByLabel("Recording format").selectOption("iq");
  await page.getByLabel("Save destination").selectOption("download");
  await page.getByLabel("Recording duration").selectOption("0");
  await page.getByRole("button", {name: "Record IQ", exact: true}).click();
  await expect(page.getByTestId("iq-recording-status")).toHaveText("Recording");
  await open();
  await expect(panel.locator(".note-frequency")).toBeDisabled();
  await expect(panel).toContainText("Finish the recording");
  await button("Close notes").click();
  await page.getByRole("button", {name: "Stop IQ recording"}).click();
  await expect(page.getByTestId("iq-recording-status")).toHaveText(
    "Ready to download"
  );
  // Once recording ends the same link can retune a running decoder.
  await open();
  await panel.locator(".note-frequency").click();
  await expect(panel).toHaveCount(0);
  await expect(decoder).toHaveValue("wfm");
  await expect.poll(current).toMatchObject({channel: 100100000});
  await page.reload();
  await decoder.selectOption("none");
  await page.getByLabel("Spectrum IQ recording", {exact: true}).setInputFiles({
    name: "silence.cu8",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(4 * 4800000, 128)
  });
  await page.getByLabel("Process as fast as possible").uncheck();
  await page.getByRole("button", {name: "Replay spectrum IQ"}).click();
  await open();
  await expect(panel).toContainText("Stop IQ replay");
  await expect(panel.locator(".note-frequency")).toBeDisabled();
  assert.deepEqual(errors, []);
  console.log(
    "Notebook CRUD, backup and restore, Markdown, tuning, persistence and mobile passed."
  );
} catch (e) {
  const page = browser.contexts()[0].pages()[0];
  console.log((await page.locator("body").innerText()).slice(0, 1050));
  await page.screenshot({path: dir + "/failure.png"});
  throw e;
} finally {
  await browser.close();
}
