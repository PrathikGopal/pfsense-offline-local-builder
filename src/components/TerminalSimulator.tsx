import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, RotateCcw, Terminal } from 'lucide-react';
import { INSTALLER_DOWNLOAD_URLS, INSTALLER_FILENAMES } from '../data/catalog';
import type {
  BaudRate,
  BuildConfig,
  ComPort,
  ConsoleMode,
  InstallerSourceMode,
  MediaFormat,
  NetgateInstallerVersion,
  PfSenseVersion,
  PrimaryConsole,
} from '../types/builder';
import { getConsoleSummary } from '../utils/generator';

interface TerminalSimulatorProps {
  config: BuildConfig;
  errorCount: number;
  onApplyConfig: (next: BuildConfig) => void;
  onDownloadScript: () => void;
}

type WizardStep =
  | 'release'
  | 'source_mode'
  | 'iso_path'
  | 'installer_url'
  | 'media'
  | 'console'
  | 'primary_console'
  | 'baud_rate'
  | 'com_port'
  | 'persist_console'
  | 'confirm'
  | 'done'
  | 'aborted';

interface TranscriptLine {
  id: number;
  kind: 'banner' | 'info' | 'prompt' | 'input' | 'error' | 'summary' | 'success';
  text: string;
}

interface QuickChoice {
  label: string;
  value: string;
}

const BAUD_OPTIONS: BaudRate[] = ['115200', '57600', '38400', '19200', '9600'];
const COM_OPTIONS: ComPort[] = ['0x3f8', '0x2f8', '0x3e8', '0x2e8'];

function makeBanner(config: BuildConfig): TranscriptLine[] {
  return [
    { id: 1, kind: 'banner', text: '================================================================' },
    { id: 2, kind: 'banner', text: '  pfSense Offline Installer Media Builder (Interactive CLI)     ' },
    { id: 3, kind: 'banner', text: '================================================================' },
    {
      id: 4,
      kind: 'info',
      text: `Host target: ${config.hostOs}  (type an answer or click a choice; Enter accepts [default])`,
    },
    { id: 5, kind: 'info', text: '' },
    { id: 6, kind: 'prompt', text: '1) Target pfSense release & Netgate Installer:' },
    { id: 7, kind: 'info', text: '   [1] 2.9.2-RELEASE (netgate-installer-v1.2-RELEASE-amd64)' },
    { id: 8, kind: 'info', text: '   [2] 26.10-BETA    (netgate-installer-26.10-BETA-amd64, pkgbase)' },
    { id: 9, kind: 'info', text: '   [3] 2.8.1-RELEASE (netgate-installer-v1.2-RELEASE-amd64)' },
    { id: 10, kind: 'info', text: '   [4] 2.8.0-RELEASE (netgate-installer-v1.2-RELEASE-amd64)' },
    { id: 11, kind: 'info', text: '   [5] 2.7.2-RELEASE (Legacy FreeBSD 14.0-CURRENT)' },
  ];
}

function buildSummaryText(draft: BuildConfig): string {
  const { consoleTag } = getConsoleSummary(draft);
  const isoName = `pfSense-${draft.version}-offline-${consoleTag}-amd64.iso`;
  const imgName = `pfSense-${draft.version}-offline-${consoleTag}-memstick-amd64.img`;

  return [
    '----------------------------------------------------------------',
    '  Build Plan Summary',
    '----------------------------------------------------------------',
    `  Host OS:        ${draft.hostOs}`,
    `  Release:        ${draft.version}`,
    `  Installer ver:  ${draft.installerVersion}`,
    `  Source mode:    ${draft.installerSourceMode}`,
    draft.installerSourceMode === 'download'
      ? `  Download URL:   ${draft.installerDownloadUrl}`
      : `  Source ISO:     ${draft.installerPath}`,
    `  SHA256 pin:     ${draft.installerSha256.trim() || 'none'}`,
    `  Media output:   ${draft.mediaFormat}`,
    `  Console mode:   ${draft.consoleMode} (primary: ${draft.primaryConsole}, baud: ${draft.baudRate}, port: ${draft.comPort})`,
    `  Persist target: ${draft.persistConsoleOnTarget ? '1' : '0'}`,
    `  Mirror mode:    ${draft.mirrorMode}${draft.customMirrorUrl.trim() ? ` (${draft.customMirrorUrl.trim()})` : ''}`,
    `  Full mirror:    ${draft.fullRepoMirror ? '1' : '0'}`,
    `  Signature mode: ${draft.signatureMode}`,
    `  Patch strategy: ${draft.patchStrategy}`,
    `  Debug symbols:  ${draft.includeBaseDebug ? '1' : '0'}`,
    `  Volume label:   ${draft.volumeLabel}`,
    `  Repo cache dir: ${draft.cacheDir}`,
    `  Output dir:     ${draft.outputDir}`,
    `  Output ISO:     ${isoName}`,
    `  Output USB:     ${imgName}`,
    '----------------------------------------------------------------',
  ].join('\n');
}

