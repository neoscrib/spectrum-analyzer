import assert from "node:assert/strict";
import {chromium, expect} from "@playwright/test";
import {mkdir, writeFile} from "node:fs/promises";
await mkdir("artifacts", {recursive: true});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true
});
const result = {};
const errors = [];
try {
  const context = await browser.newContext({
    viewport: {width: 393, height: 851},
    serviceWorkers: "block"
  });
  await context.addInitScript(() => {
    window.__layout = {pcm: 0, frames: 0, commands: [], multiplex: 0};
    const Native = window.Worker;
    window.Worker = class extends Native {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", ({data}) => {
          if (data.type === "processed") {
            window.__layout.frames++;
            for (const e of data.events) {
              if (e.type === "audio") {
                window.__layout.pcm += e.samples.length;
              }
              if (e.type === "spectrum" && e.protocol === "wfm") {
                window.__layout.multiplex++;
              }
            }
          }
        });
      }
      postMessage(message, ...args) {
        window.__layout.commands.push({
          type: message.type,
          enabled: message.enabled
        });
        super.postMessage(message, ...args);
      }
    };
    const Audio = window.AudioContext;
    window.AudioContext = class extends Audio {
      createGain() {
        const gain = super.createGain();
        const analyser = this.createAnalyser();
        gain.connect(analyser);
        window.__layoutAudio = analyser;
        return gain;
      }
    };
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  const button = (name) => page.getByRole("button", {name, exact: true});
  const body = async (name) =>
    page.locator(`[id="${await button(name).getAttribute("aria-controls")}"]`);
  const position = (locator) =>
    locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {top: r.top + scrollY, bottom: r.bottom + scrollY};
    });
  await expect(page.locator(".page-heading")).toHaveCount(0);
  await expect(
    page.getByRole("region", {name: "EAS/SAME reception"})
  ).toBeVisible();
  const primary = [
    "Receiver",
    "Spectrum & waterfall",
    "Signal monitor",
    "Decode as…",
    "RF settings",
    "Recording",
    "Find Frequency"
  ];
  for (const name of primary) {
    await expect(button(name)).toHaveAttribute("aria-expanded", "true");
  }
  for (const name of ["EAS / SAME", "Multiplex spectrum", "RDS / RBDS"]) {
    await expect(button(name)).toHaveAttribute("aria-expanded", "false");
    await expect(await body(name)).toBeHidden();
  }
  const receiver = page.locator(".receiver-panel");
  const spectrum = page.locator(".analyzer");
  const find = page.locator(".find-frequency-section");
  assert((await position(receiver)).bottom <= (await position(spectrum)).top);
  assert(
    (await position(find)).top >=
      (await position(page.locator(".workspace"))).bottom
  );
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  );
  // All primary cards fold independently and reopen; no source settings reset.
  await page.getByLabel("Frequency correction", {exact: true}).fill("3");
  for (const name of primary) {
    await button(name).click();
    await expect(await body(name)).toBeHidden();
    await button(name).click();
    await expect(await body(name)).toBeVisible();
  }
  await expect(
    page.getByLabel("Frequency correction", {exact: true})
  ).toHaveValue("3");
  result.phoneOrder = true;
  result.defaultDisclosureStates = true;
  result.settingsPreserved = true;
  await page.screenshot({
    path: "artifacts/mobile-layout-phone.png",
    fullPage: true
  });
  // A clipped span control can be hidden by the analyzer's overflow rule
  // even when the document itself fits the viewport.
  await page.setViewportSize({width: 320, height: 720});
  const tuning = page.locator(".tuning-bar");
  assert(await tuning.evaluate((bar) => bar.scrollWidth <= bar.clientWidth));
  await button("Zoom in").click();
  await expect(button("Zoom out")).toBeEnabled();
  await button("Zoom out").click();
  await expect(button("Zoom out")).toBeDisabled();
  await page.setViewportSize({width: 393, height: 851});
  // Collapsing the spectrum stops RF FFT publication without resetting audio DSP.
  await button("Try FM test signal").click();
  await button("Play audio").click();
  await page.waitForFunction(() => window.__layout.pcm > 48000);
  const configCount = () =>
    page.evaluate(
      () =>
        window.__layout.commands.filter((m) => m.type === "configure").length
    );
  const configured = await configCount();
  const pcm = await page.evaluate(() => window.__layout.pcm);
  await button("Spectrum & waterfall").click();
  await expect(
    page.getByRole("slider", {name: "Decoder frequency on spectrum"})
  ).toHaveCount(0);
  await page.waitForFunction(
    (before) => window.__layout.pcm > before + 48000,
    pcm
  );
  assert(
    await page.evaluate(() =>
      window.__layout.commands.some(
        (m) => m.type === "spectrum-visibility" && m.enabled === false
      )
    )
  );
  assert.equal(await configCount(), configured);
  const rms = () =>
    page.evaluate(() => {
      const a = window.__layoutAudio;
      if (!a) {
        return 0;
      }
      const x = new Float32Array(a.fftSize);
      a.getFloatTimeDomainData(x);
      return Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
    });
  await expect.poll(rms).toBeGreaterThan(0.05);
  await button("Spectrum & waterfall").click();
  await expect(
    page.getByRole("slider", {name: "Decoder frequency on spectrum"})
  ).toBeVisible();
  // Reception continues behind the universally collapsed RDS section.
  await expect(button("RDS / RBDS")).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByTestId("rds-state")).toHaveText("Receiving", {
    timeout: 15000
  });
  await button("RDS / RBDS").click();
  await expect(page.getByTestId("rds-ps")).toHaveText("SPECTRUM", {
    timeout: 15000
  });
  await button("RDS / RBDS").click();
  await expect(await body("RDS / RBDS")).toBeHidden();
  // Multiplex visibility also controls its expensive FFT, leaving PCM intact.
  await button("Multiplex spectrum").click();
  await page.waitForFunction(() => window.__layout.multiplex > 1);
  const multiplex = page.getByRole("region", {name: "FM multiplex spectrum"});
  await multiplex
    .getByRole("button", {name: "Multiplex spectrum", exact: true})
    .click();
  const pcmBefore = await page.evaluate(() => window.__layout.pcm);
  await page.waitForFunction(
    (before) => window.__layout.pcm > before + 48000,
    pcmBefore
  );
  assert(
    await page.evaluate(() =>
      window.__layout.commands.some(
        (m) => m.type === "wfm-multiplex" && m.enabled === false
      )
    )
  );
  await expect.poll(rms).toBeGreaterThan(0.05);
  result.audioContinuesWhenFolded = true;
  await button("Stop test signal").click();
  // The three optional WFM sections stay collapsed across layout changes.
  await button("RF settings").click();
  await button("Receiver").click();
  await page.setViewportSize({width: 1440, height: 1100});
  await expect(page.locator(".page-heading")).toHaveCount(1);
  for (const name of primary.filter((n) => n !== "Find Frequency")) {
    await expect(button(name)).toHaveCount(0);
  }
  await expect(
    page.getByLabel("Frequency correction", {exact: true})
  ).toBeVisible();
  const left = await spectrum.boundingBox();
  const right = await receiver.boundingBox();
  assert(right.x > left.x + left.width);
  assert(
    (await position(find)).top >=
      (await position(page.locator(".workspace"))).bottom
  );
  await expect(button("EAS / SAME")).toHaveAttribute("aria-expanded", "false");
  await expect(button("Multiplex spectrum")).toHaveAttribute(
    "aria-expanded",
    "false"
  );
  await expect(button("RDS / RBDS")).toHaveAttribute("aria-expanded", "false");
  await expect(button("Find Frequency")).toHaveAttribute(
    "aria-expanded",
    "false"
  );
  await page.screenshot({
    path: "artifacts/mobile-layout-desktop.png",
    fullPage: true
  });
  result.desktopLayoutPreserved = true;
  // Every optional top-level decoder view gains phone controls, expanded by default.
  await page.setViewportSize({width: 393, height: 851});
  await expect(button("Receiver")).toHaveAttribute("aria-expanded", "false");
  await button("Receiver").click();
  await page.getByLabel("Decoder", {exact: true}).selectOption("none");
  await expect(button("Multiplex spectrum")).toHaveCount(0);
  await expect(button("Spectrum IQ replay")).toHaveAttribute(
    "aria-expanded",
    "true"
  );
  await button("Spectrum IQ replay").click();
  await expect(await body("Spectrum IQ replay")).toBeHidden();
  await page.getByLabel("Decoder", {exact: true}).selectOption("nfm");
  for (const name of ["Frequency banks", "Narrowband FM"]) {
    await expect(button(name)).toHaveAttribute("aria-expanded", "true");
    await button(name).click();
    await expect(await body(name)).toBeHidden();
    await button(name).click();
  }
  await page.screenshot({
    path: "artifacts/mobile-layout-nfm.png",
    fullPage: true
  });
  for (const [decoder, title] of [
    ["p25", "Talkgroups & calls"],
    ["ook", "OOK / ASK pulse analyzer"],
    ["rtl433", "rtl_433"],
    ["wwv", "WWV digital time code"],
    ["adsb", "Aircraft · 1090 MHz"],
    ["meteor", "Meteor-M decoder"]
  ]) {
    await page.getByLabel("Decoder", {exact: true}).selectOption(decoder);
    await expect(button(title)).toHaveAttribute("aria-expanded", "true");
    await button(title).click();
    await expect(await body(title)).toBeHidden();
    await button(title).click();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      ),
      decoder + " overflowed"
    );
  }
  await page.setViewportSize({width: 580, height: 900});
  await expect(page.locator(".page-heading")).toHaveCount(0);
  await page.setViewportSize({width: 581, height: 900});
  await expect(page.locator(".page-heading")).toHaveCount(1);
  result.optionalSectionsAndBreakpoint = true;
  await expect(page.getByRole("alert")).not.toBeVisible();
  assert.deepEqual(errors, []);
  await writeFile(
    "artifacts/mobile-layout-results.json",
    JSON.stringify({...result, errors}, null, 2)
  );
  console.log(result);
} finally {
  await browser.close();
}
