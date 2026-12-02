'use client';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Camera, CameraOff } from 'lucide-react';

/** Leitura de código de barras pela câmera, na tela de bipar do Estoque (30/11/2026). Usa a API nativa
 * `BarcodeDetector` do navegador onde ela existe (Chrome do Android, do Mac e do ChromeOS). Onde não existe
 * (Safari do iPhone, Firefox) ou não lê nenhum dos formatos, usa desde 02/12/2026 o leitor em JavaScript de
 * `barcode-reader.ts`, carregado só nessa hora. Sem câmera no aparelho, ou com a câmera negada, sai a área
 * do vídeo e fica uma linha dizendo para usar o leitor de mão ou digitar.
 *
 * A câmera só liga pelo botão, desliga ao sair da tela (ou quando a aba do navegador vai para o fundo) e
 * avisa cada leitura com uma vibração curta e a moldura verde. O mesmo código só conta de novo depois de
 * ficar 1,5 s fora da imagem: manter a câmera apontada não soma sozinho. */

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
const SAME_CODE_MS = 1500;
const SCAN_EVERY_MS = 160;
const FLASH_MS = 500;

// O mínimo do `BarcodeDetector`, que ainda não está no lib.dom do TypeScript.
interface DetectedBarcode {
  rawValue: string;
  format: string;
}
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
interface BarcodeDetectorConstructor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}
const detectorConstructor = (): BarcodeDetectorConstructor | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;

const subscribeNever = () => () => {};
// Basta ter câmera: sem o leitor nativo, entra o leitor em JavaScript.
const cameraSupported = () => typeof navigator.mediaDevices?.getUserMedia === 'function';

/** O leitor nativo com os formatos que ele lê; nulo quando não existe ou não lê nenhum dos nossos. */
async function nativeDetector(): Promise<BarcodeDetectorLike | null> {
  const Detector = detectorConstructor();
  if (!Detector) return null;
  const available = Detector.getSupportedFormats ? await Detector.getSupportedFormats() : FORMATS;
  const formats = FORMATS.filter(format => available.includes(format));
  return formats.length ? new Detector({ formats }) : null;
}

type Status = 'off' | 'starting' | 'on' | 'denied' | 'unavailable';

