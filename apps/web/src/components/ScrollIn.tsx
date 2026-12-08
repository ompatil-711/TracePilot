import { motion, useScroll, useSpring, useTransform } from "motion/react";
import { useRef, type ReactNode } from "react";

type From = "left" | "right" | "bottom";

export function ScrollIn({
  children,
  className = "",
  from = "bottom",
  distance,
}: {
  children: ReactNode;
  className?: string;
  from?: From;
  distance?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "start 0.7"] });
  const progress = useSpring(scrollYProgress, { stiffness: 220, damping: 40, restDelta: 0.001 });
  const gap = distance ?? (from === "bottom" ? 32 : 56);
  const start = from === "left" ? -gap : gap;
  const shift = useTransform(progress, [0, 1], [start, 0]);
  const opacity = useTransform(progress, [0, 0.8], [0.35, 1]);
  const style = from === "bottom" ? { y: shift, opacity } : { x: shift, opacity };

  return (
    <motion.div ref={ref} className={className} style={style}>
      {children}
    </motion.div>
  );
}