function stepPromptMeta(step: WizardStep, draft: BuildConfig): {
  prompt: string;
  defaultLabel: string;
  choices: QuickChoice[];
} {
  switch (step) {
    case 'release': {
      const def =
        draft.version === '26.10-BETA'
          ? '2'
          : draft.version === '2.8.1-RELEASE'
          ? '3'
          : draft.version === '2.8.0-RELEASE'
          ? '4'
          : draft.version === '2.7.2-RELEASE'
          ? '5'
          : '1';
      return {
        prompt: '   Select release',
        defaultLabel: def,
        choices: [
          { label: '1 (2.9.2 / v1.2)', value: '1' },
          { label: '2 (26.10-BETA)', value: '2' },
          { label: '3 (2.8.1 / v1.2)', value: '3' },
          { label: '4 (2.8.0 / v1.2)', value: '4' },
          { label: '5 (2.7.2 Legacy)', value: '5' },
        ],
      };
    }
    case 'source_mode': {
      const def = draft.installerSourceMode === 'download' ? '2' : '1';
      return {
        prompt: '   Select source [local/download or 1-2]',
        defaultLabel: def,
        choices: [
          { label: 'local (./input-isos)', value: 'local' },
          { label: 'download (HTTPS URL)', value: 'download' },
        ],
      };
    }
    case 'iso_path': {
      const v12 = `./${INSTALLER_FILENAMES['v1.2-RELEASE']}`;
      const b2610 = `./${INSTALLER_FILENAMES['26.10-BETA']}`;
      return {
        prompt: '   Path to Netgate Installer ISO',
        defaultLabel: draft.installerVersion === '26.10-BETA' ? b2610 : draft.installerPath,
        choices: [
          { label: 'netgate-installer-v1.2-RELEASE-amd64.iso', value: v12 },
          { label: 'netgate-installer-26.10-BETA-amd64.iso', value: b2610 },
        ],
      };
    }
    case 'installer_url': {
      const v12Url = INSTALLER_DOWNLOAD_URLS['v1.2-RELEASE'];
      const b2610Url = INSTALLER_DOWNLOAD_URLS['26.10-BETA'];
      return {
        prompt: '   Installer HTTPS download URL',
        defaultLabel: draft.installerVersion === '26.10-BETA' ? b2610Url : draft.installerDownloadUrl || v12Url,
        choices: [
          { label: 'v1.2-RELEASE .iso.gz', value: v12Url },
          { label: '26.10-BETA .iso.gz', value: b2610Url },
        ],
      };
    }
    case 'media': {
      const def = draft.mediaFormat === 'iso' ? '1' : draft.mediaFormat === 'memstick' ? '2' : '3';
      return {
        prompt: '   Select media [iso/memstick/both or 1-3]',
        defaultLabel: def,
        choices: [
          { label: 'iso (ISO only)', value: 'iso' },
          { label: 'memstick (USB .img)', value: 'memstick' },
          { label: 'both (ISO + USB)', value: 'both' },
        ],
      };
    }
    case 'console': {
      const def = draft.consoleMode === 'vga' ? '1' : draft.consoleMode === 'serial' ? '2' : '3';
      return {
        prompt: '   Select console [vga/serial/both or 1-3]',
        defaultLabel: def,
        choices: [
          { label: 'vga (Monitor)', value: 'vga' },
          { label: 'serial (COM/UART)', value: 'serial' },
          { label: 'both (Dual console)', value: 'both' },
        ],
      };
    }
    case 'primary_console':
      return {
        prompt: '   Primary console [serial/vga]',
        defaultLabel: draft.primaryConsole,
        choices: [
          { label: 'serial (Serial first)', value: 'serial' },
          { label: 'vga (VGA first)', value: 'vga' },
        ],
      };
    case 'baud_rate':
      return {
        prompt: '   Serial baud rate [115200/57600/38400/19200/9600]',
        defaultLabel: draft.baudRate,
        choices: BAUD_OPTIONS.map((rate) => ({ label: rate, value: rate })),
      };
    case 'com_port':
      return {
        prompt: '   COM port address',
        defaultLabel: draft.comPort,
        choices: [
          { label: '0x3f8 (COM1)', value: '0x3f8' },
          { label: '0x2f8 (COM2)', value: '0x2f8' },
          { label: '0x3e8 (COM3)', value: '0x3e8' },
          { label: '0x2e8 (COM4)', value: '0x2e8' },
        ],
      };
    case 'persist_console':
      return {
        prompt: '   Persist console mode onto installed target system?',
        defaultLabel: draft.persistConsoleOnTarget ? 'Y/n' : 'y/N',
        choices: [
          { label: 'y (Yes, persist)', value: 'y' },
          { label: 'n (Installer only)', value: 'n' },
        ],
      };
    case 'confirm':
      return {
        prompt: 'Proceed to download packages and build offline media?',
        defaultLabel: 'Y/n',
        choices: [
          { label: 'Y (Apply & preview command)', value: 'y' },
          { label: 'n (Abort)', value: 'n' },
        ],
      };
    case 'done':
    case 'aborted':
      return { prompt: '', defaultLabel: '', choices: [] };
  }
}

