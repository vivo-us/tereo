import { NavLink } from "react-router";
import "./styles.css";

export interface SubNavItem {
  label: string;
  /** Relative to the route that renders the nav; "." is that route itself. */
  to: string;
}

interface SubNavProps {
  /** Names the landmark for screen readers. */
  label: string;
  items: SubNavItem[];
}

/** The sub-routes of a page, as a row of links under its header. */
export const SubNav = ({ label, items }: SubNavProps) => (
  <nav aria-label={label} className="t-sub-nav">
    {items.map(({ label, to }) => (
      <NavLink key={to} to={to} end={to === "."} className="t-sub-nav-link">
        {label}
      </NavLink>
    ))}
  </nav>
);
