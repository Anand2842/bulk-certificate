import { BadgeCheck } from "lucide-react";
import { Link } from "react-router-dom";

export function Brand() {
  return (
    <Link to="/" className="inline-flex w-fit items-center gap-2.5 rounded-md text-xl font-extrabold tracking-tight">
      <span className="grid size-9 shrink-0 place-items-center rounded-[11px] bg-primary text-primary-foreground">
        <BadgeCheck className="size-5" aria-hidden="true" />
      </span>
      CertifyPro
    </Link>
  );
}
