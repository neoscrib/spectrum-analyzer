import {expect} from "vitest";
import reference from "./vectors.json";
import type {AisRawFrame} from "./model";

export const raw = (name: string, seconds = 0): AisRawFrame => {
  const v = reference.vectors.find((v) => v.name === name)!;
  return {
    channel: v.channel as "A" | "B",
    sample: seconds * 2400000,
    seconds,
    bits: v.bits,
    hex: v.hex,
    fcsHex: "0000",
    fcsValid: true,
    frequencyOffsetHz: 0,
    signalDbfs: -25
  };
};

const approximate = (value: number, precision: number) => {
  return expect.closeTo(value, precision);
};

export const expectedFields = (
  e: (typeof reference.vectors)[number]["expected"]
): Record<string, unknown> => {
  const fields: Record<string, unknown> = {};
  if (
    [1, 2, 3, 4, 9, 11, 18, 19, 21, 27].includes(e.msg_type) &&
    e.lon !== undefined &&
    e.lat !== undefined
  ) {
    fields.position =
      Math.abs(e.lon) > 180 || Math.abs(e.lat) > 90
        ? null
        : {lon: approximate(e.lon, 4), lat: approximate(e.lat, 4)};
  }
  if ([1, 2, 3, 9, 18, 19, 27].includes(e.msg_type)) {
    if (e.speed !== undefined) {
      fields.sog =
        e.speed >= 102.3 && e.msg_type !== 9 && e.msg_type !== 27
          ? null
          : approximate(e.speed, 1);
    }
    if (e.course !== undefined) {
      fields.cog = e.course >= 360 ? null : approximate(e.course, 1);
    }
    if (e.heading !== undefined) {
      fields.heading = e.heading === 511 ? null : approximate(e.heading, 1);
    }
  }
  if (e.shipname !== undefined) {
    fields.name = e.shipname.trim() || null;
  }
  if (e.callsign !== undefined) {
    fields.callsign = e.callsign.trim() || null;
  }
  if (e.destination !== undefined) {
    fields.destination = e.destination.trim() || null;
  }
  if (
    e.to_bow !== undefined &&
    e.to_stern !== undefined &&
    e.to_port !== undefined &&
    e.to_starboard !== undefined &&
    e.to_bow + e.to_stern + e.to_port + e.to_starboard > 0
  ) {
    fields.dimensions = {
      bow: e.to_bow,
      stern: e.to_stern,
      port: e.to_port,
      starboard: e.to_starboard
    };
  }
  return fields;
};
