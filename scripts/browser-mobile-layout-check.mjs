import assert from "node:assert/strict";
import {chromium, expect} from "@playwright/test";
import {mkdir, writeFile} from "node:fs/promises";
await mkdir("artifacts", {recursive: true});
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true
});
async function checkDialogLoad(page, name, moduleName, scrollable) {
  const button = page.getByRole("button", {name, exact: true});
  const dialog = page.getByRole("dialog", {name, exact: true});
  const ready = Promise.withResolvers();
  await page.route(
    (url) => {
      const file = url.pathname.split("/").at(-1);
      return (
        file === moduleName + ".tsx" ||
        (file.startsWith(moduleName + "-") && file.endsWith(".js"))
      );
    },
    async (route) => {
      await ready.promise;
      await route.continue();
    },
    {times: 1}
  );
  const top = () =>
    page.locator(".workspace").evaluate((el) => el.getBoundingClientRect().top);
  const before = await top();
  const buttonBox = await button.boundingBox();
  await button.click();
  try {
    await expect(button.locator(".dialog-spinner")).toBeVisible();
    await expect(
      page.locator(".app-header .dialog-spinner:visible")
    ).toHaveCount(1);
    await expect(button.locator("svg:first-child")).toBeHidden();
    assert.equal(before, await top());
    assert.deepEqual(await button.boundingBox(), buttonBox);
  } finally {
    ready.resolve();
  }
  await expect(dialog).toBeVisible();
  await expect(button.locator(".dialog-spinner")).toBeHidden();
  await expect(button.locator("svg:first-child")).toBeVisible();
  const style = (locator) =>
    locator.evaluate((el) => [
      getComputedStyle(el).scrollbarWidth,
      getComputedStyle(el).scrollbarColor
    ]);
  const sidebar = await style(page.locator(".sidebar"));
  assert.equal(sidebar[0], "thin");
  assert.deepEqual(await style(page.locator("html")), sidebar);
  assert.deepEqual(await style(dialog.locator(scrollable)), sidebar);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
}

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
  const checkDisclosureLayout = async () => {
    const speech = button("Local transcription");
    const settings = page.locator(".transcription-settings > summary");
    const chevron = (control) => control.locator(".disclosure-chevron");
    const inset = (control) =>
      chevron(control).evaluate((el) => el.getBoundingClientRect().left);
    await speech.click();
    await expect(chevron(settings)).toHaveCSS("transform", "none");
    await settings.press("Enter");
    const down = "matrix(0, 1, -1, 0, 0, 0)";
    await expect(chevron(settings)).toHaveCSS("transform", down);
    await expect(chevron(speech)).toHaveCSS("transform", down);
    const nested = page.locator(".speech-receivers summary").first();
    await expect(chevron(nested)).toHaveCSS("transform", "none");
    const reference = await inset(settings);
    for (const control of [
      speech,
      nested,
      button("Signal monitor"),
      button("Spectrum & waterfall"),
      button("EAS / SAME")
    ]) {
      assert.equal(await inset(control), reference);
    }
    await settings.press("Space");
    await expect(chevron(settings)).toHaveCSS("transform", "none");
    await speech.click();
  };
  const body = async (name) =>
    page.locator(`[id="${await button(name).getAttribute("aria-controls")}"]`);
  const position = (locator) =>
    locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {top: r.top + scrollY, bottom: r.bottom + scrollY};
    });
  await expect(page.locator(".page-heading")).toHaveCount(0);
  await expect(button("Install app")).toBeVisible();
  await expect(
    page.getByRole("region", {name: "EAS/SAME reception"})
  ).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await checkDialogLoad(
    page,
    "Recording library",
    "Library",
    ".library-scroll"
  );
  await checkDialogLoad(
    page,
    "Operator's Notes",
    "OperatorNotes",
    ".note-rows"
  );
  result.dialogLoadingAndScrollbars = true;
  const primary = [
    "Receiver",
    "Spectrum & waterfall",
    "Signal monitor",
    "Processing",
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
  await checkDisclosureLayout();
  const audio = page.getByRole("region", {name: "Audio output"});
  await expect(audio).toBeVisible();
  await expect(button("Audio output")).toHaveCount(0);
  const receiver = page.locator(".receiver-panel");
  const spectrum = page.locator(".analyzer");
  const find = page.locator(".find-frequency-section");
  assert((await position(receiver)).bottom <= (await position(spectrum)).top);
  assert(
    (await position(find)).top >=
      (await position(page.locator(".transcription-panel"))).bottom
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
  // A blocking prompt would stop processing incoming PCM until dismissed.
  await button("Operator's Notes").click();
  await button("New note").click();
  const title = page.getByLabel("Note title", {exact: true});
  await title.fill("Keep listening");
  await button("Cancel").click();
  const discard = page.getByRole("alertdialog", {name: "Discard changes?"});
  await expect(discard).toBeVisible();
  const atPrompt = await page.evaluate(() => window.__layout.pcm);
  await page.waitForFunction(
    (start) => window.__layout.pcm >= start + 96000,
    atPrompt,
    {timeout: 6000}
  );
  await expect.poll(rms).toBeGreaterThan(0.05);
  await expect(discard).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(title).toHaveValue("Keep listening");
  await button("Cancel").click();
  await discard.getByRole("button", {name: "Discard changes"}).click();
  await button("Close notes").click();
  await expect.poll(rms).toBeGreaterThan(0.05);
  assert.equal(await configCount(), configured);
  result.audioContinuesThroughConfirmation = true;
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
  await expect(page.locator(".page-heading")).toHaveCount(0);
  const rail = page.getByRole("complementary", {name: "Radio controls"});
  const main = page.getByRole("main");
  const left = await rail.boundingBox();
  const right = await main.boundingBox();
  assert(left.x + left.width <= right.x);
  assert(
    (await position(rail)).top >=
      (await position(page.locator("header.app-header"))).bottom
  );
  await expect(button("Receiver")).toHaveAttribute("aria-expanded", "false");
  await expect(button("RF settings")).toHaveAttribute("aria-expanded", "false");
  await button("Receiver").press("Enter");
  await button("RF settings").press("Space");
  await expect(
    rail.getByLabel("Frequency correction", {exact: true})
  ).toHaveValue("3");
  await expect(
    rail.getByLabel("CENTER FREQUENCY", {exact: true})
  ).toBeVisible();
  await expect(main.getByLabel("Audio volume", {exact: true})).toBeVisible();
  for (const name of primary.filter((n) => n !== "Find Frequency")) {
    await expect(button(name)).toHaveAttribute("aria-expanded", "true");
    await button(name).click();
    await expect(await body(name)).toBeHidden();
    await button(name).click();
    await expect(await body(name)).toBeVisible();
  }
  assert(
    (await position(find)).top >=
      (await position(page.locator(".transcription-panel"))).bottom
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
  await checkDisclosureLayout();
  result.alignedExpanders = true;
  await page.screenshot({
    path: "artifacts/mobile-layout-desktop.png",
    fullPage: true
  });
  result.leftSidebarAndDesktopDisclosure = true;
  // Tuning, playback and the plot controls fit together on a laptop.
  await page.setViewportSize({width: 1366, height: 768});
  const play = await position(button("Play audio"));
  assert(play.top >= (await position(spectrum)).bottom && play.bottom <= 768);
  result.laptopPlayback = true;
  // Every optional top-level decoder view gains phone controls, expanded by default.
  await page.setViewportSize({width: 393, height: 851});
  await expect(button("Receiver")).toHaveAttribute("aria-expanded", "true");
  await page.getByLabel("Decoder", {exact: true}).selectOption("none");
  await expect(button("Multiplex spectrum")).toHaveCount(0);
  await expect(button("EAS / SAME")).toHaveCount(0);
  await expect(button("Local transcription")).toHaveCount(0);
  await expect(audio).toHaveCount(0);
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
    ["ais", "AIS maritime vessels"],
    ["gps", "GPS L1 C/A"],
    ["goes", "GOES HRIT / EMWIN"],
    ["dmr", "DMR voice & data"],
    ["meteor", "Meteor-M decoder"]
  ]) {
    await page.setViewportSize({width: 320, height: 720});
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
  for (const width of [320, 580, 581, 768, 960, 961, 1024]) {
    await page.setViewportSize({width, height: 900});
    const source = await receiver.boundingBox();
    const plot = await spectrum.boundingBox();
    if (width <= 960) {
      assert(source.y + source.height <= plot.y + 1);
    } else {
      assert(source.x + source.width <= plot.x);
    }
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      ),
      "workspace overflow at " + width
    );
    await expect(button("Find Frequency")).toHaveAttribute(
      "aria-expanded",
      width <= 580 ? "true" : "false"
    );
  }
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
