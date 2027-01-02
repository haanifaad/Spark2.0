import { createUniqueId } from "solid-js";

export interface BossBotAvatarProps {
  size?: number;
  glow?: boolean;
  class?: string;
}

export function BossBotAvatar(props: BossBotAvatarProps) {
  const size = () => props.size ?? 32;
  const uid = createUniqueId();
  const bgId = `bb-bg-${uid}`;
  const crownId = `bb-crown-${uid}`;
  const shellId = `bb-shell-${uid}`;
  const visorId = `bb-visor-${uid}`;
  return (
    <div
      class={["relative flex shrink-0 items-center justify-center rounded-lg", props.class ?? ""].join(" ")}
      style={{
        width: `${size()}px`,
        height: `${size()}px`,
        "box-shadow": props.glow ? "0 0 0 1px rgba(255,255,255,0.14)" : undefined,
      }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 64 64" class="h-full w-full" fill="none" aria-hidden="true">
        <defs>
          <radialGradient id={bgId} cx="50%" cy="30%" r="75%">
            <stop offset="0%" stop-color="#3f3f46" />
            <stop offset="58%" stop-color="#27272a" />
            <stop offset="100%" stop-color="#18181b" />
          </radialGradient>
          <linearGradient id={crownId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#f4f4f5" />
            <stop offset="100%" stop-color="#a1a1aa" />
          </linearGradient>
          <linearGradient id={shellId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stop-color="#fafafa" />
            <stop offset="55%" stop-color="#d4d4d8" />
            <stop offset="100%" stop-color="#71717a" />
          </linearGradient>
          <linearGradient id={visorId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stop-color="#18181b" />
            <stop offset="100%" stop-color="#09090b" />
          </linearGradient>
        </defs>
        <rect
          x="1.5"
          y="1.5"
          width="61"
          height="61"
          rx="16"
          fill={`url(#${bgId})`}
          stroke="rgba(255,255,255,0.14)"
          stroke-width="1.5"
        />
        <path
          d="M15 57c1.2-8.5 8.5-13 17-13s15.8 4.5 17 13H15Z"
          fill="#27272a"
          stroke="rgba(255,255,255,0.12)"
          stroke-width="1.1"
        />
        <rect x="16" y="19" width="32" height="23" rx="11" fill={`url(#${shellId})`} />
        <rect
          x="20"
          y="24"
          width="24"
          height="13"
          rx="6"
          fill={`url(#${visorId})`}
        />
        <circle cx="27" cy="30.5" r="2.2" fill="#e4e4e7" />
        <circle cx="37" cy="30.5" r="2.2" fill="#e4e4e7" />
        <path
          d="M22 19.5 20.5 12l6.5 4L32 9l5 7 6.5-4L42 19.5H22Z"
          fill={`url(#${crownId})`}
          stroke-linejoin="round"
        />
      </svg>
    </div>
  );
}
