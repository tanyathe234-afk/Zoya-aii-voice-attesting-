export class AudioStreamer {
  private audioCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private stream: MediaStream | null = null;
  private nextStartTime = 0;
  private audioQueue: AudioBuffer[] = [];
  private isProcessingQueue = false;

  constructor(private sampleRate: number = 16000, private outputSampleRate: number = 24000) {}

  async start(onAudio: (base64: string) => void) {
    this.audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({
      sampleRate: this.sampleRate,
    });
    
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.source = this.audioCtx.createMediaStreamSource(this.stream);
    
    // We use a buffer size of 4096 for stable capture
    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
    
    this.processor.onaudioprocess = (e) => {
      const inputData = e.inputBuffer.getChannelData(0);
      const pcm16 = this.floatTo16BitPCM(inputData);
      const base64 = this.arrayBufferToBase64(pcm16);
      onAudio(base64);
    };

    this.source.connect(this.processor);
    this.processor.connect(this.audioCtx.destination);
  }

  stop() {
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.source) {
      this.source.disconnect();
      this.source = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach(t => t.stop());
      this.stream = null;
    }
    if (this.audioCtx) {
      this.audioCtx.close();
      this.audioCtx = null;
    }
    this.nextStartTime = 0;
    this.audioQueue = [];
  }

  // Play a chunk of audio
  async playChunk(base64: string) {
    if (!this.audioCtx) {
      this.audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: this.outputSampleRate,
      });
    }

    const arrayBuffer = this.base64ToArrayBuffer(base64);
    const pcmData = new Int16Array(arrayBuffer);
    const floatData = new Float32Array(pcmData.length);
    
    for (let i = 0; i < pcmData.length; i++) {
        floatData[i] = pcmData[i] / 32768.0;
    }

    const audioBuffer = this.audioCtx.createBuffer(1, floatData.length, this.outputSampleRate);
    audioBuffer.getChannelData(0).set(floatData);

    this.audioQueue.push(audioBuffer);
    this.processQueue();
  }

  private processQueue() {
    if (this.isProcessingQueue || !this.audioCtx) return;
    this.isProcessingQueue = true;

    const playNext = () => {
      if (this.audioQueue.length === 0) {
        this.isProcessingQueue = false;
        return;
      }

      const buffer = this.audioQueue.shift()!;
      const source = this.audioCtx!.createBufferSource();
      source.buffer = buffer;
      source.connect(this.audioCtx!.destination);

      const now = this.audioCtx!.currentTime;
      if (this.nextStartTime < now) {
        this.nextStartTime = now + 0.05; // Small buffer for network jitter
      }

      source.start(this.nextStartTime);
      this.nextStartTime += buffer.duration;
      
      // Schedule next check
      const delay = (this.nextStartTime - now) * 1000;
      setTimeout(playNext, delay > 50 ? delay - 50 : 0);
    };

    playNext();
  }

  interrupt() {
    this.audioQueue = [];
    this.nextStartTime = 0;
    // Note: Actually stopping currently playing nodes would require tracking them
  }

  private floatTo16BitPCM(input: Float32Array): ArrayBuffer {
    const output = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      output[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    return output.buffer;
  }

  private arrayBufferToBase64(buffer: ArrayBuffer): string {
    let binary = '';
    const bytes = new Uint8Array(buffer);
    const len = bytes.byteLength;
    for (let i = 0; i < len; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return window.btoa(binary);
  }

  private base64ToArrayBuffer(base64: string): ArrayBuffer {
    const binary = window.atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }
}
