import React from 'react';
import { ShellLayout } from './components/ShellLayout';
import { NetPulseProvider, useNetPulse } from './context/NetPulseContext';
import { AiDiagnosticsPage } from './pages/AiDiagnosticsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AppTrafficPage } from './pages/AppTrafficPage';
import { DevicesPage } from './pages/DevicesPage';
import { EngineConnectionPage } from './pages/EngineConnectionPage';
import { GamingPage } from './pages/GamingPage';
import { LiveNetworkPage } from './pages/LiveNetworkPage';
import { LogsPage } from './pages/LogsPage';
import { MobilePairingPage } from './pages/MobilePairingPage';
import { OptimizationPage } from './pages/OptimizationPage';
import { OverviewPage } from './pages/OverviewPage';
import { RecoveryPage } from './pages/RecoveryPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { StreamingPage } from './pages/StreamingPage';
import { WifiRadarPage } from './pages/WifiRadarPage';

const PageRouter: React.FC = () => {
  const { activePage } = useNetPulse();

  switch (activePage) {
    case 'overview':
      return <OverviewPage />;
    case 'live_network':
      return <LiveNetworkPage />;
    case 'ai_diagnostics':
      return <AiDiagnosticsPage />;
    case 'optimization':
      return <OptimizationPage />;
    case 'gaming':
      return <GamingPage />;
    case 'streaming':
      return <StreamingPage />;
    case 'wifi_radar':
      return <WifiRadarPage />;
    case 'devices':
      return <DevicesPage />;
    case 'app_traffic':
      return <AppTrafficPage />;
    case 'recovery':
      return <RecoveryPage />;
    case 'analytics':
      return <AnalyticsPage />;
    case 'reports':
      return <ReportsPage />;
    case 'mobile_pairing':
      return <MobilePairingPage />;
    case 'engine_connection':
      return <EngineConnectionPage />;
    case 'settings':
      return <SettingsPage />;
    case 'logs':
      return <LogsPage />;
    default:
      return <OverviewPage />;
  }
};

export default function App() {
  return (
    <NetPulseProvider>
      <ShellLayout>
        <PageRouter />
      </ShellLayout>
    </NetPulseProvider>
  );
}
