import Markdown, {defaultUrlTransform} from "react-markdown";
import type {Asset} from "../library/db";
import {isPicture, linkId} from "../library/links";
import {Media} from "../library/Media";
import {useMemo, useRef} from "react";
import gfm from "remark-gfm";
import type {Root, Element, ElementContent} from "hast";
import type {DecoderId} from "../model";
import {decoderLabel, tuningLinks, type Tuning} from "./tuning";

// Transform only visible prose after parsing. Never touch link destinations,
// existing links, code examples or raw HTML. Markdown itself cannot create buttons.
const frequencies = () => {
  const visit = (node: Root | Element) => {
    if (
      node.type === "element" &&
      ["code", "pre", "a"].includes(node.tagName)
    ) {
      return;
    }
    node.children = node.children.flatMap((child): ElementContent[] => {
      if (child.type === "element") {
        visit(child);
      }
      if (child.type !== "text") {
        return child.type === "doctype" ? [] : [child];
      }
      const links = tuningLinks(child.value);
      if (!links.length) {
        return [child];
      }
      let at = 0;
      const result: ElementContent[] = [];
      for (const link of links) {
        if (link.start > at) {
          result.push({
            type: "text",
            value: child.value.slice(at, link.start)
          });
        }
        result.push({
          type: "element",
          tagName: "button",
          properties: {value: String(link.hz), name: link.decoder ?? ""},
          children: [{type: "text", value: link.label}]
        });
        at = link.end;
      }
      if (at < child.value.length) {
        result.push({type: "text", value: child.value.slice(at)});
      }
      return result;
    });
  };
  return visit;
};

interface INoteMarkdownProps {
  body: string;
  decoder: DecoderId;
  disabled: boolean;
  onTune: (tune: Tuning) => void;
  assets: Map<string, Asset>;
  onBrowse: (id: string) => void;
}

export const NoteMarkdown: React.FC<INoteMarkdownProps> = ({
  body,
  decoder,
  disabled,
  onTune,
  assets,
  onBrowse
}) => {
  // RF telemetry updates frequently. Reuse the parsed Markdown and keep
  // focused buttons mounted while tuning against the latest receiver state.
  const tune = useRef(onTune);
  tune.current = onTune;

  return useMemo(
    () => (
      <article className="note-markdown">
        <Markdown
          skipHtml
          urlTransform={(url) => (linkId(url) ? url : defaultUrlTransform(url))}
          remarkPlugins={[gfm]}
          rehypePlugins={[frequencies]}
          components={{
            button: ({children, value, name}) => {
              const mode = (name || decoder) as DecoderId;
              return (
                <button
                  type="button"
                  className="note-frequency"
                  disabled={disabled}
                  title={`Tune ${typeof children === "string" ? children : String(value ?? "")} · ${decoderLabel(mode)}`}
                  onClick={() =>
                    tune.current({hz: Number(value), decoder: mode})
                  }
                >
                  {children} <span>{decoderLabel(mode)}</span>
                </button>
              );
            },
            // Keep notes local even if pasted Markdown embeds a tracking pixel.
            img: ({alt, src}) => {
              const id = linkId(typeof src === "string" ? src : undefined);
              const item = assets.get(id);
              if (item && isPicture(item)) {
                return <Media item={item} alt={alt} />;
              }
              return (
                <em>
                  {id ? "Image unavailable · " : ""}
                  {alt || "Image"}
                </em>
              );
            },
            a: ({href, children}) => {
              if (linkId(href)) {
                if (assets.has(linkId(href))) {
                  return (
                    <button
                      className="note-file-link"
                      onClick={() => onBrowse(linkId(href))}
                    >
                      {children}
                    </button>
                  );
                }
                return <em>{children} · file missing</em>;
              }
              if (href && /^https?:\/\//i.test(href)) {
                return (
                  <a href={href} target="_blank" rel="noopener noreferrer">
                    {children}
                  </a>
                );
              }
              return <>{children}</>;
            },
            table: ({children}) => (
              <div className="note-table">
                <table>{children}</table>
              </div>
            )
          }}
        >
          {body}
        </Markdown>
      </article>
    ),
    [body, decoder, disabled, assets, onBrowse]
  );
};
