import { Link } from "react-router-dom";
import { useFeatures } from "@/lib/features";

/** Shown where Free and Starter stop. The database refuses the rest itself. It promises only what is switched on. */
export function GrowthNote() {
  const { scan_offers } = useFeatures();
  return (
    <p className="text-sm text-muted-foreground">
      Issued, scans and shares are complete on every plan. Growth adds opens and downloads, the numbers for each course, the people who share most{scan_offers ? ", enquiries and admissions from your own offers," : ""} and a monthly report. <Link to="/billing" className="font-semibold text-foreground underline">See packs</Link>
    </p>
  );
}
