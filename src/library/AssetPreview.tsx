import {Summary} from "../components/Summary";
import {useState} from "react";
import type {Asset} from "./db";
import {Media} from "./Media";

interface IAssetPreviewProps {
  item: Asset;
  expanded: boolean;
}

export const AssetPreview: React.FC<IAssetPreviewProps> = ({
  item,
  expanded
}) => {
  const [open, setOpen] = useState(expanded);

  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <Summary>Preview</Summary>
      {open && <Media item={item} />}
    </details>
  );
};
