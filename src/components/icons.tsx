/** Minimal inline SVG icons (stroke style, no icon dependency). */
interface IconProps {
  size?: number;
}

function base(size: number) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
    focusable: false,
  };
}

export function GridIcon({ size = 18 }: IconProps) {
  return (<svg {...base(size)}><rect x="3" y="3" width="7" height="9" rx="1" /><rect x="14" y="3" width="7" height="5" rx="1" /><rect x="14" y="12" width="7" height="9" rx="1" /><rect x="3" y="16" width="7" height="5" rx="1" /></svg>);
}

export function ListIcon({ size = 18 }: IconProps) {
  return (<svg {...base(size)}><path d="M8 6h13M8 12h13M8 18h13" /><path d="M3.5 6h.01M3.5 12h.01M3.5 18h.01" /></svg>);
}

export function UserIcon({ size = 18 }: IconProps) {
  return (<svg {...base(size)}><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20c1.2-3.2 4-4.5 7.5-4.5s6.3 1.3 7.5 4.5" /></svg>);
}

export function CheckCircleIcon({ size = 18 }: IconProps) {
  return (<svg {...base(size)}><circle cx="12" cy="12" r="9" /><path d="m8.5 12.2 2.4 2.4 4.6-4.9" /></svg>);
}

export function DocumentIcon({ size = 18 }: IconProps) {
  return (<svg {...base(size)}><path d="M6 3.5h8l4 4v13H6z" /><path d="M14 3.5v4h4M9 12h6M9 16h6" /></svg>);
}

export function SunIcon({ size = 18 }: IconProps) {
  return (<svg {...base(size)}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>);
}

export function MoonIcon({ size = 18 }: IconProps) {
  return (<svg {...base(size)}><path d="M20 13.5A8 8 0 1 1 10.5 4a6.5 6.5 0 0 0 9.5 9.5Z" /></svg>);
}

export function SearchIcon({ size = 16 }: IconProps) {
  return (<svg {...base(size)}><circle cx="11" cy="11" r="7" /><path d="m20.5 20.5-4.8-4.8" /></svg>);
}

export function CopyIcon({ size = 14 }: IconProps) {
  return (<svg {...base(size)}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>);
}

export function AlertIcon({ size = 16 }: IconProps) {
  return (<svg {...base(size)}><path d="M12 3.5 2.8 20h18.4L12 3.5Z" /><path d="M12 10v4M12 17.2h.01" /></svg>);
}

export function LinkIcon({ size = 16 }: IconProps) {
  return (<svg {...base(size)}><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.5 1.5" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.5-1.5" /></svg>);
}

export function ChevronIcon({ size = 16, expanded = false }: IconProps & { expanded?: boolean }) {
  return (
    <svg {...base(size)} style={{ transform: expanded ? 'rotate(90deg)' : 'none', transition: 'transform 120ms ease' }}>
      <path d="m9 5 7 7-7 7" />
    </svg>
  );
}
