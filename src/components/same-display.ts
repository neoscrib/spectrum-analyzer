import type {SameRecord} from "../same/model";

export const verified = (r: Pick<SameRecord, "verification">): string =>
  ({
    single: "Single header · unconfirmed",
    agreed: "Repeated headers agree",
    recovered: "Recovered from repeated headers",
    unverified: "Incomplete / unverified"
  })[r.verification];

export const local = (date: string): string => new Date(date).toLocaleString();
