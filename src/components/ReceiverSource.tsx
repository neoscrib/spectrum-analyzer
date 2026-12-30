import {useState} from "react";
import type {ReceiverInfo, SourceOptions} from "../sources/model";
import {discoverBridge, type BridgeReceiver} from "../sources/soapy";
export function ReceiverSource({
  options,
  info,
  disabled,
  onChange,
  known,
  rate,
  onRateChange
}: {
  rate: number;
  onRateChange: (rate: number) => void;
  known: boolean;
  options: SourceOptions;
  info: ReceiverInfo;
  disabled: boolean;
  onChange: (next: SourceOptions) => void;
}) {
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState("");
  const [devices, setDevices] = useState<BridgeReceiver[]>([]);
  const receiverInfo = () => {
    if (options.kind === "spyserver") {
      return " SpyServer IQ is converted to CU8 and resampled when needed; conversion does not add RF bandwidth.";
    }
    if (options.kind === "soapy") {
      const precision = {
        cu8: " and 8-bit quantization",
        cs16: " and signed 16-bit quantization",
        cf32: "; float32 precision is retained without integer quantization"
      };
      return ` Bridge conversion includes streaming resampling when needed${precision[info.format]}.`;
    }
    if (options.kind === "hackrf") {
      return " Signed IQ is converted losslessly to unsigned IQ. The RX filter follows capture rate; RF amplifier off.";
    }
    return " Native IQ passes through unchanged.";
  };
  return (
    <div className="receiver-source">
      <label>
        Radio source
        <select
          aria-label="Radio source"
          value={options.kind}
          disabled={disabled || finding}
          onChange={(e) => {
            setError("");
            setDevices([]);
            const sourceUrl = () => {
              if (e.target.value === "spyserver") {
                if (options.url.startsWith("sdr://")) {
                  return options.url;
                }
                return "sdr://";
              }
              if (
                e.target.value === "soapy" &&
                options.url.startsWith("sdr://")
              ) {
                return "ws://127.0.0.1:8092";
              }
              return options.url;
            };
            onChange({
              ...options,
              kind: e.target.value as SourceOptions["kind"],
              url: sourceUrl()
            });
          }}
        >
          <option value="rtl">RTL-SDR · USB</option>
          <option value="hackrf">HackRF One / Pro · USB</option>
          <option value="soapy">SoapySDR · bridge</option>
          <option value="spyserver">SpyServer · network</option>
        </select>
      </label>
      <label>
        Capture rate
        <select
          aria-label="Capture sample rate"
          value={rate}
          disabled={disabled || finding}
          onChange={(e) => onRateChange(Number(e.target.value))}
        >
          {!(info.sampleRates ?? [info.sampleRate]).includes(rate) && (
            <option value={rate} disabled>
              {rate / 1e6} MSPS · replay rate; choose a receiver rate before
              connecting
            </option>
          )}
          {(info.sampleRates ?? [info.sampleRate]).map((value) => (
            <option key={value} value={value}>
              {value / 1e6} MSPS
            </option>
          ))}
        </select>
      </label>
      {rate !== 2400000 && (
        <p className="caption">
          Wideband capture preserves the selected rate for the spectrum and IQ
          recording. Selecting a higher rate switches incompatible decoders to
          spectrum-only. Current audio/data decoders require 2.4 MSPS.
        </p>
      )}
      {options.kind === "soapy" && (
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
            CS16 uses twice and CF32 four times the data of CU8. Higher
            precision works with Spectrum, GPS, AIS and Meteor; other decoders
            require CU8. Changing to an incompatible format selects Spectrum
            only. Update the bridge alongside the app to use higher-resolution
            output.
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
            <summary>Bridge authentication</summary>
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
            onClick={async () => {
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
            }}
          >
            {finding ? "Finding receivers…" : "Find bridge receivers"}
          </button>
          {devices.length > 0 && (
            <label>
              Detected receivers
              <select
                aria-label="Detected SDR receivers"
                value={
                  devices.some((d) => d.args === options.args)
                    ? options.args
                    : ""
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
            SoapySDR drivers, including Airspy, SDRplay, LimeSDR, bladeRF, USRP
            and PlutoSDR. HTTPS apps require a trusted wss:// endpoint.
          </p>
          <details>
            <summary>Bridge setup</summary>
            <p className="caption">
              On the computer attached to the radio, install its SoapySDR module
              and Python bindings. From the Spectrum repository:
            </p>
            <pre>
              python3 -m venv --system-site-packages .venv{"\n"}.venv/bin/pip
              install -r bridge/requirements.txt{"\n"}.venv/bin/python
              bridge/sdr_bridge.py
            </pre>
          </details>
        </>
      )}
      {options.kind === "spyserver" && (
        <>
          <label>
            Network IQ bandwidth
            <select
              aria-label="SpyServer IQ bandwidth"
              value={options.spyBandwidth ?? 0}
              disabled={disabled || finding || rate > 2400000}
              onChange={(e) =>
                onChange({...options, spyBandwidth: Number(e.target.value)})
              }
            >
              <option value={0}>Automatic · selected decoder</option>
              {[
                125000, 250000, 500000, 1000000, 2000000, 4000000, 8000000,
                20000000
              ].map((rate) => (
                <option key={rate} value={rate}>
                  {rate >= 1e6 ? `${rate / 1e6} MHz` : `${rate / 1000} kHz`}
                </option>
              ))}
            </select>
          </label>
          <label>
            SpyServer address
            <input
              aria-label="SpyServer address"
              placeholder="sdr://hostname:5555"
              value={options.url}
              disabled={disabled || finding}
              onChange={(e) => onChange({...options, url: e.target.value})}
            />
          </label>
          <p className="caption">
            Automatic bandwidth requests the smallest slice covering the decoder
            and its frequency offset. Stop and reconnect to change network
            bandwidth. Streams remote IQ through Spectrum’s server. Available
            tuning, bandwidth and gain follow the remote receiver. Gain is a
            server index. Network reception requires an online connection.
            {rate > 2400000 &&
              " Wideband capture requires at least the selected capture rate from the server."}
          </p>
          {known && (
            <p className="caption">
              {info.canControl
                ? "Remote device control available."
                : "Shared receiver: device gain is fixed; tuning is limited to the available slice."}{" "}
              Usable bandwidth:{" "}
              {((info.usableBandwidthHz ?? info.nativeRate) / 1e6).toFixed(3)}{" "}
              MHz.
            </p>
          )}
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p className="caption" data-testid="receiver-format">
        {known
          ? `${info.nativeFormat.toUpperCase()} · ${(info.nativeRate / 1e6).toFixed(3)} MSPS device → ${info.format.toUpperCase()} · ${rate / 1e6} MSPS capture.`
          : `Device capabilities are read when you connect. Selected capture: ${info.format.toUpperCase()} at ${rate / 1e6} MSPS.`}
        {receiverInfo()}
      </p>
    </div>
  );
}
