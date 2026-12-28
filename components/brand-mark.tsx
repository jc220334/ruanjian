export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M5 17L10.5 7L14.5 13L19 7"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="5" cy="17" r="1.9" fill="currentColor" />
        <circle cx="19" cy="7" r="1.9" fill="currentColor" />
      </svg>
    </span>
  );
}
