export interface BossBotAvatarProps {
  size?: number;
  glow?: boolean;
  class?: string;
}

/** Crowned purple-visor Boss Bot avatar matching the SPARK concept design. */
export function BossBotAvatar(props: BossBotAvatarProps) {
  const size = () => props.size ?? 40;
  return (
    <div
      class={[
        "relative flex shrink-0 items-center justify-center rounded-xl",
        props.glow ? "shadow-[0_0_24px_rgba(168,85,247,0.55)]" : "",
        props.class ?? "",
      ].join(" ")}
      style={{ width: `${size()}px`, height: `${size()}px` }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" class="h-full w-full" fill="none">
        <defs>
          <radialGradient id="bb-bg" cx="50%" cy="38%" r="65%">
            <stop offset="0%" stop-color="#6d28d9" />
            <stop offset="55%" stop-color="#2e1065" />
            <stop offset="100%" stop-color="#0f0a1d" />
          </radialGradient>
          <linearGradient id="bb-crown" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#fde68a" />
            <stop offset="50%" stop-color="#f59e0b" />
            <stop offset="100%" stop-color="#b45309" />
          </linearGradient>
          <linearGradient id="bb-shell" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#e9d5ff" />
            <stop offset="45%" stop-color="#9ca3af" />
            <stop offset="100%" stop-color="#374151" />
          </linearGradient>
          <linearGradient id="bb-visor" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#1e1b4b" />
            <stop offset="100%" stop-color="#090714" />
          </linearGradient>
        </defs>
        <rect x="2" y="2" width="60" height="60" rx="16" fill="url(#bb-bg)" stroke="#a855f7" stroke-opacity="0.5" stroke-width="1.5" />
        {/* Shoulders */}
        <path d="M14 57c1-9 9-14 18-14s17 5 18 14H14Z" fill="#4c1d95" stroke="#c084fc" stroke-opacity="0.4" stroke-width="1.2" />
        <path d="M27 45l5 8 5-8" fill="#a855f7" fill-opacity="0.7" />
        {/* Ears */}
        <rect x="13" y="27" width="4" height="10" rx="2" fill="#9ca3af" />
        <rect x="47" y="27" width="4" height="10" rx="2" fill="#9ca3af" />
        {/* Helmet */}
        <rect x="16" y="18" width="32" height="24" rx="11" fill="url(#bb-shell)" />
        {/* Visor */}
        <rect x="20" y="23" width="24" height="14" rx="6" fill="url(#bb-visor)" stroke="#a855f7" stroke-opacity="0.75" stroke-width="1.2" />
        {/* Glowing eyes */}
        <ellipse cx="27" cy="30" rx="3" ry="2.2" fill="#e879f9" />
        <ellipse cx="37" cy="30" rx="3" ry="2.2" fill="#e879f9" />
        <circle cx="27" cy="29.5" r="1.1" fill="#ffffff" />
        <circle cx="37" cy="29.5" r="1.1" fill="#ffffff" />
        {/* Golden crown */}
        <path
          d="M21 19 19 10l7 4.5L32 7l6 7.5L45 10l-2 9H21Z"
          fill="url(#bb-crown)"
          stroke="#fef3c7"
          stroke-width="0.8"
          stroke-linejoin="round"
        />
        <circle cx="32" cy="14" r="1.5" fill="#c084fc" />
      </svg>
    </div>
  );
}
