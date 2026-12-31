import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Outlet, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/contexts/AuthProvider";
import ProtectedRoute from "@/components/ProtectedRoute";
import { WorkspaceLayout } from "@/components/WorkspaceLayout";

const Index = lazy(() => import("./pages/Index"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Billing = lazy(() => import("./pages/Billing"));
const GenerateCertificates = lazy(() => import("./pages/GenerateCertificates"));
const TemplateBuilder = lazy(() => import("./pages/TemplateBuilder"));
const PrintDesk = lazy(() => import("./pages/PrintDesk"));
const PrintProof = lazy(() => import("./pages/PrintOrganizer").then((module) => ({ default: module.PrintProofPage })));
const PrintUpload = lazy(() => import("./pages/PrintOrganizer").then((module) => ({ default: module.PrintUploadPage })));
const Support = lazy(() => import("./pages/Support"));
const Receipt = lazy(() => import("./pages/Receipt"));
const RecipientCertificate = lazy(() => import("./pages/RecipientCertificate"));
const DownloadBatch = lazy(() => import("./pages/DownloadBatch"));
const StopEmails = lazy(() => import("./pages/StopEmails"));
const Verify = lazy(() => import("./pages/Verify"));
const Login = lazy(() => import("./pages/Login"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AuthProvider>
          <Suspense fallback={<div role="status" className="grid min-h-screen place-items-center text-sm text-muted-foreground">Loading…</div>}>
          <Routes>
            <Route path="/" element={<Index />} />
            <Route element={<ProtectedRoute><WorkspaceLayout><Outlet /></WorkspaceLayout></ProtectedRoute>}>
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/billing" element={<Billing />} />
              <Route path="/generate" element={<GenerateCertificates />} />
              <Route path="/print-desk/:id?" element={<PrintDesk />} />
              <Route path="/support" element={<Support />} />
            </Route>
            <Route path="/templates/new" element={<ProtectedRoute><TemplateBuilder /></ProtectedRoute>} />
            <Route path="/templates/:id/edit" element={<ProtectedRoute><TemplateBuilder /></ProtectedRoute>} />
            <Route path="/receipt/:id" element={<ProtectedRoute><Receipt /></ProtectedRoute>} />
            <Route path="/c/:token" element={<RecipientCertificate />} />
            <Route path="/emails/:token" element={<StopEmails />} />
            <Route path="/download/:token" element={<DownloadBatch />} />
            <Route path="/verify" element={<Verify />} />
            <Route path="/verify/:id" element={<Verify />} />
            <Route path="/print-proof/:token" element={<PrintProof />} />
            <Route path="/print-upload/:id/:token" element={<PrintUpload />} />
            <Route path="/login" element={<Login />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </AuthProvider>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
