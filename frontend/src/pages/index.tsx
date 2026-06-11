import React from 'react';
import Topbar from '../components/Topbar';
import DropZone from '../components/DropZone';
import SplitPanel from '../components/SplitPanel';
import ExportPanel from '../components/ExportPanel';
import PreviewPanel from '../components/PreviewPanel';
import StatusBar from '../components/StatusBar';
import ToastContainer from '../components/ToastContainer';
import { useAppStore } from '../store/appStore';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';

export default function Home() {
  const docInfo = useAppStore((s) => s.document);
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);

  return (
    <div className="app-layout">
      <Topbar />
      <div className={`app-main${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
        {/* Sidebar */}
        <div className={`app-sidebar${sidebarCollapsed ? ' collapsed' : ''}`}>
          <div style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {!docInfo ? (
              <DropZone />
            ) : (
              <>
                <FileInfoCard docInfo={docInfo} />
                <div className="neo-card">
                  <div className="neo-card-content">
                    <SplitPanel />
                  </div>
                </div>
                <div className="neo-card">
                  <div className="neo-card-content">
                    <ExportPanel />
                  </div>
                </div>
                <NewDocumentButton />
              </>
            )}
          </div>
        </div>

        {/* Sidebar Toggle */}
        <button
          className="sidebar-toggle"
          onClick={toggleSidebar}
        >
          {sidebarCollapsed ? <PanelLeftOpen size={14} /> : <PanelLeftClose size={14} />}
        </button>

        {/* Main Content */}
        <div className="app-content">
          <div className="app-content-main">
            <PreviewPanel />
          </div>
        </div>
      </div>
      <StatusBar />
      <ToastContainer />
    </div>
  );
}

function FileInfoCard({ docInfo }: { docInfo: { fileName: string; type: string; fileSize: string } }) {
  return (
    <div className="neo-card with-accent">
      <div className="neo-card-accent" />
      <div className="neo-card-content">
        <div className="neo-caption" style={{ marginBottom: '8px' }}>LOADED DOCUMENT</div>
        <div style={{ fontWeight: 700, textTransform: 'uppercase', fontSize: '13px', wordBreak: 'break-all' }}>
          {docInfo.fileName}
        </div>
        <div style={{ display: 'flex', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
          <span className="neo-badge primary" style={{ color: '#111111', fontSize: '10px' }}>
            {docInfo.type.toUpperCase()}
          </span>
          <span className="neo-badge muted" style={{ fontSize: '10px' }}>
            {docInfo.fileSize}
          </span>
        </div>
      </div>
    </div>
  );
}

function NewDocumentButton() {
  const resetDocument = useAppStore((s) => s.resetDocument);

  return (
    <button className="neo-button full-width" onClick={resetDocument}>
      NEW DOCUMENT
    </button>
  );
}