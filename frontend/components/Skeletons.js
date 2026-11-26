export function SkeletonCards({ count = 4 }) {
  return (
    <div className="skeleton-grid" aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <div className="skeleton skeleton-card" key={index} />
      ))}
    </div>
  );
}

export function SkeletonRows({ count = 4 }) {
  return (
    <div aria-hidden="true" style={{ marginTop: 8 }}>
      {Array.from({ length: count }).map((_, index) => (
        <div className="skeleton skeleton-row" key={index} />
      ))}
    </div>
  );
}
