export type Metrics = {
  rms: number;
  clipping: number;
  cpu: number;
  backlog: number;
  samples: number;
  stereo: boolean;
};
export const emptyMetrics: Metrics = {
  rms: -120,
  clipping: 0,
  cpu: 0,
  backlog: 0,
  samples: 0,
  stereo: false
};

export const receiverStatus = (
  source: "idle" | "live" | "test" | "replay"
): string => {
  switch (source) {
    case "idle":
      return "IDLE";
    case "test":
      return "TEST SOURCE";
    case "live":
      return "RECEIVING";
    case "replay":
      return "REPLAY";
  }
};
