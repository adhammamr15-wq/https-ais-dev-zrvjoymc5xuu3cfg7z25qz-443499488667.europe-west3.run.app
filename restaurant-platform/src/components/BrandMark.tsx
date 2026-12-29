export function BrandMark({
  inverted = false,
  compact = false,
}: {
  inverted?: boolean;
  compact?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <svg
        width={compact ? 30 : 34}
        height={compact ? 30 : 34}
        viewBox="0 0 40 40"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          width="40"
          height="40"
          rx="10"
          fill={inverted ? '#FFFFFF' : '#111315'}
        />
        <path
          d="M11 26.5C11 19.6 15.03 14.5 20 14.5C24.97 14.5 29 19.6 29 26.5"
          stroke="#B85A14"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d="M15.5 26.5C15.5 23.2 17.51 20.5 20 20.5C22.49 20.5 24.5 23.2 24.5 26.5"
          stroke={inverted ? '#111315' : '#FFFFFF'}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="20" cy="10.5" r="2.2" fill="#B85A14" />
        <line
          x1="9"
          y1="29.5"
          x2="31"
          y2="29.5"
          stroke={inverted ? '#111315' : '#FFFFFF'}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
      <span
        className={`font-display font-extrabold tracking-tight ${
          compact ? 'text-lg' : 'text-xl'
        } ${inverted ? 'text-white' : 'text-[#111315]'}`}
      >
        مطاعم مصر
      </span>
    </span>
  );
}
