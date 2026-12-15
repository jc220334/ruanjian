export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeOpacity="0.9"
        />
        <polygon
          points="15.8 8.2 13.4 13.4 8.2 15.8 10.6 10.6 15.8 8.2"
          fill="currentColor"
        />
        <circle cx="12" cy="12" r="1.4" fill="var(--accent-on)" />
      </svg>
    </span>
  );
}
