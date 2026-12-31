import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, NavLink, useLocation } from "react-router-dom";
import { Cable, ChartColumn, Coins, FileBadge, FolderArchive, LayoutGrid, LifeBuoy, LogOut, Mail, Megaphone, Menu, PanelsTopLeft, Plus, Printer, ScanLine, Users, type LucideIcon } from "lucide-react";
import { Brand } from "@/components/Brand";
import { PolicyNotice } from "@/components/PolicyNotice";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { useFeatures, type Feature } from "@/lib/features";
import { cn } from "@/lib/utils";

/** A section with features shows once any of them is switched on. */
const workspaceSections: { id: string; label: string; icon: LucideIcon; features?: Feature[] }[] = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "templates", label: "Templates", icon: PanelsTopLeft },
  { id: "certificates", label: "Certificates", icon: FileBadge },
  { id: "batches", label: "Batches", icon: FolderArchive },
  { id: "reports", label: "Reports", icon: ChartColumn },
  { id: "offers", label: "Offers", icon: Megaphone, features: ["scan_offers"] },
  { id: "enquiries", label: "Enquiries", icon: Users, features: ["scan_offers", "end_date_reminders"] },
  { id: "emails", label: "Emails", icon: Mail, features: ["email_automations", "email_senders", "end_date_reminders", "alerts", "scan_offers"] },
  { id: "connections", label: "Connections", icon: Cable, features: ["connections"] },
];

export function WorkspaceLayout({ children }: { children: ReactNode }) {
  const { user, signOut } = useAuth();
  const location = useLocation();
  const features = useFeatures();
  const [menuOpen, setMenuOpen] = useState(false);
  const section = new URLSearchParams(location.search).get("view") || "overview";
  const itemStyle = "flex min-h-10 items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted hover:text-foreground";
  const activeStyle = "bg-secondary text-primary hover:bg-secondary hover:text-primary";

  const { data: isSupport } = useQuery({
    queryKey: ["support-access"],
    staleTime: Infinity,
    queryFn: async () => (await supabase.rpc("am_i_support")).data ?? false,
  });

  useEffect(() => setMenuOpen(false), [location]);

  const navigation = (
    <>
      <Button asChild className="mt-8 w-full justify-start"><Link to="/generate" onClick={() => setMenuOpen(false)}><Plus /> Create certificate</Link></Button>
      <nav aria-label="Workspace" className="mt-6 space-y-1">
        <NavLink to="/print-desk" className={({ isActive }) => cn(itemStyle, isActive && activeStyle)}><Printer className="size-4" /> Print Desk</NavLink>
        {workspaceSections.filter((item) => item.features?.some((name) => features[name]) ?? true).map(({ id, label, icon: Icon }) => {
          const active = location.pathname === "/dashboard" && section === id;
          return (
            <Link key={id} to={id === "overview" ? "/dashboard" : `/dashboard?view=${id}`}
              aria-current={active ? "page" : undefined} onClick={() => setMenuOpen(false)}
              className={cn(itemStyle, active && activeStyle)}>
              <Icon className="size-4" aria-hidden="true" /> {label}
            </Link>
          );
        })}
      </nav>
      <nav aria-label="Account" className="mt-5 space-y-1 border-t pt-4">
        <NavLink to="/billing" className={({ isActive }) => cn(itemStyle, isActive && activeStyle)}><Coins className="size-4" /> Credits</NavLink>
        {isSupport && <NavLink to="/support" className={({ isActive }) => cn(itemStyle, isActive && activeStyle)}><LifeBuoy className="size-4" /> Support</NavLink>}
        <Link to="/verify" className={itemStyle}><ScanLine className="size-4" /> Verify certificate</Link>
      </nav>
      <div className="mt-auto border-t pt-4">
        <p title={user?.email} className="truncate px-3 text-xs text-muted-foreground">{user?.email}</p>
        <button type="button" onClick={() => void signOut()} className={cn(itemStyle, "mt-1 w-full")}><LogOut className="size-4" /> Sign out</button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] xl:grid-cols-[14.5rem_minmax(0,1fr)]">
      <a href="#workspace-content" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-lg focus:bg-card focus:p-3">Skip to content</a>
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r bg-card px-4 py-6 lg:flex xl:px-5">
        <Brand />
        {navigation}
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-2 border-b bg-card px-4 lg:hidden">
          <Brand />
          <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
            <SheetTrigger asChild><Button size="icon" variant="outline" aria-label="Open workspace menu"><Menu /></Button></SheetTrigger>
            <SheetContent side="left" aria-describedby={undefined} className="flex h-dvh flex-col gap-0 overflow-y-auto bg-card p-5 lg:hidden">
              <SheetTitle className="pr-6">Workspace</SheetTitle>
              {navigation}
            </SheetContent>
          </Sheet>
        </header>
        <PolicyNotice />
        <main id="workspace-content" tabIndex={-1} className="outline-none">
          {children}
        </main>
      </div>
    </div>
  );
}
