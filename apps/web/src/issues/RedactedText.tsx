import { splitRedacted } from "./issue-format";

export function RedactedText({ text }: { text: string }) {
  return (
    <>
      {splitRedacted(text).map((part, index) =>
        part.redacted ? (
          <span
            key={index}
            title="Removed by TracePilot before it was stored"
            className="rounded-[3px] border border-ok/40 bg-ok-wash px-1 text-ok"
          >
            [REDACTED]
          </span>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}
