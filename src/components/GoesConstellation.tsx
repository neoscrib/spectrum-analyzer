import {useEffect, useRef} from "react";

interface IGoesConstellationProps {
  points?: Float32Array | undefined;
}

export const GoesConstellation: React.FC<IGoesConstellationProps> = ({
  points
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) {
      return;
    }
    ctx.clearRect(0, 0, 240, 120);
    ctx.fillStyle = "#283640";
    ctx.fillRect(120, 0, 1, 120);
    ctx.fillRect(0, 60, 240, 1);
    ctx.fillStyle = "rgba(125,233,191,0.6)";
    if (points) {
      for (let i = 0; i + 1 < points.length; i += 2) {
        ctx.fillRect(120 + points.at(i)! * 54, 60 - points[i + 1]! * 54, 2, 2);
      }
    }
  }, [points]);

  return (
    <canvas
      ref={ref}
      width="240"
      height="120"
      aria-label="BPSK constellation"
    />
  );
};
