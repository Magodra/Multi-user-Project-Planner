/**
 * The top bar of the Projects and Users pages and the workspace: page tabs
 * (with the open project in a workspace), profile button and Sign out.
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { PublicUser } from "@planning/shared";
import { useAuth } from "../auth/AuthContext";
import { ProfileButton } from "./ProfileButton";

const PAGES = [
  { id: "projects", label: "Projects", path: "/" },
  { id: "users", label: "Users", path: "/users" },
] as const;
type PageId = (typeof PAGES)[number]["id"];

/** Links to the pages; the current page is highlighted and is the page's heading. */
function PageTabs({
  current,
  showUsers,
  projectName,
}: {
  current: PageId | "project";
  /** Only system and project administrators can manage users. */
  showUsers: boolean;
  /** The open project, shown as the last and current tab (workspace). */
  projectName?: string;
}) {
  return (
    <nav className="pp-page-tabs" aria-label="Pages">
      {PAGES.filter((p) => p.id === current || p.id !== "users" || showUsers).map((p) =>
        p.id === current ? (
          <h1 key={p.id} aria-current="page">
            {p.label}
          </h1>
        ) : (
          <Link key={p.id} to={p.path}>
            {p.label}
          </Link>
        ),
      )}
      {projectName !== undefined && (
        <h1 className="pp-project-name" aria-current="page" title={projectName}>
          {projectName}
        </h1>
      )}
    </nav>
  );
}

interface HeaderProps {
  current: PageId | "project";
  showUsers: boolean;
  projectName?: string;
  onProfileSaved?(user: PublicUser): void;
  /** Between the tabs and the user, centred (the workspace's menus). */
  children?: ReactNode;
}

/** The top bar, the same on every page: tabs on the left, the user and Sign out on the right. */
export function PageHeader({ onProfileSaved, children, ...tabs }: HeaderProps) {
  const { signOut } = useAuth();
  return (
    <header className="pp-topbar">
      <PageTabs {...tabs} />
      {children}
      <div className="pp-topbar-user">
        <ProfileButton onSaved={onProfileSaved} />
        <button type="button" onClick={() => void signOut()}>
          Sign out
        </button>
      </div>
    </header>
  );
}

/** A page below the top bar (Projects, Users). Only the content scrolls, as in the workspace. */
export function Page({
  className = "",
  children,
  ...header
}: Omit<HeaderProps, "current"> & { current: PageId; className?: string }) {
  return (
    <div className="pp-page-layout">
      <PageHeader {...header} />
      <div className="pp-page-scroll">
        <main className={`pp-page ${className}`}>{children}</main>
      </div>
    </div>
  );
}
