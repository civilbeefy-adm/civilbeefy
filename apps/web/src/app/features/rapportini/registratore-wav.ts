/**
 * Registrazione del racconto a voce (voce 1.13b, ADR 0047): audio WAV mono a 16 kHz, che ogni fornitore IA legge e
 * che ogni browser sa produrre (anche Safari su iPhone e la WebView di Android), senza servizi esterni: la voce
 * resta sul dispositivo finché non parte con gli allegati. 16 kHz bastano per la voce (32 KB al secondo).
 */
export const FREQUENZA_WAV = 16000;
/** Oltre il limite di una richiesta all'IA (14 MB) la trascrizione non parte: ci si ferma prima. */
export const SECONDI_MASSIMI = 7 * 60;

export class RegistratoreWav {
  private contesto: AudioContext | null = null;
  private flusso: MediaStream | null = null;
  private nodo: ScriptProcessorNode | null = null;
  private pezzi: Float32Array[] = [];
  private frequenza = 44100;
  /** Livello della voce tra 0 e 1, per la barra che si muove mentre si parla. */
  livello = 0;

  static supportato(): boolean {
    return (
      typeof navigator !== 'undefined' &&
      !!navigator.mediaDevices?.getUserMedia &&
      typeof AudioContext !== 'undefined'
    );
  }

  /** Chiede il microfono e inizia; lancia un errore se l'utente nega il permesso. */
  async avvia(): Promise<void> {
    this.flusso = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
    this.contesto = new AudioContext();
    this.frequenza = this.contesto.sampleRate;
    const sorgente = this.contesto.createMediaStreamSource(this.flusso);
    // ScriptProcessorNode è deprecato ma presente ovunque e non richiede un file di worklet separato (che la
    // politica dei contenuti dell'app dovrebbe consentire): per pochi minuti di voce va bene.
    this.nodo = this.contesto.createScriptProcessor(4096, 1, 1);
    this.pezzi = [];
    this.nodo.onaudioprocess = (e) => {
      const dati = e.inputBuffer.getChannelData(0);
      this.pezzi.push(new Float32Array(dati));
      let picco = 0;
      for (let i = 0; i < dati.length; i += 16) {
        picco = Math.max(picco, Math.abs(dati[i]));
      }
      this.livello = Math.min(1, picco * 2);
    };
    sorgente.connect(this.nodo);
    this.nodo.connect(this.contesto.destination);
  }

  /** Secondi registrati finora. */
  get secondi(): number {
    return this.pezzi.reduce((t, p) => t + p.length, 0) / this.frequenza;
  }

  /** Ferma e restituisce il file WAV. */
  async ferma(): Promise<Blob> {
    this.nodo?.disconnect();
    this.flusso?.getTracks().forEach((t) => t.stop());
    await this.contesto?.close();
    const wav = codificaWav(this.pezzi, this.frequenza, FREQUENZA_WAV);
    this.pezzi = [];
    this.livello = 0;
    return wav;
  }

  /** Annulla senza tenere niente. */
  annulla(): void {
    this.nodo?.disconnect();
    this.flusso?.getTracks().forEach((t) => t.stop());
    void this.contesto?.close();
    this.pezzi = [];
  }
}

/** Unisce i pezzi, ricampiona a `destinazione` Hz (media dei campioni) e scrive un WAV PCM a 16 bit mono. */
export function codificaWav(pezzi: Float32Array[], origine: number, destinazione: number): Blob {
  const totale = pezzi.reduce((t, p) => t + p.length, 0);
  const unito = new Float32Array(totale);
  let o = 0;
  for (const p of pezzi) {
    unito.set(p, o);
    o += p.length;
  }
  const passo = origine / destinazione;
  const lunghezza = Math.floor(totale / passo);
  const buffer = new ArrayBuffer(44 + lunghezza * 2);
  const v = new DataView(buffer);
  const scrivi = (pos: number, s: string) =>
    [...s].forEach((c, i) => v.setUint8(pos + i, c.charCodeAt(0)));
  scrivi(0, 'RIFF');
  v.setUint32(4, 36 + lunghezza * 2, true);
  scrivi(8, 'WAVE');
  scrivi(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, destinazione, true);
  v.setUint32(28, destinazione * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  scrivi(36, 'data');
  v.setUint32(40, lunghezza * 2, true);
  for (let i = 0; i < lunghezza; i++) {
    const da = Math.floor(i * passo);
    const a = Math.min(totale, Math.floor((i + 1) * passo));
    let somma = 0;
    for (let j = da; j < a; j++) {
      somma += unito[j];
    }
    const campione = Math.max(-1, Math.min(1, a > da ? somma / (a - da) : 0));
    v.setInt16(44 + i * 2, campione < 0 ? campione * 0x8000 : campione * 0x7fff, true);
  }
  return new Blob([buffer], { type: 'audio/wav' });
}
