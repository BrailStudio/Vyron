import { AppProvider, useApp } from './state/AppState'
import { Sidebar } from './components/Sidebar'
import { Toasts } from './components/ui'
import { logo } from './brand'
import { APP_TAGLINE } from '@shared/defaults'
import { HomePage } from './pages/Home'
import { VmsPage } from './pages/Vms'
import { CreateVmPage } from './pages/CreateVm'
import { SnapshotsPage } from './pages/Snapshots'
import { SandboxPage } from './pages/Sandbox'
import { ActivityPage } from './pages/Activity'
import { SettingsPage } from './pages/Settings'
import { HelpPage } from './pages/Help'
import { VmDetail } from './components/VmDetail'

function Splash(): JSX.Element {
  return (
    <div className="splash">
      <img src={logo} alt="VYRON logo" className="splash-logo" draggable={false} />
      <div className="splash-name">VYRON</div>
      <div className="splash-tag">{APP_TAGLINE}</div>
      <div className="splash-loader" aria-label="Loading VYRON" role="status" />
    </div>
  )
}

function Shell(): JSX.Element {
  const { ready, page, selectedVmId } = useApp()
  if (!ready) return <Splash />
  return (
    <div className="app">
      <Sidebar />
      <main className="main" id="main-content">
        <div className="content" key={page}>
          {page === 'home' && <HomePage />}
          {page === 'vms' && <VmsPage />}
          {page === 'create' && <CreateVmPage />}
          {page === 'snapshots' && <SnapshotsPage />}
          {page === 'sandbox' && <SandboxPage />}
          {page === 'activity' && <ActivityPage />}
          {page === 'settings' && <SettingsPage />}
          {page === 'help' && <HelpPage />}
        </div>
      </main>
      {selectedVmId ? <VmDetail key={selectedVmId} vmId={selectedVmId} /> : null}
      <Toasts />
    </div>
  )
}

export default function App(): JSX.Element {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  )
}
