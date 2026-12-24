import type { ReactNode } from 'react';
import type { ToolId } from '../state/tools';

const Svg = ({ children, dash }: { children: ReactNode; dash?: boolean }) => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeDasharray={dash ? '3 2' : undefined}
    aria-hidden="true"
  >
    {children}
  </svg>
);

export const TOOL_ICONS: Record<ToolId, ReactNode> = {
  valitse: <Svg><path d="M5 3l14 8-6 2-2 6z" /></Svg>,
  lahto: <Svg><path d="M12 4l9 16H3z" /></Svg>,
  lahtopaikka: <Svg><path d="M4 5h8M8 5v15" strokeDasharray="3 2" /><path d="M14 20l4-7 4 7z" /></Svg>,
  rasti: <Svg><circle cx="12" cy="12" r="8" /></Svg>,
  kohde: <Svg><path d="M12 21c4-5 6-8 6-11a6 6 0 0 0-12 0c0 3 2 6 6 11z" /><circle cx="12" cy="10" r="2" /></Svg>,
  maali: <Svg><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /></Svg>,
  hajonta: (
    <Svg>
      <circle cx="5" cy="12" r="2.5" />
      <circle cx="19" cy="12" r="2.5" />
      <path d="M7 11l4-5 6 5M7 13l4 5 6-5" />
    </Svg>
  ),
  reitti: <Svg><path d="M4 19c3-1 4-6 8-7s5-6 8-8" /><circle cx="4" cy="19" r="1.5" /><circle cx="20" cy="4" r="1.5" /></Svg>,
  gpx: <Svg><path d="M4 18l4-6 4 3 4-7 4 4" /><path d="M3 21h18" /></Svg>,
  teksti: <Svg><path d="M5 6V4h14v2M12 4v16M9 20h6" /></Svg>,
  nuoli: <Svg><path d="M5 19L19 5M10 5h9v9" /></Svg>,
  korostus: <Svg><path d="M4 16c2-7 6-9 9-6s5 3 7-3" /></Svg>,
};

export const MapIcon = () => (
  <Svg>
    <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z" />
    <path d="M9 4v14M15 6v14" />
  </Svg>
);

export const SmallIcon = ({ children }: { children: ReactNode }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export const Logo = () => (
  <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
    <circle cx="15" cy="15" r="14" fill="#F63A64" />
    <polygon points="15,7 23,21 7,21" fill="none" stroke="#FFFFFF" strokeWidth="2.4" strokeLinejoin="round" />
  </svg>
);

export const EyeOpen = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#F5EFF1" strokeWidth="2" aria-hidden="true">
    <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
export const EyeClosed = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7D6F74" strokeWidth="2" aria-hidden="true">
    <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.6 6.6C3.8 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 5.4-1.6" />
  </svg>
);
