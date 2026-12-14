/**
 * Icons for the kinds of content in the workspace: used on Dockview tabs, the
 * workspace's top bar, the Project panel's structure tree and the elements of a report. Inline SVG (no asset files, so the
 * single-file build works on file://), drawn in `currentColor` on a 16×16 grid.
 */
import type { ReactNode, SVGProps } from "react";

export type ContentKind =
  | "plan"
  | "timeline"
  | "wbs"
  | "activityNetwork"
  | "products"
  | "productView"
  | "calendar"
  | "report"
  | "project"
  | "members"
  | "organization"
  | "approvals"
  | "heading"
  | "text"
  | "picture"
  | "index"
  | "pageBreak"
  | "headerFooter"
  | "noFrontPage";

type IconProps = Omit<SVGProps<SVGSVGElement>, "children"> & {
  /** Accessible name; without it the icon is decorative (aria-hidden). */
  title?: string;
};

function Svg({ title, children, className, ...rest }: IconProps & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className ? `pp-icon ${className}` : "pp-icon"}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
      {...rest}
    >
      {title && <title>{title}</title>}
      {children}
    </svg>
  );
}

/** Plan: Gantt bars on a time axis. */
export function PlanIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M2 2v12h12" />
      <rect x="4" y="3.5" width="5" height="2" rx="0.5" fill="currentColor" stroke="none" />
      <rect x="7" y="7" width="5" height="2" rx="0.5" fill="currentColor" stroke="none" />
      <rect x="9.5" y="10.5" width="4" height="2" rx="0.5" fill="currentColor" stroke="none" />
    </Svg>
  );
}

/** Timeline: an axis with a bar above and a milestone. */
export function TimelineIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M1.5 10h13" />
      <path d="M4 8.5v3M8 8.5v3M12 8.5v3" strokeWidth={1} />
      <rect x="3" y="3.5" width="6.5" height="2.5" rx="0.6" fill="currentColor" stroke="none" />
      <path d="M12.5 2.8l1.7 1.7-1.7 1.7-1.7-1.7z" fill="currentColor" strokeWidth={0.8} />
    </Svg>
  );
}

/** WBS: a breakdown tree (one box over three). */
export function WBSIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="5.5" y="1.5" width="5" height="3.5" rx="0.6" />
      <path d="M8 5v2.5M3 10V7.5h10V10M8 7.5V10" />
      <rect x="1" y="10" width="4" height="3.5" rx="0.6" />
      <rect x="6" y="10" width="4" height="3.5" rx="0.6" />
      <rect x="11" y="10" width="4" height="3.5" rx="0.6" />
    </Svg>
  );
}

/** Activity network: work packages joined by dependency arrows. */
export function ActivityNetworkIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="1" y="6.25" width="3.5" height="3.5" rx="0.6" />
      <rect x="11.5" y="1.5" width="3.5" height="3.5" rx="0.6" />
      <rect x="11.5" y="11" width="3.5" height="3.5" rx="0.6" />
      <path d="M4.5 7.2L10.5 3.6M4.5 8.8l6 3.6" />
      <path d="M9 2.9l1.6.6-.9 1.4M9 13.1l1.6-.6-.9-1.4" />
    </Svg>
  );
}

/** Products: a package (a box with its lid seam and tape). */
export function ProductsIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M8 1.5l6 3v7l-6 3-6-3v-7z" />
      <path d="M2 4.5l6 3 6-3M8 7.5v7" />
      <path d="M5 3l6 3" strokeWidth={1} />
    </Svg>
  );
}

/** Product view: a document sheet with a filter funnel (a saved selection of products). */
export function ProductViewIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M2.5 1.5h6l3 3v3" />
      <path d="M8.5 1.5v3h3" />
      <path d="M2.5 1.5v13h5" />
      <path d="M8.5 9h6l-2.4 2.8v2.7l-1.2-.7v-2z" fill="currentColor" strokeWidth={1} />
    </Svg>
  );
}

/** Calendar: a month sheet. */
export function CalendarIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="1.75" y="3" width="12.5" height="11" rx="1.2" />
      <path d="M1.75 6.5h12.5M5 1.5v3M11 1.5v3" />
      <path d="M4.5 9h1M7.5 9h1M10.5 9h1M4.5 11.5h1M7.5 11.5h1" strokeWidth={1.6} />
    </Svg>
  );
}

