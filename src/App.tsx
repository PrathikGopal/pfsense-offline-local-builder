import { useEffect, useMemo, useState } from 'react';
import { Code2, Container, Download, Terminal } from 'lucide-react';
import { ArtifactViewer } from './components/ArtifactViewer';
import { ArtifactsView } from './components/ArtifactsView';
import { ConfigPanel } from './components/ConfigPanel';
import { DockerBuildView } from './components/DockerBuildView';
import { GuideView } from './components/GuideView';
import { Header, type WorkspaceTab } from './components/Header';
import { PipelineDiagram } from './components/PipelineDiagram';
import { PresetsView } from './components/PresetsView';
import { SummaryStrip } from './components/SummaryStrip';
import { TerminalSimulator } from './components/TerminalSimulator';
import { DEFAULT_CONFIG } from './data/catalog';
import type { ArtifactId, BuildConfig, BuildPreset } from './types/builder';
import { downloadTextFile } from './utils/download';
import {
  generateAllArtifacts,
  generateBuildScript,
  generateBundleScript,
  generateCliPreview,
  getConsoleSummary,
} from './utils/generator';
import {
  getAllPresets,
  loadLastConfig,
  loadUserPresets,
  saveLastConfig,
  saveUserPresets,
} from './utils/storage';
import { estimateMediaSize, validateConfig } from './utils/validation';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('docker');
  const [builderView, setBuilderView] = useState<'terminal' | 'code'>('terminal');
  const [config, setConfig] = useState<BuildConfig>(() => loadLastConfig());
  const [configXmlContent, setConfigXmlContent] = useState<string>('');
  const [configXmlName, setConfigXmlName] = useState<string>('');
  const [activeArtifactId, setActiveArtifactId] = useState<ArtifactId>('build-offline-pfsense.sh');
  const [userPresets, setUserPresets] = useState<BuildPreset[]>(() => loadUserPresets());
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    saveLastConfig(config);
  }, [config]);

  useEffect(() => {
    saveUserPresets(userPresets);
  }, [userPresets]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2600);
  };

  const issues = useMemo(() => validateConfig(config), [config]);
  const errorCount = useMemo(
    () => issues.filter((issue) => issue.severity === 'error').length,
    [issues]
  );
  const size = useMemo(() => estimateMediaSize(config), [config]);
  const artifacts = useMemo(() => generateAllArtifacts(config), [config]);
  const cliPreview = useMemo(() => generateCliPreview(config), [config]);
  const allPresets = useMemo(() => getAllPresets(userPresets), [userPresets]);

  const handleDownloadScript = () => {
    if (errorCount > 0) return;
    const script = generateBuildScript(config);
    downloadTextFile('build-offline-pfsense.sh', script, 'text/x-shellscript;charset=utf-8');
    showToast('Downloaded build-offline-pfsense.sh');
  };

  const handleDownloadBundle = () => {
    if (errorCount > 0) return;
    const bundle = generateBundleScript(config, artifacts);
    const { consoleTag } = getConsoleSummary(config);
    const filename = `pfsense-offline-${config.version}-${consoleTag}-bundle.sh`;
    downloadTextFile(filename, bundle, 'text/x-shellscript;charset=utf-8');
    showToast(`Downloaded ${filename}`);
  };

  const handlePrimaryDownload = () => {
    if (config.standaloneSingleFile) {
      handleDownloadScript();
    } else {
      handleDownloadBundle();
    }
  };

  const handleSavePreset = (name: string, description: string) => {
    const newPreset: BuildPreset = {
      id: `user-${Date.now()}`,
      name,
      description,
      builtIn: false,
      updatedAt: new Date().toISOString(),
      config: { ...config },
    };
    setUserPresets((prev) => [newPreset, ...prev]);
    showToast(`Saved preset "${name}"`);
  };

  const handleLoadPreset = (preset: BuildPreset) => {
    setConfig({ ...preset.config });
    setActiveTab('builder');
    showToast(`Loaded "${preset.name}"`);
  };

  const handleDeletePreset = (id: string) => {
    setUserPresets((prev) => prev.filter((p) => p.id !== id));
    showToast('Deleted saved preset');
  };

  const handleImportConfig = (imported: BuildConfig) => {
    setConfig(imported);
    showToast('Imported configuration JSON');
  };

  const handleReset = () => {
    setConfig({ ...DEFAULT_CONFIG });
    showToast('Reset to default configuration');
  };

  const handleOpenDocker = () => {
    setActiveTab('docker');
    window.setTimeout(() => {
      document.getElementById('docker-runner')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Header
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onPrimaryAction={handleOpenDocker}
        primaryLabel="Build in Docker"
        primaryShortLabel="Build"
        primaryTitle="Open local Docker build runner"
        errorCount={errorCount}
      />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {activeTab === 'builder' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 text-balance sm:text-3xl">
                  Offline Media Configurator
                </h1>
                <p className="mt-1 max-w-2xl text-sm text-slate-600">
                  Fine-tune release, console, mirror, and hook settings for <strong className="font-semibold text-slate-800">pfSense CE 2.9.2-RELEASE</strong> and <strong className="font-semibold text-slate-800">pfSense 26.10-BETA (pkgbase)</strong>, then build locally in Docker.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handlePrimaryDownload}
                  disabled={errorCount > 0}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 whitespace-nowrap hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download Script</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenDocker}
                  disabled={errorCount > 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap hover:bg-sky-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
                >
                  <Container className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Build in Docker</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              <div className="lg:col-span-5 xl:col-span-4">
                <ConfigPanel
                  config={config}
                  issues={issues}
                  onChange={setConfig}
                  onReset={handleReset}
                />
              </div>

              <div className="min-w-0 space-y-5 lg:col-span-7 xl:col-span-8">
                <SummaryStrip size={size} issues={issues} />

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    role="tablist"
                    aria-label="Builder workspace mode"
                    className="inline-flex rounded-lg bg-slate-200/70 p-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={builderView === 'terminal'}
                      onClick={() => setBuilderView('terminal')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        builderView === 'terminal'
                          ? 'bg-white text-sky-800 shadow-xs ring-1 ring-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Terminal Wizard</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={builderView === 'code'}
                      onClick={() => setBuilderView('code')}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        builderView === 'code'
                          ? 'bg-white text-sky-800 shadow-xs ring-1 ring-slate-200'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Code2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Script &amp; Pipeline</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleDownloadBundle}
                    disabled={errorCount > 0}
                    className="text-xs font-medium text-sky-700 hover:text-sky-900 disabled:cursor-not-allowed disabled:text-slate-400"
                  >
                    Download full 6-file bundle instead
                  </button>
                </div>

                {builderView === 'terminal' ? (
                  <>
                    <TerminalSimulator
                      config={config}
                      errorCount={errorCount}
                      onApplyConfig={(next) => {
                        setConfig(next);
                        showToast('Applied terminal wizard selections');
                      }}
                      onDownloadScript={handleDownloadScript}
                    />
                    <PipelineDiagram config={config} size={size} />
                  </>
                ) : (
                  <>
                    <PipelineDiagram config={config} size={size} />
                    <ArtifactViewer
                      artifacts={artifacts}
                      activeId={activeArtifactId}
                      onSelectId={setActiveArtifactId}
                      cliPreview={cliPreview}
                    />
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {activeTab === 'docker' && (
          <DockerBuildView
            config={config}
            errorCount={errorCount}
            configXmlContent={configXmlContent}
            configXmlName={configXmlName}
            onChangeConfig={setConfig}
            onChangeConfigXml={(content, name) => {
              setConfigXmlContent(content);
              setConfigXmlName(name);
            }}
            onDownloadScript={handlePrimaryDownload}
            onOpenArtifacts={() => setActiveTab('artifacts')}
            onNotify={showToast}
          />
        )}

        {activeTab === 'artifacts' && (
          <ArtifactsView
            artifacts={artifacts}
            activeId={activeArtifactId}
            onSelectId={setActiveArtifactId}
            onDownloadBundle={handleDownloadBundle}
            onOpenDocker={handleOpenDocker}
            errorCount={errorCount}
          />
        )}

        {activeTab === 'presets' && (
          <PresetsView
            currentConfig={config}
            presets={allPresets}
            onSavePreset={handleSavePreset}
            onLoadPreset={handleLoadPreset}
            onDeletePreset={handleDeletePreset}
            onImportConfig={handleImportConfig}
          />
        )}

        {activeTab === 'guide' && <GuideView config={config} />}
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <p>
            Inspired by{' '}
            <a
              href="https://github.com/laserbirdx/pfsense-ce-offline-iso-builder"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-sky-700 hover:underline"
            >
              laserbirdx/pfsense-ce-offline-iso-builder
            </a>
            . Download the official Netgate Installer image directly from Netgate before building.
          </p>
          <p>
            <span>pfSense is a trademark of Rubicon Communications, LLC</span>
            <span aria-hidden="true" className="mx-1.5">·</span>
            <span>Supports 2.9.2-RELEASE &amp; 26.10-BETA</span>
          </p>
        </div>
      </footer>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-40 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
