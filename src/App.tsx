import { useEffect, useMemo, useState } from 'react';
import { DockerBuildView } from './components/DockerBuildView';
import { GuideView } from './components/GuideView';
import { Header, type WorkspaceTab } from './components/Header';
import { PresetsView } from './components/PresetsView';
import type { BuildConfig, BuildPreset } from './types/builder';
import { downloadTextFile } from './utils/download';
import { generateAllArtifacts, generateBuildScript, generateBundleScript, getConsoleSummary } from './utils/generator';
import {
  getAllPresets,
  loadLastConfig,
  loadUserPresets,
  saveLastConfig,
  saveUserPresets,
} from './utils/storage';
import { validateConfig } from './utils/validation';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('docker');
  const [config, setConfig] = useState<BuildConfig>(() => loadLastConfig());
  const [configXmlContent, setConfigXmlContent] = useState<string>('');
  const [configXmlName, setConfigXmlName] = useState<string>('');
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
  const allPresets = useMemo(() => getAllPresets(userPresets), [userPresets]);

  const handleDownloadScript = () => {
    if (errorCount > 0) return;
    if (config.standaloneSingleFile) {
      const script = generateBuildScript(config);
      downloadTextFile('build-offline-pfsense.sh', script, 'text/x-shellscript;charset=utf-8');
      showToast('Downloaded build-offline-pfsense.sh');
    } else {
      const artifacts = generateAllArtifacts(config);
      const bundle = generateBundleScript(config, artifacts);
      const { consoleTag } = getConsoleSummary(config);
      const filename = `pfsense-offline-${config.version}-${consoleTag}-bundle.sh`;
      downloadTextFile(filename, bundle, 'text/x-shellscript;charset=utf-8');
      showToast(`Downloaded ${filename}`);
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

  const handleSelectTab = (tab: WorkspaceTab) => {
    if (tab === 'presets') {
      setActiveTab('docker');
      window.setTimeout(() => {
        document.getElementById('presets-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
      return;
    }
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleLoadPreset = (preset: BuildPreset) => {
    setConfig({ ...preset.config });
    setActiveTab('docker');
    showToast(`Loaded "${preset.name}"`);
    window.setTimeout(() => {
      document.getElementById('docker-runner')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 40);
  };

  const handleDeletePreset = (id: string) => {
    setUserPresets((prev) => prev.filter((p) => p.id !== id));
    showToast('Deleted saved preset');
  };

  const handleImportConfig = (imported: BuildConfig) => {
    setConfig(imported);
    showToast('Imported configuration JSON');
  };

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-slate-100">
      <Header activeTab={activeTab} onSelectTab={handleSelectTab} />

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {activeTab === 'docker' && (
          <div className="space-y-10">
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
              onDownloadScript={handleDownloadScript}
              onNotify={showToast}
            />

            <PresetsView
              embedded
              currentConfig={config}
              presets={allPresets}
              onSavePreset={handleSavePreset}
              onLoadPreset={handleLoadPreset}
              onDeletePreset={handleDeletePreset}
              onImportConfig={handleImportConfig}
            />
          </div>
        )}

        {activeTab === 'guide' && <GuideView config={config} />}
      </main>

      <footer className="border-t border-pf-border/60 bg-[#04080e]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-4 text-xs text-pf-muted sm:px-6 lg:px-8">
          <p>
            Automatically downloads official Netgate Installer media for your selected release or uses a local ISO from{' '}
            <code className="font-mono text-pf-picton">./input-isos</code>.
          </p>
          <p>
            <span>Supports 2.9.2-RELEASE &amp; 26.10-BETA</span>
          </p>
        </div>
      </footer>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-40 rounded-lg border border-pf-picton/55 bg-pf-blumine px-4 py-2.5 text-xs font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