export function CameraScanner({
  onScan,
  paused = false,
  className = '',
}: {
  /** Recebe o texto lido, como veio do código. */
  onScan: (code: string) => void;
  /** Câmera ligada, mas sem ler (ex.: enquanto outra tela está por cima). */
  paused?: boolean;
  className?: string;
}) {
  const supported = useSyncExternalStore(subscribeNever, cameraSupported, () => false);
  const [status, setStatus] = useState<Status>('off');
  const [flash, setFlash] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const detector = useRef<BarcodeDetectorLike | null>(null);
  const mounted = useRef(true);
  const last = useRef({ code: '', at: 0 });
  const flashTimer = useRef<number | undefined>(undefined);
  const onScanRef = useRef(onScan);
  const pausedRef = useRef(paused);
  useEffect(() => {
    onScanRef.current = onScan;
    pausedRef.current = paused;
  }, [onScan, paused]);

  const release = useCallback(() => {
    stream.current?.getTracks().forEach(track => track.stop());
    stream.current = null;
    detector.current = null;
  }, []);
  const stop = useCallback(() => {
    release();
    setStatus(current => (current === 'on' || current === 'starting' ? 'off' : current));
  }, [release]);

  const start = async () => {
    setStatus('starting');
    try {
      const reader = (await nativeDetector()) ?? (await import('./barcode-reader')).createVideoBarcodeReader();
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      if (!mounted.current || document.hidden) {
        media.getTracks().forEach(track => track.stop());
        if (mounted.current) setStatus('off');
        return;
      }
      stream.current = media;
      detector.current = reader;
      last.current = { code: '', at: 0 };
      setStatus('on');
    } catch (error) {
      release();
      const name = error instanceof DOMException ? error.name : '';
      setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
    }
  };

  // Sair da tela desliga a câmera; aba do navegador no fundo também (ao voltar, a pessoa liga de novo).
  useEffect(() => {
    mounted.current = true;
    const onHidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', stop);
    return () => {
      mounted.current = false;
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', stop);
      window.clearTimeout(flashTimer.current);
      release();
    };
  }, [release, stop]);

  // Com a câmera ligada: mostra o vídeo e procura código na imagem algumas vezes por segundo.
  useEffect(() => {
    if (status !== 'on') return;
    const element = video.current;
    const media = stream.current;
    const reader = detector.current;
    if (!element || !media || !reader) return;
    element.srcObject = media;
    void element.play().catch(() => undefined);
    let alive = true;
    let timer: number | undefined;
    const read = (raw: string) => {
      const code = raw.trim();
      if (!code) return;
      const now = Date.now();
      const repeated = code === last.current.code && now - last.current.at < SAME_CODE_MS;
      last.current = { code, at: now };
      if (repeated) return;
      try {
        navigator.vibrate?.(60);
      } catch {
        // Aparelho sem vibração: o destaque na tela basta.
      }
      setFlash(true);
      window.clearTimeout(flashTimer.current);
      flashTimer.current = window.setTimeout(() => setFlash(false), FLASH_MS);
      onScanRef.current(code);
    };
    const tick = async () => {
      if (!alive) return;
      // Em pausa (quadro do código novo aberto, registro em andamento) o código que estava na imagem conta
      // como ainda visto: ao voltar, a câmera parada no mesmo produto não lê de novo sozinha.
      if (pausedRef.current) last.current.at = Date.now();
      if (!pausedRef.current && element.readyState >= 2) {
        try {
          const found = await reader.detect(element);
          if (alive && !pausedRef.current && found[0]) read(found[0].rawValue);
        } catch {
          // Quadro que o leitor não conseguiu analisar: tenta no próximo.
        }
      }
      if (alive) timer = window.setTimeout(tick, SCAN_EVERY_MS);
    };
    void tick();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      element.srcObject = null;
    };
  }, [status]);

  if (!supported || status === 'unavailable')
    return (
      <p className={`text-xs leading-5 text-slate-500 ${className}`}>
        Neste aparelho a leitura pela câmera não funciona. Use o leitor de mão ou digite o código ou o nome do insumo no campo.
      </p>
    );
  if (status === 'denied')
    return (
      <p className={`text-xs leading-5 text-slate-500 ${className}`}>
        A câmera está bloqueada para este site. Use o leitor de mão ou digite o código ou o nome do insumo. Para ler pela câmera, libere a
        câmera nas permissões do navegador e abra esta tela de novo.
      </p>
    );
  if (status !== 'on')
    return (
      <div className={className}>
        <button type="button" className="button-ghost min-h-11 w-full" onClick={start} disabled={status === 'starting'}>
          <Camera size={18} aria-hidden />
          {status === 'starting' ? 'Ligando a câmera…' : 'Ligar câmera'}
        </button>
      </div>
    );
  return (
    <div className={`relative h-40 overflow-hidden rounded-2xl bg-slate-950 ${className}`}>
      <video ref={video} className="absolute inset-0 h-full w-full object-cover" playsInline muted aria-label="Imagem da câmera" />
      <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
        <div
          className={`grid h-[84px] w-[230px] max-w-[80%] place-items-center rounded-xl border-2 transition-colors ${
            flash ? 'border-emerald-400 bg-emerald-400/20' : 'border-brand-400'
          }`}
        >
          <div className={`h-0.5 w-[85%] ${flash ? 'bg-emerald-400' : 'bg-chart-2'}`} />
        </div>
      </div>
      {/* Fundo escuro no texto: sobre uma etiqueta branca na imagem, o texto claro sumia. */}
      <span className="pointer-events-none absolute inset-x-0 bottom-2 text-center text-xs font-medium">
        <span className="rounded-full bg-slate-950/75 px-2.5 py-1 text-white">
          {paused ? 'Leitura em pausa' : flash ? 'Código lido' : 'Aponte para o código de barras'}
        </span>
      </span>
      <button
        type="button"
        onClick={stop}
        className="absolute top-2 right-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-slate-900/80 px-3 text-xs font-semibold text-white hover:bg-slate-900"
      >
        <CameraOff size={16} aria-hidden />
        Desligar câmera
      </button>
    </div>
  );
}