export function TerminalSimulator({
  config,
  errorCount,
  onApplyConfig,
  onDownloadScript,
}: TerminalSimulatorProps) {
  const [step, setStep] = useState<WizardStep>('release');
  const [draft, setDraft] = useState<BuildConfig>(() => ({ ...config }));
  const [lines, setLines] = useState<TranscriptLine[]>(() => makeBanner(config));
  const [inputValue, setInputValue] = useState('');
  const [copiedCmd, setCopiedCmd] = useState(false);

  const nextIdRef = useRef(100);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const pushLines = (items: Array<{ kind: TranscriptLine['kind']; text: string }>) => {
    setLines((prev) => [
      ...prev,
      ...items.map((item) => {
        const id = nextIdRef.current++;
        return { id, kind: item.kind, text: item.text };
      }),
    ]);
  };

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines, step]);

  const restartWizard = () => {
    const fresh: BuildConfig = { ...config };
    setDraft(fresh);
    setStep('release');
    setInputValue('');
    nextIdRef.current = 100;
    setLines(makeBanner(fresh));
    window.setTimeout(() => inputRef.current?.focus(), 20);
  };

  const meta = useMemo(() => stepPromptMeta(step, draft), [step, draft]);

  const handleAnswer = (raw: string) => {
    const trimmed = raw.trim();
    const displayReply = trimmed || meta.defaultLabel;
    setInputValue('');

    if (step === 'done' || step === 'aborted') return;

    const lower = trimmed.toLowerCase();

    if (step === 'release') {
      const def =
        draft.version === '26.10-BETA'
          ? '2'
          : draft.version === '2.8.1-RELEASE'
          ? '3'
          : draft.version === '2.8.0-RELEASE'
          ? '4'
          : draft.version === '2.7.2-RELEASE'
          ? '5'
          : '1';
      const pick = lower || def;
      let version: PfSenseVersion | null = null;
      let installerVersion: NetgateInstallerVersion = 'v1.2-RELEASE';
      if (pick === '1' || pick === '2.9.2-release' || pick === '2.9.2') {
        version = '2.9.2-RELEASE';
        installerVersion = 'v1.2-RELEASE';
      } else if (pick === '2' || pick === '26.10-beta' || pick === '26.10') {
        version = '26.10-BETA';
        installerVersion = '26.10-BETA';
      } else if (pick === '3' || pick === '2.8.1-release' || pick === '2.8.1') {
        version = '2.8.1-RELEASE';
        installerVersion = 'v1.2-RELEASE';
      } else if (pick === '4' || pick === '2.8.0-release' || pick === '2.8.0') {
        version = '2.8.0-RELEASE';
        installerVersion = 'v1.2-RELEASE';
      } else if (pick === '5' || pick === '2.7.2-release' || pick === '2.7.2') {
        version = '2.7.2-RELEASE';
        installerVersion = 'v1.2-RELEASE';
      }

      if (!version) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: `  Invalid selection "${trimmed}". Choose one of: 1 2 3 4 5` },
        ]);
        return;
      }

      const shortVer = version.split('-')[0].replace(/\./g, '');
      const suggestedPath =
        installerVersion === '26.10-BETA'
          ? `./${INSTALLER_FILENAMES['26.10-BETA']}`
          : `./${INSTALLER_FILENAMES['v1.2-RELEASE']}`;
      const suggestedUrl =
        installerVersion === '26.10-BETA'
          ? INSTALLER_DOWNLOAD_URLS['26.10-BETA']
          : INSTALLER_DOWNLOAD_URLS['v1.2-RELEASE'];
      setDraft((prev) => ({
        ...prev,
        version,
        installerVersion,
        installerPath: suggestedPath,
        installerDownloadUrl: suggestedUrl,
        volumeLabel: `PFSENSE_OFFLINE_${shortVer}`,
      }));
      pushLines([
        { kind: 'input', text: `${meta.prompt} (default: ${meta.defaultLabel}): ${pick}` },
        { kind: 'info', text: '' },
        { kind: 'prompt', text: '2) Official Netgate Installer source:' },
        { kind: 'info', text: '   [1] local    - Use local ISO file (e.g. ./input-isos/)' },
        { kind: 'info', text: '   [2] download - Auto-download ISO/.iso.gz from HTTPS URL' },
      ]);
      setStep('source_mode');
      return;
    }

    if (step === 'source_mode') {
      const pick = lower || draft.installerSourceMode;
      let sourceMode: InstallerSourceMode | null = null;
      if (pick === '1' || pick === 'local') sourceMode = 'local';
      if (pick === '2' || pick === 'download') sourceMode = 'download';
      if (!sourceMode) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: `  Invalid selection "${trimmed}". Choose one of: 1 2 local download` },
        ]);
        return;
      }
      setDraft((prev) => ({ ...prev, installerSourceMode: sourceMode }));
      pushLines([
        { kind: 'input', text: `${meta.prompt} (default: ${meta.defaultLabel}): ${sourceMode}` },
      ]);
      setStep(sourceMode === 'download' ? 'installer_url' : 'iso_path');
      return;
    }

    if (step === 'iso_path') {
      const pathVal = trimmed || meta.defaultLabel;
      if (!pathVal) {
        pushLines([{ kind: 'error', text: '   Path cannot be empty.' }]);
        return;
      }
      setDraft((prev) => ({ ...prev, installerPath: pathVal }));
      pushLines([
        { kind: 'input', text: `${meta.prompt} [${meta.defaultLabel}]: ${pathVal}` },
        { kind: 'info', text: '' },
        { kind: 'prompt', text: '3) Output media format:' },
        { kind: 'info', text: '   [1] iso      - Hybrid BIOS + UEFI ISO image' },
        { kind: 'info', text: '   [2] memstick - Raw bootable USB memstick (.img)' },
        { kind: 'info', text: '   [3] both     - Build both ISO and USB memstick' },
      ]);
      setStep('media');
      return;
    }

    if (step === 'installer_url') {
      const urlVal = trimmed || meta.defaultLabel;
      if (!/^https?:\/\//i.test(urlVal)) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: '  Download URL must start with http:// or https://.' },
        ]);
        return;
      }
      setDraft((prev) => ({ ...prev, installerDownloadUrl: urlVal }));
      pushLines([
        { kind: 'input', text: `${meta.prompt} [${meta.defaultLabel}]: ${urlVal}` },
        { kind: 'info', text: '' },
        { kind: 'prompt', text: '3) Output media format:' },
        { kind: 'info', text: '   [1] iso      - Hybrid BIOS + UEFI ISO image' },
        { kind: 'info', text: '   [2] memstick - Raw bootable USB memstick (.img)' },
        { kind: 'info', text: '   [3] both     - Build both ISO and USB memstick' },
      ]);
      setStep('media');
      return;
    }

    if (step === 'media') {
      const pick = lower || draft.mediaFormat;
      let mediaFormat: MediaFormat | null = null;
      if (pick === '1' || pick === 'iso') mediaFormat = 'iso';
      if (pick === '2' || pick === 'memstick') mediaFormat = 'memstick';
      if (pick === '3' || pick === 'both') mediaFormat = 'both';
      if (!mediaFormat) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: `  Invalid selection "${trimmed}". Choose one of: 1 2 3 iso memstick both` },
        ]);
        return;
      }
      setDraft((prev) => ({ ...prev, mediaFormat }));
      pushLines([
        { kind: 'input', text: `${meta.prompt} (default: ${meta.defaultLabel}): ${mediaFormat}` },
        { kind: 'info', text: '' },
        { kind: 'prompt', text: '4) Console output mode:' },
        { kind: 'info', text: '   [1] vga    - Video / UEFI GOP monitor console only' },
        { kind: 'info', text: '   [2] serial - Headless COM/UART serial console only' },
        { kind: 'info', text: '   [3] both   - Dual console (VGA + Serial simultaneously)' },
      ]);
      setStep('console');
      return;
    }

    if (step === 'console') {
      const pick = lower || draft.consoleMode;
      let consoleMode: ConsoleMode | null = null;
      if (pick === '1' || pick === 'vga') consoleMode = 'vga';
      if (pick === '2' || pick === 'serial') consoleMode = 'serial';
      if (pick === '3' || pick === 'both') consoleMode = 'both';
      if (!consoleMode) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: `  Invalid selection "${trimmed}". Choose one of: 1 2 3 vga serial both` },
        ]);
        return;
      }
      setDraft((prev) => ({ ...prev, consoleMode }));
      pushLines([
        { kind: 'input', text: `${meta.prompt} (default: ${meta.defaultLabel}): ${consoleMode}` },
      ]);
      if (consoleMode === 'both') {
        setStep('primary_console');
      } else if (consoleMode === 'serial') {
        setStep('baud_rate');
      } else {
        setStep('persist_console');
      }
      return;
    }

    if (step === 'primary_console') {
      const pick = lower || draft.primaryConsole;
      let primaryConsole: PrimaryConsole | null = null;
      if (pick === 'serial' || pick === 'vga') primaryConsole = pick;
      if (!primaryConsole) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: `  Invalid selection "${trimmed}". Choose one of: serial vga` },
        ]);
        return;
      }
      setDraft((prev) => ({ ...prev, primaryConsole }));
      pushLines([
        { kind: 'input', text: `${meta.prompt} (default: ${meta.defaultLabel}): ${primaryConsole}` },
      ]);
      setStep('baud_rate');
      return;
    }

    if (step === 'baud_rate') {
      const pick = (lower || draft.baudRate) as BaudRate;
      if (!BAUD_OPTIONS.includes(pick)) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: `  Invalid selection "${trimmed}". Choose one of: ${BAUD_OPTIONS.join(' ')}` },
        ]);
        return;
      }
      setDraft((prev) => ({ ...prev, baudRate: pick }));
      pushLines([
        { kind: 'input', text: `${meta.prompt} (default: ${meta.defaultLabel}): ${pick}` },
        { kind: 'info', text: '   COM ports: 0x3f8 (COM1), 0x2f8 (COM2), 0x3e8 (COM3), 0x2e8 (COM4)' },
      ]);
      setStep('com_port');
      return;
    }

    if (step === 'com_port') {
      const pick = (lower || draft.comPort) as ComPort;
      if (!COM_OPTIONS.includes(pick)) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: `  Invalid selection "${trimmed}". Choose one of: ${COM_OPTIONS.join(' ')}` },
        ]);
        return;
      }
      setDraft((prev) => ({ ...prev, comPort: pick }));
      pushLines([
        { kind: 'input', text: `${meta.prompt} (default: ${meta.defaultLabel}): ${pick}` },
      ]);
      setStep('persist_console');
      return;
    }

    if (step === 'persist_console') {
      let persist: boolean | null = null;
      if (!lower) persist = draft.persistConsoleOnTarget;
      if (lower === 'y' || lower === 'yes') persist = true;
      if (lower === 'n' || lower === 'no') persist = false;
      if (persist === null) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: '  Please enter y or n.' },
        ]);
        return;
      }
      const nextDraft: BuildConfig = { ...draft, persistConsoleOnTarget: persist };
      setDraft(nextDraft);
      pushLines([
        { kind: 'input', text: `${meta.prompt} [${meta.defaultLabel}]: ${persist ? 'y' : 'n'}` },
        { kind: 'summary', text: `\n${buildSummaryText(nextDraft)}` },
      ]);
      setStep('confirm');
      return;
    }

    if (step === 'confirm') {
      let go: boolean | null = null;
      if (!lower || lower === 'y' || lower === 'yes') go = true;
      if (lower === 'n' || lower === 'no') go = false;
      if (go === null) {
        pushLines([
          { kind: 'input', text: `> ${displayReply}` },
          { kind: 'error', text: '  Please enter y or n.' },
        ]);
        return;
      }
      if (!go) {
        pushLines([
          { kind: 'input', text: `${meta.prompt} [Y/n]: n` },
          { kind: 'info', text: '[offline-build] Aborted by user. Click Restart to try different options.' },
        ]);
        setStep('aborted');
        return;
      }
      const synced: BuildConfig = {
        ...draft,
        interactivePrompts: true,
        standaloneSingleFile: true,
      };
      onApplyConfig(synced);
      pushLines([
        { kind: 'input', text: `${meta.prompt} [Y/n]: y` },
        {
          kind: 'success',
          text: '[synced] Selections applied to Build Configuration and embedded as defaults in build-offline-pfsense.sh.',
        },
        {
          kind: 'info',
          text: '[next] Open the Docker tab to compile inside the container, or run locally on Linux/FreeBSD:',
        },
        {
          kind: 'success',
          text: '       chmod +x build-offline-pfsense.sh && ./build-offline-pfsense.sh',
        },
      ]);
      setStep('done');
    }
  };

  const runCmd = 'chmod +x build-offline-pfsense.sh && ./build-offline-pfsense.sh';

  const handleCopyCmd = async () => {
    try {
      await navigator.clipboard.writeText(runCmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Clipboard may be blocked in restricted iframe contexts
    }
  };

  return (
    <section
      aria-label="Interactive terminal wizard preview"
      className="overflow-hidden rounded-xl border border-pf-border bg-[#060d17] text-slate-100"
    >
      {/* Terminal header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-pf-border/70 bg-[#04080e] px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="h-4 w-4 shrink-0 text-pf-picton" aria-hidden="true" />
          <code className="truncate font-mono text-xs text-white">
            ./build-offline-pfsense.sh
          </code>
          <span className="hidden text-[11px] text-pf-muted sm:inline">
            interactive wizard preview
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={restartWizard}
            className="inline-flex items-center gap-1 rounded-md border border-pf-border bg-pf-surface px-2.5 py-1 text-[11px] font-medium text-slate-100 whitespace-nowrap hover:border-pf-picton/60 hover:bg-pf-elephant focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pf-picton"
          >
            <RotateCcw className="h-3 w-3 text-pf-picton" aria-hidden="true" />
            <span>Restart</span>
          </button>
          <button
            type="button"
            onClick={onDownloadScript}
            disabled={errorCount > 0}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pf-picton ${
              errorCount > 0
                ? 'cursor-not-allowed bg-[#132234] text-slate-500'
                : 'bg-gradient-to-r from-[#1e5585] to-[#267ec2] text-white ring-1 ring-pf-picton/40 hover:from-[#2669a3] hover:to-[#3393db]'
            }`}
          >
            <Download className="h-3 w-3 text-pf-picton" aria-hidden="true" />
            <span>Download .sh</span>
          </button>
        </div>
      </div>

      {/* Transcript */}
      <div
        ref={scrollRef}
        onClick={() => inputRef.current?.focus()}
        className="code-scroll h-[300px] overflow-y-auto px-4 py-3.5 font-mono text-xs leading-5 sm:h-[320px] sm:text-[13px] cursor-text"
      >
        {lines.map((line) => {
          if (line.kind === 'banner') {
            return (
              <div key={line.id} className="whitespace-pre text-pf-picton">
                {line.text}
              </div>
            );
          }
          if (line.kind === 'prompt') {
            return (
              <div key={line.id} className="whitespace-pre-wrap font-semibold text-white">
                {line.text}
              </div>
            );
          }
          if (line.kind === 'input') {
            return (
              <div key={line.id} className="whitespace-pre-wrap text-[#9bd6f5]">
                {line.text}
              </div>
            );
          }
          if (line.kind === 'error') {
            return (
              <div key={line.id} className="whitespace-pre-wrap text-rose-400">
                {line.text}
              </div>
            );
          }
          if (line.kind === 'summary') {
            return (
              <pre key={line.id} className="my-2 overflow-x-auto text-[#d4e5f5]">
                {line.text}
              </pre>
            );
          }
          if (line.kind === 'success') {
            return (
              <div key={line.id} className="mt-1 whitespace-pre-wrap text-emerald-300">
                {line.text}
              </div>
            );
          }
          return (
            <div key={line.id} className="whitespace-pre-wrap text-[#8da8c3]">
              {line.text || '\u00a0'}
            </div>
          );
        })}

        {/* Active prompt line */}
        {step !== 'done' && step !== 'aborted' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAnswer(inputValue);
            }}
            className="mt-2 flex flex-wrap items-center gap-1.5 text-white"
          >
            <label htmlFor="wizard-stdin" className="shrink-0 text-white">
              {meta.prompt} <span className="text-pf-picton">[{meta.defaultLabel}]</span>:
            </label>
            <input
              ref={inputRef}
              id="wizard-stdin"
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="press Enter for default"
              className="min-w-[140px] flex-1 bg-transparent font-mono text-xs text-pf-picton placeholder:text-[#506b87] focus:outline-none sm:text-[13px]"
            />
          </form>
        )}
      </div>

      {/* Bottom quick-choice or completion bar */}
      <div className="border-t border-pf-border/70 bg-[#04080e] px-4 py-3">
        {step !== 'done' && step !== 'aborted' ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-pf-muted mr-1">Quick reply:</span>
            {meta.choices.map((choice) => (
              <button
                key={choice.value}
                type="button"
                onClick={() => handleAnswer(choice.value)}
                className="rounded-md border border-pf-border bg-pf-surface px-2.5 py-1 font-mono text-[11px] text-[#dce9f6] whitespace-nowrap transition-colors hover:border-pf-picton hover:bg-pf-blumine hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-pf-picton"
              >
                {choice.label}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <code className="truncate font-mono text-xs text-emerald-300">{runCmd}</code>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyCmd}
                className="inline-flex items-center gap-1 rounded-md border border-pf-border bg-pf-surface px-2.5 py-1.5 text-xs font-medium text-slate-100 hover:border-pf-picton/60 hover:bg-pf-elephant"
              >
                {copiedCmd ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-pf-picton" aria-hidden="true" />
                    <span>Copy command</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={restartWizard}
                className="inline-flex items-center gap-1 rounded-md bg-pf-blumine px-2.5 py-1.5 text-xs font-medium text-white hover:bg-pf-blumine-hover"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Run again</span>
              </button>
            </div>
          </div>
        )}
        <p className="mt-2 text-[11px] text-pf-muted">
          Browser preview simulates the prompt flow only; real downloads and ISO/USB builds run via the Docker tab or locally in the downloaded script.
        </p>
      </div>
    </section>
  );
}
