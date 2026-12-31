import { Link } from "react-router-dom";

/** Shown where Free and Starter stop. The database refuses the data itself. */
export const GrowthNote = () => (
  <p className="text-sm text-muted-foreground">
    Opens, downloads, shares, link clicks and monthly reports come with the Growth plan. <Link to="/billing" className="font-semibold text-foreground underline">See packs</Link>
  </p>
);
