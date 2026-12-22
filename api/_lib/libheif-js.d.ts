declare module 'libheif-js/wasm-bundle.js' {
  export interface LibheifDisplayData {
    data: Uint8ClampedArray;
    width: number;
    height: number;
  }

  export interface LibheifImage {
    is_primary?(): boolean;
    get_width(): number;
    get_height(): number;
    display(
      imageData: { data: Uint8ClampedArray; width: number; height: number },
      callback: (displayData: LibheifDisplayData | null) => void,
    ): void;
    free?: () => void;
  }

  export class HeifDecoder {
    decode(data: Uint8Array): LibheifImage[];
  }

  const libheif: {
    HeifDecoder: typeof HeifDecoder;
  };
  export default libheif;
}
