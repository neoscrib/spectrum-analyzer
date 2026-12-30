import {useEffect, useRef} from "react";
import type {GoesFile} from "../goes/model";
import {fileBlob} from "./goes-file";

interface IGoesGraphicProps {
  file: GoesFile;
}

export const GoesGraphic: React.FC<IGoesGraphicProps> = ({file}) => {
  const image = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const node = image.current;
    if (!node) {
      return;
    }
    const value = URL.createObjectURL(fileBlob(file));
    node.src = value;
    return () => URL.revokeObjectURL(value);
  }, [file]);

  return <img alt={file.name} ref={image} />;
};
