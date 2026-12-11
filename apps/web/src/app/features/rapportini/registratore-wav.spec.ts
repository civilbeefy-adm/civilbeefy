import { codificaWav } from './registratore-wav';

describe('codificaWav', () => {
  it('scrive un WAV PCM mono a 16 bit ricampionato', async () => {
    const secondo = new Float32Array(48000).fill(0.5);
    const wav = codificaWav([secondo], 48000, 16000);
    const v = new DataView(await wav.arrayBuffer());
    const testo = (da: number) => String.fromCharCode(...new Uint8Array(v.buffer, da, 4));
    expect(wav.type).toBe('audio/wav');
    expect(testo(0)).toBe('RIFF');
    expect(testo(8)).toBe('WAVE');
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint32(40, true)).toBe(16000 * 2);
    expect(v.getInt16(44, true)).toBe(Math.floor(0.5 * 0x7fff));
  });
});
