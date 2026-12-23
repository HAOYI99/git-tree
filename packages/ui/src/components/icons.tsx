// SPDX-License-Identifier: MIT
import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };
function icon(path: string) {
  return function Icon({ size = 24, strokeWidth = 1.6, ...props }: IconProps) {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...props}
      >
        <path d={path} />
      </svg>
    );
  };
}

export const Trees = icon("M8 3 2 13h4l-3 5h10l-3-5h4L8 3ZM8 18v4M17 7l5 8h-3l3 5h-7M17 20v2");
export const GitBranch = icon(
  "M6 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 8v8M18 8v1c0 5-12 2-12 7",
);
export const GitFork = icon(
  "M5 6a2 2 0 1 0 0-.1M19 6a2 2 0 1 0 0-.1M12 20a2 2 0 1 0 0-.1M5 8v2q0 3 7 3t7-3V8M12 13v5",
);
export const GitMerge = icon(
  "M6 6a2 2 0 1 0 0-.1M6 20a2 2 0 1 0 0-.1M18 17a2 2 0 1 0 0-.1M6 8v10M6 10c6 0 5 7 10 7",
);
export const GitCommitHorizontal = icon("M2 12h6m8 0h6M16 12a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z");
export const FolderGit2 = icon("M3 19V5h6l3 3h9v11H3ZM9 12v4m0-4 6 4m0-4v4");
export const ChevronDown = icon("m7 9 5 5 5-5");
export const ChevronRight = icon("m9 6 6 6-6 6");
export const X = icon("m6 6 12 12M6 18 18 6");
export const Check = icon("m5 12 5 5L20 6");
export const Plus = icon("M5 12h14M12 5v14");
export const Minus = icon("M5 12h14");
export const Search = icon("M16 10a6 6 0 1 0-12 0 6 6 0 0 0 12 0ZM15 15l6 6");
export const Copy = icon("M9 8h11v13H9V8ZM15 8V3H4v13h5");
export const Expand = icon("M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5");
export const RotateCcw = icon("M5 10a8 8 0 1 1 1 9M5 4v6h6");
export const RefreshCw = icon(
  "M5 10a8 8 0 0 1 14-4l2 3M21 4v5h-5M19 14a8 8 0 0 1-14 4l-2-3M3 20v-5h5",
);
export const ArrowUpRight = icon("M6 18 18 6M7 6h11v11");
export const ArrowDownLeft = icon("M18 6 6 18M6 7v11h11");
export const CircleHelp = icon(
  "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM9 8c0-4 7-3 6 1-.5 2-3 2-3 5M12 18v.1",
);
export const Command = icon(
  "M8 8h8v8H8V8ZM8 8H5a3 3 0 1 1 3-3v3Zm8 0V5a3 3 0 1 1 3 3h-3Zm0 8h3a3 3 0 1 1-3 3v-3Zm-8 0v3a3 3 0 1 1-3-3h3Z",
);
export const Globe2 = icon(
  "M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM2 12h20M12 2c-7 6-7 14 0 20 7-6 7-14 0-20Z",
);
export const Layers3 = icon("m2 8 10-5 10 5-10 5L2 8Zm0 5 10 5 10-5M2 18l10 5 10-5");
export const LoaderCircle = icon("M12 3a9 9 0 1 1-8 5");
export const Loader2 = LoaderCircle;
export const Network = icon(
  "M12 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM5 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM12 10v3M5 15v-2h14v2",
);
export const PanelLeftClose = icon("M3 4h18v16H3V4Zm5 0v16m9-12-4 4 4 4");
export const PanelLeftOpen = icon("M3 4h18v16H3V4Zm5 0v16m5-12 4 4-4 4");
export const SlidersHorizontal = icon("M3 7h5m5 0h8M3 17h10m5 0h3M8 4h5v6H8V4Zm5 10h5v6h-5v-6Z");
export const Sparkles = icon(
  "m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3ZM20 2v4m-2-2h4M3 19v4m-2-2h4",
);
export const Tag = icon("M3 3h8l10 10-8 8L3 11V3Zm4 4h.1");
export const CheckSquare = icon("M10 4H3v17h17v-8M7 11l5 5L22 4");
export const Settings = icon(
  "M9 3h6v4l3-1 3 5-3 2 1 3-5 3-2-3-3 1-3-5 3-2V3ZM15 12a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z",
);
export const CircleCheck = icon("M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM7 12l4 4 7-8");
export const Info = icon("M22 12a10 10 0 1 0-20 0 10 10 0 0 0 20 0ZM12 10v7m0-11v.1");
export const OctagonX = icon("M8 2h8l6 6v8l-6 6H8l-6-6V8l6-6Zm0 6 8 8m-8 0 8-8");
export const TriangleAlert = icon("M12 2 1 22h22L12 2Zm0 7v6m0 4v.1");
