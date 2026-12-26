/** A number whose digits roll over when it changes. */
export function Roll({ value }: { value: number }) {
  const digits = String(value).split("");
  return (
    <span className="roll" aria-label={String(value)} role="text">
      {digits.map((d, i) => <span key={digits.length - i} aria-hidden="true"><i style={{ "--d": d } as React.CSSProperties}>{"0123456789".split("").map((n) => <b key={n}>{n}</b>)}</i></span>)}
    </span>
  );
}
