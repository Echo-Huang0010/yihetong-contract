import { useId, type SVGProps } from 'react'

export type PortalIconProps = SVGProps<SVGSVGElement> & {
  size?: number
}

function baseProps(size = 20, props?: PortalIconProps) {
  const { className, ...rest } = props || {}
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.55,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true as const,
    className: className ? `cp-icon ${className}` : 'cp-icon',
    ...rest,
  }
}

export function PortalIconSeal({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <ellipse cx="12" cy="18.5" rx="6.5" ry="2.4" fill="currentColor" fillOpacity="0.13" />
      <path d="M9.5 6.5a2.5 2.5 0 1 1 5 0c0 1.6-1.1 2.4-1.1 4.1h-2.8c0-1.7-1.1-2.5-1.1-4.1Z" fill="currentColor" fillOpacity="0.13" />
      <path d="M9.5 6.5a2.5 2.5 0 1 1 5 0c0 1.6-1.1 2.4-1.1 4.1h-2.8c0-1.7-1.1-2.5-1.1-4.1Z" />
      <rect x="6" y="10.6" width="12" height="3.2" rx="1.4" />
      <path d="M7.2 13.8v1.9h9.6v-1.9" />
      <ellipse cx="12" cy="18.8" rx="6.8" ry="2.2" />
    </svg>
  )
}

export function PortalIconDesktop({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3" y="4" width="18" height="12.2" rx="2" fill="currentColor" fillOpacity="0.12" />
      <rect x="3" y="4" width="18" height="12.2" rx="2" />
      <path d="M8.5 20h7M12 16.2V20M6.8 8.2h5.4M6.8 11.4h3.6" />
      <circle cx="16.2" cy="10.8" r="1.8" />
    </svg>
  )
}

export function PortalIconMobile({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="6.2" y="2.8" width="11.6" height="18.4" rx="2.4" fill="currentColor" fillOpacity="0.12" />
      <rect x="6.2" y="2.8" width="11.6" height="18.4" rx="2.4" />
      <path d="M10.2 5.6h3.6M9.2 14.8c1.3-1.2 2.3-1.2 3-.2.6.8 1.5.7 2.6-.4" />
      <circle cx="12" cy="18.2" r="0.8" fill="currentColor" />
    </svg>
  )
}

export function PortalIconAdmin({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3.2" y="4.2" width="17.6" height="15.6" rx="2.2" fill="currentColor" fillOpacity="0.12" />
      <rect x="3.2" y="4.2" width="17.6" height="15.6" rx="2.2" />
      <path d="M7 9.2h10M7 14.8h10" />
      <circle cx="10.2" cy="9.2" r="1.7" fill="currentColor" />
      <circle cx="14.2" cy="14.8" r="1.7" fill="currentColor" />
    </svg>
  )
}

export function PortalIconApi({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3.5" y="4.5" width="7" height="7" rx="1.6" fill="currentColor" fillOpacity="0.13" />
      <rect x="13.5" y="12.5" width="7" height="7" rx="1.6" fill="currentColor" fillOpacity="0.13" />
      <rect x="3.5" y="4.5" width="7" height="7" rx="1.6" />
      <rect x="13.5" y="12.5" width="7" height="7" rx="1.6" />
      <path d="M10.5 8h4a2 2 0 0 1 2 2v2.5M13.5 16h-4a2 2 0 0 1-2-2v-2.5" />
    </svg>
  )
}

export function PortalIconTemplate({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="4" y="3.5" width="13" height="17" rx="1.8" fill="currentColor" fillOpacity="0.12" />
      <path d="M12.2 20.5H5.8A1.8 1.8 0 0 1 4 18.7V5.3A1.8 1.8 0 0 1 5.8 3.5h9.4A1.8 1.8 0 0 1 17 5.3v5.2" />
      <path d="M7.4 7.8h6.2M7.4 11.2h4.4" />
      <rect x="14" y="14.5" width="6.5" height="5.5" rx="1.2" fill="currentColor" fillOpacity="0.18" />
      <rect x="14" y="14.5" width="6.5" height="5.5" rx="1.2" />
      <path d="M15.6 14.5v-1.4a1.7 1.7 0 0 1 3.4 0v1.4" />
    </svg>
  )
}

export function PortalIconAudit({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3h8.3L19 7.2V19a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19V4.5Z" fill="currentColor" fillOpacity="0.12" />
      <path d="M13.5 20.5h-7A1.5 1.5 0 0 1 5 19V4.5A1.5 1.5 0 0 1 6.5 3h8.3L19 7.2v4.3" />
      <path d="M8.2 8.2h5.2M8.2 11.5h3.6" />
      <circle cx="16.2" cy="16.2" r="2.8" />
      <path d="m18.3 18.3 2.1 2.1" />
    </svg>
  )
}

export function PortalIconDiff({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3" y="4" width="7.8" height="16" rx="1.5" fill="currentColor" fillOpacity="0.12" />
      <rect x="13.2" y="4" width="7.8" height="16" rx="1.5" fill="currentColor" fillOpacity="0.18" />
      <rect x="3" y="4" width="7.8" height="16" rx="1.5" />
      <rect x="13.2" y="4" width="7.8" height="16" rx="1.5" />
      <path d="M5.5 8.5h3M5.5 12h2.2M15.6 8.5h3M15.6 12h3M15.6 15.5h2.2" />
    </svg>
  )
}

