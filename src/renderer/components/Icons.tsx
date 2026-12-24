import React from 'react';

/**
 * v2.6 统一矢量图标集：零依赖、纯内联 SVG。
 * 统一 16px / strokeWidth 1.75 / currentColor / fill="none"，彻底替代跨平台 Emoji 图标。
 */
export interface IconProps extends React.SVGProps<SVGSVGElement> {
  size?: number;
}

const Svg: React.FC<IconProps> = ({ size = 16, children, style, ...rest }) => (
  <svg
    {...rest}
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.75}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ flexShrink: 0, verticalAlign: 'middle', ...style }}
  >
    {children}
  </svg>
);

export const Convert: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M7 7h11l-3-3" />
    <path d="M17 17H6l3 3" />
    <path d="M4 12a8 8 0 0 1 2.3-5.7" />
    <path d="M20 12a8 8 0 0 1-2.3 5.7" />
  </Svg>
);

export const Toolbox: React.FC<IconProps> = props => (
  <Svg {...props}>
    <rect x="3" y="7" width="18" height="13" rx="2" />
    <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <path d="M3 12h18" />
    <path d="M10 12v2h4v-2" />
  </Svg>
);

export const History: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M3 12a9 9 0 1 0 2.6-6.4L3 8" />
    <path d="M3 3v5h5" />
    <path d="M12 7v5l3.5 2" />
  </Svg>
);

export const Zap: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
  </Svg>
);

export const Settings: React.FC<IconProps> = props => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
  </Svg>
);

export const Sun: React.FC<IconProps> = props => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Svg>
);

export const Moon: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
  </Svg>
);

export const Help: React.FC<IconProps> = props => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.8-2.5 2.2-2.5 4" />
    <path d="M12 17h.01" />
  </Svg>
);

export const Shield: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
    <path d="m9 12 2 2 4-4" />
  </Svg>
);

export const Trash: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" />
    <path d="M10 11v5M14 11v5" />
  </Svg>
);

export const Plus: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M12 5v14M5 12h14" />
  </Svg>
);

export const Folder: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
  </Svg>
);

export const FolderOpen: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1" />
    <path d="M3 9h18l-2 10H5L3 9Z" />
  </Svg>
);

export const File: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z" />
    <path d="M14 2v6h6" />
    <path d="M8 13h8M8 17h6" />
  </Svg>
);

export const Search: React.FC<IconProps> = props => (
  <Svg {...props}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </Svg>
);

export const PanelLeft: React.FC<IconProps> = props => (
  <Svg {...props}>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M9 4v16" />
  </Svg>
);

export const Check: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="m5 12 4.5 4.5L19 7" />
  </Svg>
);

export const X: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M18 6 6 18M6 6l12 12" />
  </Svg>
);

export const ChevronRight: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="m9 6 6 6-6 6" />
  </Svg>
);

export const ChevronDown: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="m6 9 6 6 6-6" />
  </Svg>
);

export const Upload: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M12 16V4M7 9l5-5 5 5" />
    <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
  </Svg>
);

export const Download: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M12 4v12M7 11l5 5 5-5" />
    <path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
  </Svg>
);

export const Eye: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" />
    <circle cx="12" cy="12" r="2.5" />
  </Svg>
);

export const ExternalLink: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M14 4h6v6M20 4l-9 9" />
    <path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
  </Svg>
);

export const Alert: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M10.3 3.9 2.5 17.5A2 2 0 0 0 4.2 20.5h15.6a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
    <path d="M12 9v4M12 17h.01" />
  </Svg>
);

export const Refresh: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7L20 14" />
    <path d="M20 4v7h-7" />
  </Svg>
);

export const Clock: React.FC<IconProps> = props => (
  <Svg {...props}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);

export const Pen: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </Svg>
);

export const ArrowRight: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M4 12h16M14 6l6 6-6 6" />
  </Svg>
);

/* ========== v2.7 文档工具 / 差异对比 / 拆合 / 校对图标 ========== */

export const DocTools: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z" />
    <path d="M14 2v6h6M8 13h8M8 17h5" />
  </Svg>
);

export const Diff: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M12 3v18" />
    <path d="M5 7h4M7 5v4M5 17h4" />
    <path d="M15 7h4M15 15h4M15 19h4" />
  </Svg>
);

export const Split: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M4 12h5M15 5h5v4M15 19h5v-4" />
    <path d="M9 12 15 7M9 12l6 5" />
  </Svg>
);

export const Hash: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M5 9h14M5 15h14M10 3 8 21M16 3l-2 18" />
  </Svg>
);

export const Sparkles: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="m12 3 1.8 4.2L18 9l-4.2 1.8L12 15l-1.8-4.2L6 9l4.2-1.8L12 3Z" />
    <path d="M19 16l.7 1.6L21.5 18l-1.8.7L19 20.5l-.7-1.8-1.8-.7 1.8-.7L19 16Z" />
  </Svg>
);

export const ChevronUp: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="m6 15 6-6 6 6" />
  </Svg>
);

export const ArrowUp: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M12 20V4M6 10l6-6 6 6" />
  </Svg>
);

export const ArrowDown: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M12 4v16M6 14l6 6 6-6" />
  </Svg>
);

export const Copy: React.FC<IconProps> = props => (
  <Svg {...props}>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
  </Svg>
);

export const Archive: React.FC<IconProps> = props => (
  <Svg {...props}>
    <rect x="3" y="4" width="18" height="4" rx="1" />
    <path d="M5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8" />
    <path d="M10 12h4" />
  </Svg>
);

export const Star: React.FC<IconProps & { filled?: boolean }> = ({ filled, ...props }) => (
  <Svg {...props}>
    <path d="m12 3 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9L12 3Z"
      fill={filled ? 'currentColor' : 'none'} />
  </Svg>
);

export const Tag: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M20.5 12.5 12 21a2 2 0 0 1-2.8 0L3 14.8V4a1 1 0 0 1 1-1h10.8l5.7 5.7a2 2 0 0 1 0 2.8Z" />
    <circle cx="7.5" cy="7.5" r="1.2" />
  </Svg>
);

export const Note: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M5 3h9l5 5v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
    <path d="M14 3v5h5M8 13h8M8 17h5" />
  </Svg>
);

export const Link: React.FC<IconProps> = props => (
  <Svg {...props}>
    <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
    <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
  </Svg>
);

export const Clipboard: React.FC<IconProps> = props => (
  <Svg {...props}>
    <rect x="5" y="4" width="14" height="17" rx="2" />
    <path d="M9 4V3a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" />
    <path d="M9 11h6M9 15h4" />
  </Svg>
);
