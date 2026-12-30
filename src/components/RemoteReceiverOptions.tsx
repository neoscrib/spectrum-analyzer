import {Summary} from "./Summary";
import type {SourceOptions} from "../sources/model";
import {discoverBridge, type BridgeReceiver} from "../sources/soapy";

interface IRemoteReceiverOptionsProps {
  options: SourceOptions;
  disabled: boolean;
  finding: boolean;
  onChange: (next: SourceOptions) => void;
  setFinding: React.Dispatch<React.SetStateAction<boolean>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  setDevices: React.Dispatch<React.SetStateAction<BridgeReceiver[]>>;
  devices: BridgeReceiver[];
}

export const RemoteReceiverOptions: React.FC<IRemoteReceiverOptionsProps> = ({
  options,
  disabled,
  finding,
  onChange,
  setFinding,
  setError,
  setDevices,
  devices
}) => {
  return (
    <>
      <label>
        IQ sample format
        <select
          aria-label="Bridge IQ sample format"
          value={options.iqFormat ?? "cu8"}
          disabled={disabled || finding}
          onChange={(event) =>
            onChange({
              ...options,
              iqFormat: event.target.value as SourceOptions["iqFormat"]
            })
          }
        >
          <option value="cu8">CU8 · lowest bandwidth and CPU use</option>
          <option value="cs16">CS16 · signed 16-bit little-endian</option>
          <option value="cf32">CF32 · float32 little-endian</option>
        </select>
      </label>
      <p className="caption">
        CS16 uses twice and CF32 four times the data of CU8. Higher precision
        works with Spectrum, GPS, AIS and Meteor; other decoders require CU8.
        Changing to an incompatible format selects Spectrum only. Update the
        bridge alongside the app to use higher-resolution output.
      </p>
      <label>
        Bridge URL
        <input
          aria-label="SDR bridge URL"
          value={options.url}
          disabled={disabled || finding}
          onChange={(e) => onChange({...options, url: e.target.value})}
        />
      </label>
      <label>
        Device arguments
        <input
          aria-label="SDR device arguments"
          placeholder="driver=airspy,serial=… (blank: first receiver)"
          value={options.args}
          disabled={disabled || finding}
          onChange={(e) => onChange({...options, args: e.target.value})}
        />
      </label>
      <details>
        <Summary>Bridge authentication</Summary>
        <label>
          Access token
          <input
            type="password"
            aria-label="SDR bridge token"
            autoComplete="off"
            value={options.token ?? ""}
            disabled={disabled || finding}
            onChange={(e) => onChange({...options, token: e.target.value})}
          />
        </label>
      </details>
      <button
        className="button"
        disabled={disabled || finding}
        onClick={() =>
          void (async () => {
            setFinding(true);
            setError("");
            try {
              const found = await discoverBridge(options);
              setDevices(found);
              if (!found.length) {
                setError(
                  "No receivers found. Install the SoapySDR module for your radio and check the bridge host's USB permissions."
                );
              }
            } catch (e) {
              setError(e instanceof Error ? e.message : String(e));
            } finally {
              setFinding(false);
            }
          })()
        }
      >
        {finding ? "Finding receivers…" : "Find bridge receivers"}
      </button>
      {devices.length > 0 && (
        <label>
          Detected receivers
          <select
            aria-label="Detected SDR receivers"
            value={
              devices.some((d) => d.args === options.args) ? options.args : ""
            }
            disabled={disabled}
            onChange={(e) => onChange({...options, args: e.target.value})}
          >
            <option value="" disabled>
              Select a receiver
            </option>
            {devices.map((d) => (
              <option key={d.args} value={d.args}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="caption">
        Connects to a bridge running beside your radio. Supports installed
        SoapySDR drivers, including Airspy, SDRplay, LimeSDR, bladeRF, USRP and
        PlutoSDR. HTTPS apps require a trusted wss:// endpoint.
      </p>
      <details>
        <Summary>Bridge setup</Summary>
        <p className="caption">
          On the computer attached to the radio, install its SoapySDR module and
          Python bindings. From the Spectrum repository:
        </p>
        <pre>
          python3 -m venv --system-site-packages .venv{"\n"}.venv/bin/pip
          install -r bridge/requirements.txt{"\n"}.venv/bin/python
          bridge/sdr_bridge.py
        </pre>
      </details>
    </>
  );
};
