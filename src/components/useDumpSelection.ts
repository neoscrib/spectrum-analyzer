import {useEffect, useRef, useState} from "react";
import type {formatOokDump} from "../ook/model";
import type {Inspection} from "./ook-inspection";

export interface DumpSelectionState {
  copy: (kind: string, value: string) => Promise<void>;
  copied: string | null;
  binary: React.RefObject<HTMLPreElement | null>;
  hex: React.RefObject<HTMLPreElement | null>;
  copyError: string;
}

interface DumpSelectionOptions {
  hover: Inspection | null;
  dump: ReturnType<typeof formatOokDump>;
}

export const useDumpSelection = ({
  hover,
  dump
}: DumpSelectionOptions): DumpSelectionState => {
  const [copied, setCopied] = useState<string | null>(null);
  const [copyError, setCopyError] = useState("");
  const binary = useRef<HTMLPreElement>(null);
  const hex = useRef<HTMLPreElement>(null);
  useEffect(() => {
    if (!hover || hover.firstBit < 0) {
      return;
    }
    // Scroll only each dump's viewport, never the page under the pointer.
    for (const [ref, selector] of [
      [binary, `.ook-bit[data-bit-index="${hover.firstBit}"]`],
      [
        hex,
        `.ook-hex-group[data-byte-index="${Math.floor(hover.firstBit / 8)}"]`
      ]
    ] as const) {
      const pre = ref.current;
      const item = pre?.querySelector<HTMLElement>(selector);
      if (!pre || !item) {
        continue;
      }
      if (item.offsetTop < pre.scrollTop + 8) {
        pre.scrollTop = item.offsetTop - 8;
      } else if (
        item.offsetTop + item.offsetHeight >
        pre.scrollTop + pre.clientHeight - 8
      ) {
        pre.scrollTop =
          item.offsetTop + item.offsetHeight - pre.clientHeight + 8;
      }
      if (item.offsetLeft < pre.scrollLeft + 8) {
        pre.scrollLeft = item.offsetLeft - 8;
      } else if (
        item.offsetLeft + item.offsetWidth >
        pre.scrollLeft + pre.clientWidth - 8
      ) {
        pre.scrollLeft =
          item.offsetLeft + item.offsetWidth - pre.clientWidth + 8;
      }
    }
  }, [hover?.firstBit, hover?.endBit]);
  useEffect(() => {
    setCopied(null);
    setCopyError("");
  }, [dump?.binary, dump?.hex]);
  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async (kind: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(kind);
      setCopyError("");
    } catch {
      setCopyError(
        "Copy is unavailable here. Select the dump text to copy it."
      );
    }
  };

  return {
    copy,
    copied,
    binary,
    hex,
    copyError
  };
};
