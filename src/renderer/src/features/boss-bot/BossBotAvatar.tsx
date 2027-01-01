import { createUniqueId } from "solid-js";

export interface BossBotAvatarProps {
  size?: number;
  glow?: boolean;
  class?: string;
}

export function BossBotAvatar(props: BossBotAvatarProps) {
  const size = () => props.size ?? 40;
  const uid = createUniqueId();
  const bgId = `bb-bg-${uid}`;
  const crownId = `bb-crown-${uid}`;
  const shellId = `bb-shell-${uid}`;
  const visorId = `bb-visor-${uid}`;
  const glowId = `bb-eye-glow-${uid}`;
  return (
    <div
      class={[
        "relative flex shrink-0 items-center justify-center rounded-xl transition-shadow duration-200",
        props.glow ? "shadow-[0_0_26px_rgba(168,85,247,0.55)]" : "shadow-[0_4px_12px_rgba(88,28,135,0.35)]",
        props.class ?? "",
      ].join(" ")}
      style={{ width: `${size()}px`, height: `${size()}px` }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" class="h-full w-full" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="32%" r="72%">
            <stop offset="0%" stop-color="#7c3aed" />
            <stop offset="52%" stop-color="#2e1065" />
            <stop offset="100%" stop-color="#0b0618" />
          </radialGradient>
          <linearGradient id={crownId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#fef08a" />
            <stop offset="48%" stop-color="#f59e0b" />
            <stop offset="100%" stop-color="#b45309" />
          </linearGradient>
          <linearGradient id={shellId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#f5f3ff" />
            <stop offset="45%" stop-color="#a78bfa" />
            <stop offset="100%" stop-color="#4c1d95" />
          </linearGradient>
          <linearGradient id={visorId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#1e1b4b" />
            <stop offset="100%" stop-color="#070410" />
          </linearGradient>
          <filter id={glowId} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="1.6" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        <rect
          x="1.5"
          y="1.5"
          width="61"
          height="61"
          rx="16"
          fill={`url(#${bgId})`}
          stroke="#c084fc"
          stroke-opacity="0.55"
          stroke-width="1.5"
        />
        <path
          d="M14 58c1.2-9 9-14 18-14s16.8 5 18 14H14Z"
          fill="#3b0764"
          stroke="#d8b4fe"
          stroke-opacity="0.35"
          stroke-width="1.2"
        />
        <path d="M26 45l6 9 6-9" fill="#a855f7" fill-opacity="0.75" />
        <rect x="12.5" y="27" width="4" height="10" rx="2" fill="#c4b5fd" fill-opacity="0.85" />
        <rect x="47.5" y="27" width="4" height="10" rx="2" fill="#c4b5fd" fill-opacity="0.85" />
        <rect x="16" y="18.5" width="32" height="23.5" rx="11" fill={`url(#${shellId})`} />
        <path d="M22 21.5c5-2.5 15-2.5 20 0" stroke="#ffffff" stroke-opacity="0.5" stroke-width="1.2" stroke-linecap="round" />
        <rect
          x="19.5"
          y="23.5"
          width="25"
          height="14"
          rx="6.5"
          fill={`url(#${visorId})`}
          stroke="#c084fc"
          stroke-opacity="0.8"
          stroke-width="1.2"
        />
        <g filter={`url(#${glowId})`}>
          <ellipse cx="26.8" cy="30.5" rx="3.1" ry="2.2" fill="#f0abfc" />
          <ellipse cx="37.2" cy="30.5" rx="3.1" ry="2.2" fill="#f0abfc" />
        </g>
        <circle cx="26.8" cy="30" r="1.15" fill="#ffffff" />
        <circle cx="37.2" cy="30" r="1.15" fill="#ffffff" />
        <path
          d="M21 19 19 10.5l7.2 4.3L32 7l5.8 7.8L45 10.5 43 19H21Z"
          fill={`url(#${crownId})`}
          stroke="#fef9c3"
          stroke-width="0.9"
          stroke-linejoin="round"
        />
        <circle cx="32" cy="14" r="1.6" fill="#d8b4fe" />
      </svg>
    </div>
  );
}