export function PortalIconVideo({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="3" y="6.2" width="12.5" height="11.6" rx="2.2" fill="currentColor" fillOpacity="0.12" />
      <rect x="3" y="6.2" width="12.5" height="11.6" rx="2.2" />
      <path d="m15.5 10.2 5.2-2.7v9l-5.2-2.7" />
      <circle cx="9.2" cy="12" r="2.2" />
    </svg>
  )
}

export function PortalIconShield({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M12 3.2 19 6v5.6c0 4.5-2.9 7.9-7 9.4-4.1-1.5-7-4.9-7-9.4V6l7-2.8Z" fill="currentColor" fillOpacity="0.13" />
      <path d="M12 3.2 19 6v5.6c0 4.5-2.9 7.9-7 9.4-4.1-1.5-7-4.9-7-9.4V6l7-2.8Z" />
      <path d="m9.2 11.8 2 2 3.8-4" />
    </svg>
  )
}

export function PortalIconQr({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.2" fill="currentColor" fillOpacity="0.14" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" fill="currentColor" fillOpacity="0.14" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" fill="currentColor" fillOpacity="0.14" />
      <rect x="4" y="4" width="6.5" height="6.5" rx="1.2" />
      <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" />
      <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" />
      <path d="M14 14h2.5v2.5H14zM17.5 17.5H20V20h-2.5z" />
    </svg>
  )
}

export function PortalIconSun({ size = 16, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <circle cx="12" cy="12" r="4.2" fill="currentColor" fillOpacity="0.16" />
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.8v2.1M12 19.1v2.1M4.9 4.9l1.5 1.5M17.6 17.6l1.5 1.5M2.8 12h2.1M19.1 12h2.1M4.9 19.1l1.5-1.5M17.6 6.4l1.5-1.5" />
    </svg>
  )
}

export function PortalIconMoon({ size = 16, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M19.5 14.5A7.8 7.8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" fill="currentColor" fillOpacity="0.14" />
      <path d="M19.5 14.5A7.8 7.8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" />
    </svg>
  )
}

export function PortalVermilionSealSvg({ label = '电子合同专用章' }: { label?: string }) {
  const arc = useId()
  return (
    <svg viewBox="0 0 104 104" className="cp-vermilion-seal-svg" aria-hidden="true">
      <defs><path id={arc} d="M18 53a34 34 0 0 1 68 0" /></defs>
      <circle cx="52" cy="52" r="47" fill="currentColor" fillOpacity="0.025" stroke="currentColor" strokeWidth="3" />
      <circle cx="52" cy="52" r="43" fill="none" stroke="currentColor" strokeWidth="0.8" />
      <polygon
        points="52,32 56.7,45.2 70.5,45.6 59.5,54 63.5,67.2 52,59.4 40.5,67.2 44.5,54 33.5,45.6 47.3,45.2"
        fill="currentColor"
        fillOpacity="0.86"
      />
      <text
        x="52"
        y="82"
        textAnchor="middle"
        fill="currentColor"
        fontSize="10"
        fontWeight="700"
        letterSpacing="1"
      >
        {label}
      </text>
      <text textAnchor="middle" fill="currentColor" fontSize="9.4" fontWeight="700" letterSpacing="2">
        <textPath href={`#${arc}`} startOffset="50%">实名核验电子签章</textPath>
      </text>
    </svg>
  )
}

export function PortalIconCheck({ size = 16, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <circle cx="12" cy="12" r="8.8" fill="currentColor" fillOpacity="0.13" />
      <path d="m7.8 12.3 2.8 2.8 5.7-5.9" />
    </svg>
  )
}

export function PortalIconUsers({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <circle cx="9" cy="8.5" r="3" fill="currentColor" fillOpacity="0.13" />
      <circle cx="9" cy="8.5" r="3" />
      <path d="M3.8 18.5a5.4 5.4 0 0 1 10.4 0" />
      <circle cx="16.5" cy="9.5" r="2.2" />
      <path d="M15.2 18.5a4.2 4.2 0 0 1 5 0" />
    </svg>
  )
}

export function PortalIconIndustry({ size = 20, ...props }: PortalIconProps) {
  return (
    <svg {...baseProps(size, props)}>
      <path d="M3.5 20V9.5l5.5 3V9.5l5.5 3V5.5h6V20h-17Z" fill="currentColor" fillOpacity="0.12" />
      <path d="M3.5 20V9.5l5.5 3V9.5l5.5 3V5.5h6V20h-17Z" />
      <path d="M17 9.5h1.5M17 13h1.5M17 16.5h1.5" />
    </svg>
  )
}

export function PortalStraddleSealSvg() {
  return (
    <svg viewBox="0 0 52 104" className="cp-straddle-seal-svg" aria-hidden="true">
      <path
        d="M50 6 A46 46 0 0 0 50 98"
        fill="currentColor"
        fillOpacity="0.08"
        stroke="currentColor"
        strokeWidth="2.8"
      />
      <path
        d="M50 13 A39 39 0 0 0 50 91"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.05"
        strokeDasharray="3 2"
      />
      <polygon
        points="50,35 43.5,47 30.5,47.5 40.8,55.5 37,68.5 50,60"
        fill="currentColor"
        fillOpacity="0.85"
      />
    </svg>
  )
}

export function PortalHandwriteSvg() {
  return (
    <svg viewBox="0 0 152 50" className="cp-handwrite-svg" aria-hidden="true">
      <path
        d="M12 35 C24 13, 40 10, 36 27 C33 39, 52 19, 64 21 C74 23, 69 35, 82 31 C96 26, 108 14, 115 25 C119 33, 130 30, 142 26"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M20 42 C56 38, 98 37, 138 40"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.4"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </svg>
  )
}
