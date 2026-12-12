
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Routes, Route } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { DataProvider } from "@/contexts/providers/DataContextProvider";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import Index from "./pages/Index";
import Login from "./pages/Login";
import LAM from "./pages/LAM";
import Fersuaz from "./pages/Fersuaz";
import Taapharmaceutica from "./pages/Taapharmaceutica";
import InnovacionQuimica from "./pages/InnovacionQuimica";
import KrishparCare from "./pages/KrishparCare";
import DemoLaboratorio from "./pages/DemoLaboratorio";
import NotFound from "./pages/NotFound";
import ControlBultos from "./pages/ControlBultos";
import CargarCamiones from "./pages/CargarCamiones";
import ControlConduces from "./pages/ControlConduces";
import Clientes from "./pages/Clientes";
import Usuarios from "./pages/Usuarios";
import Entregas from "./pages/Entregas";
import CrearConduces from "./pages/CrearConduces";
import ChoferesDashboard from "./pages/ChoferesDashboard";
import AdminConfiguracion from "./pages/AdminConfiguracion";
import Monitoreo from "./pages/Monitoreo";

const queryClient = new QueryClient();

const App = () => (
  <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} storageKey="royal_theme">
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <DataProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <ErrorBoundary>
              <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/" element={<Index />} />
              <Route path="/lam" element={<LAM />} />
              <Route path="/fersuaz" element={<Fersuaz />} />
              <Route path="/taapharmaceutica" element={<Taapharmaceutica />} />
              <Route path="/innovacion-quimica" element={<InnovacionQuimica />} />
              <Route path="/krishpar" element={<KrishparCare />} />
              <Route path="/krishpar-care" element={<KrishparCare />} />
              <Route path="/krishpar-care-dominicana" element={<KrishparCare />} />
              <Route path="/demo-laboratorio" element={<DemoLaboratorio />} />
              <Route path="/demolab" element={<DemoLaboratorio />} />
              <Route path="/entregas" element={<Entregas />} />
              <Route path="/control-bultos" element={<ControlBultos />} />
              <Route path="/cargar-camiones" element={<CargarCamiones />} />
              <Route path="/control-conduces" element={<ControlConduces />} />
              <Route path="/clientes" element={<Clientes />} />
              <Route path="/usuarios" element={<Usuarios />} />
              <Route path="/choferes-dashboard" element={<ChoferesDashboard />} />
              <Route path="/admin-config" element={<AdminConfiguracion />} />
              <Route path="/crear-conduces" element={<CrearConduces />} />
              <Route path="/monitoreo" element={<Monitoreo />} />
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
              </Routes>
            </ErrorBoundary>
          </TooltipProvider>
        </DataProvider>
      </AuthProvider>
    </QueryClientProvider>
  </ThemeProvider>
);

export default App;
