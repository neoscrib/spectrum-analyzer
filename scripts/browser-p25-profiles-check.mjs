import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  headless: true,
});
try {
  const page = await browser.newPage({
    serviceWorkers: "block",
    viewport: { width: 1440, height: 1060 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const original = {
    siteName: "My original site",
    controls: [853075000, 853875000],
    defaultListen: false,
    autoControl: true,
    maxVoices: 6,
    rules: [
      {
        id: 6620,
        name: "Original dispatch",
        group: "County",
        listen: false,
        origin: "manual",
      },
    ],
    radioAliases: [{ id: 42, name: "Unit A", group: "Crew" }],
  };
  await page.addInitScript((site) => {
    if (localStorage.getItem("spectrum-armer-v1")) return;
    localStorage.setItem(
      "spectrum-settings",
      JSON.stringify({
        decoder: "armer",
        channel: 853875000,
        center: 853850000,
        bandwidth: 12500,
        gain: 22.9,
        armerAutoCenter: false,
      }),
    );
    localStorage.setItem("spectrum-armer-v1", JSON.stringify(site));
    localStorage.setItem(
      "spectrum-armer-seen-v1",
      JSON.stringify([
        {
          id: 6620,
          source: 42,
          frequency: 852750000,
          count: 3,
          encrypted: false,
          message: "Original activity",
          lastSeen: Date.now(),
        },
      ]),
    );
  }, original);
  const requests = [];
  await page.route("**/api/p25/aliases", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { configured: true } });
    const { system } = route.request().postDataJSON();
    requests.push(system);
    return route.fulfill({
      json: {
        system,
        rules: [
          {
            id: 103,
            name: "Downloaded",
            group: "Transit",
            origin: "radioreference",
          },
        ],
      },
    });
  });
  await page.goto(process.env.APP_URL || "http://127.0.0.1:5176");
  const label = (name) => page.getByLabel(name, { exact: true });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const control = label("Control frequency"),
    profile = label("Control profile");
  const tune = async (mhz) => {
    await control.fill(mhz);
    await btn("Tune decoder").click();
    await expect(control).toHaveValue(mhz);
  };
  const originalSite = async () => {
    await expect(profile).toHaveValue("853075000");
    await expect(label("P25 Trunking site name")).toHaveValue(
      original.siteName,
    );
    await expect(label("Alias for 6620")).toHaveValue("Original dispatch");
    await expect(label("Listen to 6620")).not.toBeChecked();
    await expect(label("Listen to unlisted talkgroups")).not.toBeChecked();
    await expect(label("Automatically find control channel")).toBeChecked();
    await expect(label("Auto-center active talkgroups")).not.toBeChecked();
    await expect(label("Simultaneous voice channels")).toHaveValue("6");
    await expect(page.getByText("Original activity")).toBeVisible();
    await expect(btn("Edit alias for radio 42")).toContainText("Unit A");
  };
  await expect(label("Decoder")).toHaveValue("p25");
  await expect(control).toHaveValue("853.8750");
  await expect(label("CENTER FREQUENCY")).toHaveValue("853.8500");
  await originalSite();
  await tune("155.53125");
  await expect(profile).toHaveValue("");
  await expect(label("Alias for 6620")).toHaveCount(0);
  await expect(label("Listen to unlisted talkgroups")).toBeChecked();
  await expect(label("Auto-center active talkgroups")).toBeChecked();
  await expect(label("Automatically find control channel")).not.toBeChecked();
  await expect(label("Simultaneous voice channels")).toHaveValue("4");
  await expect(page.getByText("Original activity")).toHaveCount(0);
  await label("P25 Trunking site name").fill("Transit");
  await label("New talkgroup ID").fill("6620");
  await label("New talkgroup alias").fill("Bus dispatch");
  await btn("Add / update").click();
  await label("Search talkgroups").fill("");
  await page
    .getByText("Alias directory · RadioReference", { exact: true })
    .click();
  await expect(label("RadioReference system ID")).toHaveValue("");
  await label("RadioReference system ID").fill("7890");
  await label("RadioReference username").fill("fixture");
  await label("RadioReference password").fill("fixture");
  await btn("Look up aliases").click();
  await expect(label("Alias for 103")).toHaveValue("Downloaded");
  assert.deepEqual(requests, [7890]);
  await page.getByText("Alternate controls", { exact: true }).click();
  const alt = label("Alternate control frequency");
  await alt.fill("853.875");
  await expect(btn("Add")).toBeDisabled();
  await alt.fill("155.54375");
  await btn("Add").click();
  await btn("155.54375 MHz").click();
  await expect(control).toHaveValue("155.54375");
  await expect(label("Alias for 6620")).toHaveValue("Bus dispatch");
  await expect(label("Listen to 6620")).toBeChecked();
  await page.reload();
  await expect(control).toHaveValue("155.54375");
  await expect(label("Alias for 6620")).toHaveValue("Bus dispatch");
  await expect(page.getByText("Original activity")).toHaveCount(0);
  await profile.selectOption("853075000");
  await originalSite();
  await expect(label("Alias for 103")).toHaveCount(0);
  const playlist =
    '<playlist version="4"><alias list="Train" name="Rail"><id type="talkgroup" protocol="APCO25" value="6620"/></alias><channel system="Rail" site="Yard"><alias_list_name>Train</alias_list_name><source_configuration type="sourceConfigTuner" frequency="770012500"/><decode_configuration type="decodeConfigP25Phase1" modulation="C4FM"/></channel></playlist>';
  await label("Import SDRTrunk XML").setInputFiles({
    name: "site.xml",
    mimeType: "text/xml",
    buffer: Buffer.from(playlist),
  });
  await btn("Use imported site & aliases").click();
  await expect(profile).toHaveValue("770012500");
  await expect(label("Alias for 6620")).toHaveValue("Rail");
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("spectrum-p25-v1")),
  );
  assert.equal(stored.sites.length, 3);
  assert.equal(
    stored.sites.find((s) => s.siteName === "Yard").radioAliases.length,
    0,
  );
  assert.equal(
    stored.sites.find((s) => s.siteName === "Transit").directoryId,
    7890,
  );
  assert(!JSON.stringify(stored).includes("fixture"));
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("spectrum-armer-v1")),
    ),
    original,
  );
  await tune("853.8750");
  await originalSite();
  await mkdir("artifacts", { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(profile).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      )
      .toBe(true);
    await page
      .locator(".decoder-panel")
      .screenshot({ path: `artifacts/p25-profiles-${width}.png` });
  }
  assert.deepEqual(errors, []);
  console.log(
    "P25 migration, profile switching, alternates, directory, imports and responsive checks passed.",
  );
} finally {
  await browser.close();
}
