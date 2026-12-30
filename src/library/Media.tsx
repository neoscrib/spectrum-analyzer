import {useEffect, useState} from "react";
import type {Asset} from "./db";
import {assetFile} from "./storage";
import {isPicture} from "./links";

// Resolve only IDs in the local catalog. Never put an uploaded document, HTML
// or SVG in a browsing context. Release the URL on navigation and unmount.
interface IMediaProps {
  item: Asset;
  alt?: string | undefined;
}

export const Media: React.FC<IMediaProps> = ({item, alt}) => {
  const [url, setUrl] = useState("");
  const [missing, setMissing] = useState(false);
  useEffect(() => {
    let active = true;
    let src = "";
    setMissing(false);
    setUrl("");
    assetFile(item)
      .then((file) => {
        if (active) {
          src = URL.createObjectURL(file);
          setUrl(src);
        }
      })
      .catch(() => {
        if (active) {
          setMissing(true);
        }
      });
    return () => {
      active = false;
      if (src) {
        URL.revokeObjectURL(src);
      }
    };
  }, [item]);
  if (missing) {
    return <em>Preview unavailable · {item.name}</em>;
  }
  if (!url) {
    return <span>Loading {item.name}…</span>;
  }
  if (isPicture(item)) {
    return (
      <img
        className="asset-picture"
        loading="lazy"
        src={url}
        alt={alt || item.name}
        onError={() => setMissing(true)}
      />
    );
  }

  return (
    <audio
      controls
      preload="none"
      src={url}
      aria-label={item.name}
      onError={() => setMissing(true)}
    />
  );
};
