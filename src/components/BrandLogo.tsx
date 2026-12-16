/**
 * Custom geometric Free Walls brand mark: a framed wallpaper/viewfinder
 * silhouette with a two-tone horizon peak and sun/aperture dot.
 */
export function BrandLogo({ size = 34 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="0.5"
        y="0.5"
        width="35"
        height="35"
        rx="10"
        className="fill-[#09090B] stroke-zinc-900/15 dark:fill-[#18181B] dark:stroke-white/15"
      />
      <rect
        x="8"
        y="6"
        width="20"
        height="24"
        rx="3.5"
        fill="#09090B"
        stroke="#FAFAFA"
        strokeWidth="1.6"
      />
      <clipPath id="fw-viewport-clip">
        <rect x="10.2" y="8.2" width="15.6" height="19.6" rx="2" />
      </clipPath>
      <g clipPath="url(#fw-viewport-clip)">
        <rect x="10.2" y="8.2" width="15.6" height="19.6" fill="#27272A" />
        <circle cx="21" cy="12.6" r="2" fill="#FAFAFA" />
        <path d="M16 28L23 19.5L28 28H16Z" fill="#A1A1AA" />
        <path d="M9 28L16.5 17.5L24.5 28H9Z" fill="#FAFAFA" />
      </g>
    </svg>
  );
}
