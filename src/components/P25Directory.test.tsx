// @vitest-environment jsdom
import {expect, it, vi, afterEach} from "vitest";
import {render, fireEvent, waitFor, cleanup} from "@testing-library/react";
import {newSite} from "../p25/profiles";
import {P25Directory} from "./P25Directory";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("only offers credential entry once the local directory service is configured", async () => {
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(Response.json({configured: true}));
  const ui = render(
    <P25Directory
      config={newSite(851125000)}
      setNotice={vi.fn<() => void>()}
      setError={vi.fn<() => void>()}
      onChange={vi.fn<() => void>()}
    />
  );
  expect(ui.queryByLabelText("RadioReference password")).toBeNull();
  expect(await ui.findByLabelText("RadioReference password")).toHaveProperty(
    "type",
    "password"
  );
  expect(fetch).toHaveBeenCalledWith("/api/p25/aliases");
});

it("rejects a malformed directory reply without replacing local aliases", async () => {
  vi.spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({configured: true}))
    .mockResolvedValueOnce(
      Response.json({system: 1, rules: [{id: 99, name: 7}]})
    );
  const error = vi.fn<(message: React.SetStateAction<string>) => void>();
  const update = vi.fn<() => void>();
  const ui = render(
    <P25Directory
      config={{...newSite(851125000), directoryId: 1}}
      setNotice={vi.fn<() => void>()}
      setError={error}
      onChange={update}
    />
  );
  const submit = await ui.findByText("Look up aliases");
  fireEvent.change(ui.getByLabelText("RadioReference username"), {
    target: {value: "demo"}
  });
  fireEvent.change(ui.getByLabelText("RadioReference password"), {
    target: {value: "test"}
  });
  fireEvent.click(submit);
  await waitFor(() =>
    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(/Invalid talkgroup/)
    )
  );
  expect(update).not.toHaveBeenCalled();
});
