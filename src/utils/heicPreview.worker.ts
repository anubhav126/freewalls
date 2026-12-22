import libheif from 'libheif-js/wasm-bundle.js';

self.onmessage = async ({ data: file }: MessageEvent<File>) => {
  try {
    const images = new libheif.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
    const image = images.find(item => item.is_primary?.()) ?? images[0];
    const width = image.get_width();
    const height = image.get_height();
    if (width < 1 || height < 1 || width * height > 64_000_000) throw new Error('Invalid dimensions');

    const pixels = new ImageData(width, height);
    await new Promise<void>((resolve, reject) => {
      image.display(pixels, result => result ? resolve() : reject(new Error('HEIC decode failed')));
    });
    // Transfer rather than copy the large pixel buffer. WebKit may lack OffscreenCanvas.
    self.postMessage({ data: pixels.data, width, height }, { transfer: [pixels.data.buffer] });
  } catch {
    self.postMessage(null);
  }
};