/** Report: a page with a chart. */
export function ReportIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3 1.5h6.5L13 5v9.5H3z" />
      <path d="M9.5 1.5V5H13" />
      <path d="M5.5 12.5V10M8 12.5V8M10.5 12.5V9.5" strokeWidth={1.6} />
    </Svg>
  );
}

/** Project: a folder. */
export function ProjectIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M1.5 4V13a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1H8L6.5 2.5h-4a1 1 0 0 0-1 1z" />
      <path d="M1.5 6.5h13" />
    </Svg>
  );
}

/** Members: two people. */
export function MembersIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="6" cy="5" r="2.5" />
      <path d="M1.5 14v-1a4 4 0 0 1 4-4h1a4 4 0 0 1 4 4v1" />
      <path d="M10.5 2.7a2.5 2.5 0 0 1 0 4.6M12 9.3a4 4 0 0 1 2.5 3.7v1" />
    </Svg>
  );
}

/** Organization: a person on top, joined to two below (an org chart). */
export function OrganizationIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="8" cy="3.2" r="1.7" />
      <path d="M5.3 7.6a2.7 2.7 0 0 1 5.4 0" />
      <path d="M8 8v1.6M3.5 11V9.6h9V11" />
      <circle cx="3.5" cy="12.8" r="1.5" />
      <circle cx="12.5" cy="12.8" r="1.5" />
    </Svg>
  );
}

/** Approvals: a check mark in a circle. */
export function ApprovalsIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="8" cy="8" r="6.25" />
      <path d="M5.2 8.2l2 2 3.6-4" strokeWidth={1.6} />
    </Svg>
  );
}

/** Heading: a large H. */
export function HeadingIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 2.5v11M12 2.5v11M4 8h8" strokeWidth={2} />
    </Svg>
  );
}

/** Text: lines of a paragraph. */
export function TextIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M2 3.5h12M2 6.5h12M2 9.5h12M2 12.5h7" />
    </Svg>
  );
}

/** Picture: a framed landscape. */
export function PictureIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="1.5" y="2.5" width="13" height="11" rx="1" />
      <circle cx="5.2" cy="6" r="1.1" fill="currentColor" stroke="none" />
      <path d="M2 12l3.5-3.5 2.5 2 3-3.5 3.5 4" />
    </Svg>
  );
}

/** Index: headings with their page numbers. */
export function IndexIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M2 3.5h7M4 6.5h5M4 9.5h5M2 12.5h7" />
      <path d="M13 3.5h1M13 6.5h1M13 9.5h1M13 12.5h1" strokeWidth={1.8} />
    </Svg>
  );
}

/** Page break: the end of one page and the start of the next. */
export function PageBreakIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3.5 1.5v4h9v-4M3.5 14.5v-4h9v4" />
      <path d="M1 8h2.5M6.75 8h2.5M12.5 8H15" />
    </Svg>
  );
}

/** Header and footer: a page with its top and bottom filled. */
export function HeaderFooterIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="1.5" width="10" height="13" rx="0.8" />
      <path d="M5 4h6M5 12h6" strokeWidth={1.8} />
    </Svg>
  );
}

/** No front page: a dashed page in front of another one. */
export function NoFrontPageIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6 4.5h7.5v10H6z" />
      <path d="M2.5 11.5v-10H10" strokeDasharray="1.6 2" />
    </Svg>
  );
}

const ICONS: Record<ContentKind, (p: IconProps) => ReactNode> = {
  plan: PlanIcon,
  timeline: TimelineIcon,
  wbs: WBSIcon,
  activityNetwork: ActivityNetworkIcon,
  products: ProductsIcon,
  productView: ProductViewIcon,
  calendar: CalendarIcon,
  report: ReportIcon,
  project: ProjectIcon,
  members: MembersIcon,
  organization: OrganizationIcon,
  approvals: ApprovalsIcon,
  heading: HeadingIcon,
  text: TextIcon,
  picture: PictureIcon,
  index: IndexIcon,
  pageBreak: PageBreakIcon,
  headerFooter: HeaderFooterIcon,
  noFrontPage: NoFrontPageIcon,
};

/** The icon of a kind of content. */
export function ContentIcon({ kind, className, ...rest }: IconProps & { kind: ContentKind }) {
  const Icon = ICONS[kind];
  return (
    <Icon {...rest} className={className ? `pp-icon-${kind} ${className}` : `pp-icon-${kind}`} />
  );
}
