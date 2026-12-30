import {chromium, expect} from "@playwright/test";
import {mkdir, readFile} from "node:fs/promises";
const dir = "artifacts/schedules";
await mkdir(dir, {recursive: true});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome"
});
const page = await browser.newPage({
  viewport: {width: 1280, height: 980},
  serviceWorkers: "block"
});
page.setDefaultTimeout(7000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const label = (name, root = page) => root.getByLabel(name, {exact: true});
const button = (name, root = page) =>
  root.getByRole("button", {name, exact: true});
const status = page.getByTestId("iq-recording-status");
const modal = page.locator("dialog.schedule-dialog");
const jobs = page.locator(".schedule-section article");
const local = (time) => {
  const d = new Date(time);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19);
};
async function exportAudio(item, kind) {
  const download = page.waitForEvent("download");
  await button("Download", item).click();
  const file = await download;
  expect(file.suggestedFilename().endsWith("." + kind)).toBe(true);
  const path = dir + "/manual." + kind;
  await file.saveAs(path);
  const bytes = await readFile(path);
  if (kind === "wav") {
    expect(bytes.length).toBe(384044);
    expect(bytes.readUInt32LE(40)).toBe(384000);
    expect(bytes.readUInt32LE(24)).toBe(48000);
    expect(bytes.readUInt16LE(22)).toBe(2);
  } else {
    expect(bytes.toString("ascii", 0, 4)).toBe("OggS");
    expect(bytes.length).toBeLessThan(27000);
  }
  await item.getByText("Preview", {exact: true}).click();
  const preview = item.locator("audio");
  await expect(preview).toHaveAttribute("src", /^blob:/);
  const decoded = await preview.evaluate(async (audio) => {
    const context = new OfflineAudioContext(2, 96000, 48000);
    const sound = await context.decodeAudioData(
      await (await fetch(audio.src)).arrayBuffer()
    );
    const pcm = sound.getChannelData(0);
    return {
      duration: sound.duration,
      channels: sound.numberOfChannels,
      rms: Math.sqrt(pcm.reduce((n, v) => n + v * v, 0) / pcm.length)
    };
  });
  console.log(kind, bytes.length, decoded);
  expect(decoded.duration).toBeCloseTo(2, 2);
  expect(decoded.rms).toBeGreaterThan(0.01);
  expect(decoded.channels).toBe(2);
}
try {
  const url = process.env.APP_URL || "http://127.0.0.1:5176";
  await page.goto(url);
  await expect(label("Recording format")).toHaveValue("wav");
  await expect(label("Save destination")).toHaveValue("library");
  await button("Try FM test signal").click();
  await expect(status).toHaveText("Ready");
  await label("Notebook folder").fill("Radio/Weather");
  await label("Recording duration").selectOption("2");
  for (const kind of ["wav", "opus"]) {
    await label("Recording format").selectOption(kind);
    await button("Record audio").click();
    await expect(status).toHaveText("Recording");
    await expect(status).toHaveText("Saved to library");
    await button("Open library").click();
    const first = page.locator(".library-item").first();
    await expect(first).toContainText("Used in");
    await exportAudio(first, kind);
    await button("Close library").click();
    await button("Clear recording status").click();
  }
  await button("Schedule recording").click();
  await label("Schedule name", modal).fill("Weekly");
  await label("Repeat", modal).selectOption("W");
  const extra = modal.locator(".schedule-days button:not([disabled])").first();
  await extra.click();
  await label("Ends", modal).selectOption("after");
  await expect(modal.locator("time")).toHaveCount(3);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({width, height: 980});
    expect(
      await modal.evaluate(
        (d) =>
          d.scrollWidth <= d.clientWidth &&
          document.documentElement.scrollWidth <= innerWidth
      )
    ).toBeTruthy();
    await modal.screenshot({path: dir + "/calendar-" + width + ".png"});
  }
  await page.setViewportSize({width: 1280, height: 980});
  await button("ISO 8601", modal).click();
  await expect(label("ISO 8601 interval", modal)).toHaveValue(
    /^R4\/.+\/PT2S\/F1WL\{.+\}KN$/
  );
  await button("Save schedule").click();
  await button("Pause Weekly").click();
  await expect(jobs).toContainText("Paused");
  await button("Stop test signal").click();
  await page.reload();
  await expect(jobs).toContainText("Paused");
  await button("Resume Weekly").click();
  await button("Edit Weekly").click();
  await expect(label("Schedule name", modal)).toHaveValue("Weekly");
  await button("Cancel", modal).click();
  await button("Delete Weekly").click();
  const deletion = page.getByRole("alertdialog", {name: "Delete schedule?"});
  await expect(deletion).toContainText("Weekly");
  await expect(deletion).toContainText("Saved recordings will be kept");
  await expect(button("Cancel", deletion)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button("Delete Weekly")).toBeFocused();
  await button("Delete Weekly").click();
  await button("Delete schedule", deletion).click();
  await expect(jobs).toHaveCount(0);
  await button("Try FM test signal").click();
  await expect(status).toHaveText("Ready");
  await button("Schedule recording").click();
  await label("Schedule name", modal).fill("Retune");
  await label("Recording format", modal).selectOption("opus");
  await label("Notebook folder", modal).fill("Weather/Tests");
  await button("ISO 8601", modal).click();
  await label("ISO 8601 interval", modal).fill(
    "R2/" + local(Date.now() + 4500) + "/PT2S/F5S"
  );
  await button("Save schedule").click();
  await expect(jobs).toContainText("Receiver ready");
  await label("Decoder").selectOption("nfm");
  await expect(label("Decoder")).toHaveValue("nfm");
  const center = label("CENTER FREQUENCY");
  await center.fill("101.3");
  await button("Tune").click();
  await expect(center).toHaveValue(/^101\.30+$/);
  for (let n = 0; n < 2; n++) {
    await expect(status).toHaveText("Recording");
    await expect(label("Decoder")).toHaveValue("wfm");
    await expect(center).toHaveValue(/^100\.0+$/);
    await expect(status).toHaveText("Saved to library");
    await expect(label("Decoder")).toHaveValue("nfm");
    await expect(center).toHaveValue(/^101\.30+$/);
    await expect(jobs).toContainText("Saved");
  }
  await expect(jobs).toContainText("Finished");
  await button("Schedule recording").click();
  await label("Schedule name", modal).fill("Raw capture");
  await label("Recording format", modal).selectOption("iq");
  await label("Duration amount", modal).fill("1");
  await label("Start time", modal).fill(local(Date.now() + 3500));
  await button("Save schedule").click();
  await expect(status).toHaveText("Recording");
  await expect(status).toHaveText("Saved to library");
  await expect(page.getByTestId("iq-recording-size")).toContainText(
    "1.000 s · 4.8 MB"
  );
  // One receiver cannot start a second capture over a manual one.
  await button("Clear recording status").click();
  await label("Recording duration").selectOption("0");
  await button("Schedule recording").click();
  await label("Schedule name", modal).fill("Overlap");
  await label("Start time", modal).fill(local(Date.now() + 3500));
  await button("Save schedule").click();
  await button("Record audio").click();
  await expect(jobs.filter({hasText: "Overlap"})).toContainText("Skipped");
  await expect(status).toHaveText("Recording");
  await button("Stop audio recording").click();
  await expect(status).toHaveText("Saved to library");
  await button("Stop test signal").click();
  await button("Schedule recording").click();
  await label("Schedule name", modal).fill("Disconnected");
  await label("Start time", modal).fill(local(Date.now() + 2500));
  await label("Duration unit", modal).selectOption("1");
  await label("Duration amount", modal).fill("1");
  await button("Save schedule").click();
  await expect(jobs.filter({hasText: "Disconnected"})).toContainText("Missed", {
    timeout: 7000
  });
  await button("Open library").click();
  await expect(page.locator(".library-item")).toHaveCount(6);
  await expect(
    page.locator(".library-item").filter({hasText: "Retune"})
  ).toHaveCount(2);
  await button("Close library").click();
  await button("Operator's Notes").click();
  await expect(page.getByRole("dialog")).toContainText("Weather");
  expect(errors).toEqual([]);
  console.log(
    "Manual audio, timed tuning and restore, weekly calendar, recurring Opus, one-time IQ and notes passed"
  );
} catch (e) {
  console.error(errors, await page.locator(".iq-panel").innerText());
  await page.screenshot({path: dir + "/error.png"});
  throw e;
} finally {
  await browser.close();
}
