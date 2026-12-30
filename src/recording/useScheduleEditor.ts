import type {RecordingKind} from "./model";
import type {IqFormat} from "../meteor/model";
import {useState} from "react";
import {tuningText} from "../notes/tuning";
import {fileSize} from "../library/links";
import {storageError} from "../library/storage";
import {byteRate, noteFolder} from "./destination";
import {
  type Interval,
  parseInterval,
  formatInterval,
  occurrence,
  seek,
  localStamp,
  zoneOf
} from "./interval";
import {hasAudio, type Target, type Schedule} from "./schedules";

export interface ScheduleEditorState {
  submit: () => Promise<void>;
  name: string;
  setName: React.Dispatch<React.SetStateAction<string>>;
  kind: "iq" | "opus" | "wav";
  setKind: React.Dispatch<React.SetStateAction<"iq" | "opus" | "wav">>;
  snapshot: Target;
  setSnapshot: React.Dispatch<React.SetStateAction<Target>>;
  advanced: boolean;
  changeMode: (iso: boolean) => void;
  spec: string | undefined;
  setSpec: React.Dispatch<React.SetStateAction<string | undefined>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  fields: Interval;
  offset: string;
  update: (patch: Partial<Interval>) => void;
  scale: number;
  setScale: React.Dispatch<React.SetStateAction<number>>;
  minute: boolean;
  setMinute: React.Dispatch<React.SetStateAction<boolean>>;
  preview: number[];
  size: string;
  folder: string | undefined;
  setFolder: React.Dispatch<React.SetStateAction<string | undefined>>;
  error: string;
  issue: string;
  pending: boolean;
}

interface ScheduleEditorOptions {
  plan: Schedule | undefined;
  target: Target;
  initial: RecordingKind;
  initialFolder: string | undefined;
  seconds: number;
  opus: boolean;
  format: IqFormat;
  save: (plan: Schedule) => Promise<void>;
  close: () => void;
}

export const useScheduleEditor = ({
  plan,
  target,
  initial,
  initialFolder,
  seconds,
  opus,
  format,
  save,
  close
}: ScheduleEditorOptions): ScheduleEditorState => {
  const [snapshot, setSnapshot] = useState<Target>(() => plan ?? target);
  const [name, setName] = useState(plan?.name ?? tuningText(target.settings));
  const [kind, setKind] = useState(plan?.kind ?? initial);
  const [folder, setFolder] = useState(plan ? plan.folder : initialFolder);
  const [fields, setFields] = useState<Interval>(
    () =>
      plan?.interval ?? {
        start: localStamp(
          new Date(Math.ceil((Date.now() + 60000) / 60000) * 60000)
        ),
        seconds: seconds || 60,
        every: 1
      }
  );
  const [minute, setMinute] = useState(
    fields.unit === "S" && fields.every % 60 === 0
  );
  const durationUnit = () => {
    if (fields.seconds % 3600 === 0) {
      return 3600;
    }
    if (fields.seconds % 60 === 0) {
      return 60;
    }
    return 1;
  };
  const [scale, setScale] = useState(durationUnit());
  const [spec, setSpec] = useState<string>();
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const advanced = spec !== undefined;
  const offset = zoneOf(fields.start);
  const update = (patch: Partial<Interval>) => {
    setFields({...fields, ...patch});
    setError("");
  };
  const changeMode = (iso: boolean) => {
    if (iso === advanced) {
      return;
    }
    try {
      if (iso) {
        setSpec(formatInterval(fields));
      } else {
        const i = parseInterval(spec!);
        setFields(i);
        setMinute(i.unit === "S" && i.every % 60 === 0);
        const durationUnit = () => {
          if (i.seconds % 3600 === 0) {
            return 3600;
          }
          if (i.seconds % 60 === 0) {
            return 60;
          }
          return 1;
        };
        setScale(durationUnit());
        setSpec(undefined);
      }
      setError("");
    } catch (e) {
      setError(storageError(e));
    }
  };
  const checked = () => {
    const i = parseInterval(spec ?? formatInterval(fields));
    if (kind === "iq" && i.seconds > 3600) {
      throw Error("IQ captures are limited to one hour.");
    }
    if (kind === "opus" && !opus) {
      throw Error("Opus encoding is unavailable here. Choose WAV.");
    }
    if (kind !== "iq" && !hasAudio(snapshot)) {
      throw Error("Choose a decoder with audio or record raw IQ.");
    }
    if (folder !== undefined) {
      noteFolder(folder);
    }
    const cursor = seek(i, 0, Date.now() + 1);
    if (!isFinite(occurrence(i, cursor))) {
      throw Error("Choose a start or recurrence with a future recording.");
    }
    return {i, cursor};
  };
  let issue = "";
  let size = "";
  let preview: number[] = [];
  try {
    const {i, cursor} = checked();
    preview = [0, 1, 2].map((n) => occurrence(i, cursor + n)).filter(isFinite);
    size = fileSize(
      byteRate(kind, snapshot.settings.sampleRate, format) * i.seconds
    );
  } catch (e) {
    issue = storageError(e);
  }
  const submit = async () => {
    setPending(true);
    try {
      const {i, cursor} = checked();
      if (!name.trim()) {
        throw Error("Enter a schedule name.");
      }
      await save({
        settings: snapshot.settings,
        monitor: snapshot.monitor,
        generated: snapshot.generated,
        id: plan?.id ?? crypto.randomUUID(),
        version: plan?.version ?? 0,
        name: name.trim(),
        kind,
        folder: folder === undefined ? undefined : noteFolder(folder),
        interval: i,
        cursor,
        paused: plan?.paused ?? false,
        last: plan?.last
      });
      close();
    } catch (e) {
      setError(storageError(e));
    } finally {
      setPending(false);
    }
  };

  return {
    submit,
    name,
    setName,
    kind,
    setKind,
    snapshot,
    setSnapshot,
    advanced,
    changeMode,
    spec,
    setSpec,
    setError,
    fields,
    offset,
    update,
    scale,
    setScale,
    minute,
    setMinute,
    preview,
    size,
    folder,
    setFolder,
    error,
    issue,
    pending
  };
};
