import {useState} from "react";
import type {ReceiverInfo, SourceOptions} from "../sources/model";
import type {BridgeReceiver} from "../sources/soapy";
import {RemoteReceiverOptions} from "./RemoteReceiverOptions";

interface IReceiverSourceProps {
  rate: number;
  onRateChange: (rate: number) => void;
  known: boolean;
  options: SourceOptions;
  info: ReceiverInfo;
  disabled: boolean;
  onChange: (next: SourceOptions) => void;
}

export const ReceiverSource: React.FC<IReceiverSourceProps> = ({
  options,
  info,
  disabled,
  onChange,
  known,
  rate,
  onRateChange
}) => {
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
        <RemoteReceiverOptions
          options={options}
          disabled={disabled}
          finding={finding}
          onChange={onChange}
          setFinding={setFinding}
          setError={setError}
          setDevices={setDevices}
          devices={devices}
        />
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
};
