/** A pen drawing while something loads, with a plain sentence about what. */
export function LoadingPanel({ title, description }: { title: string; description?: string }) {
  return (
    <div role="status" aria-live="polite" className="loading">
      <svg viewBox="0 0 120 24" width="120" height="24" aria-hidden="true">
        <path d="M0 12h18l4-6 5 13 5-17 6 20 5-15 4 9 4-4h12l3-4 4 9 4-7 3 2h34" pathLength="1" />
      </svg>
      <div>
        <p>{title}</p>
        {description && <small>{description}</small>}
      </div>
    </div>
  );
}
