import { readFile, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import sharp from 'sharp';
import {
  backfillWallpaperPalettes,
  hasValidWallpaperPalette,
  type PaletteBackfillRecord,
} from '../src/utils/paletteExtraction.js';

interface ManifestEntry extends PaletteBackfillRecord { imagePath?: string }

async function readPaletteInput(base: string, entry: ManifestEntry): Promise<PaletteBackfillRecord> {
  if (!entry || typeof entry !== 'object') return {};
  if (hasValidWallpaperPalette(entry) || typeof entry.imagePath !== 'string' || !entry.imagePath.trim()) return entry;

  try {
    const file = await realpath(resolve(base, entry.imagePath));
    const fromBase = relative(base, file);
    if (!fromBase || fromBase === '..' || fromBase.startsWith('..' + sep) || isAbsolute(fromBase)) return entry;
    const fileInfo = await stat(file);
    if (!fileInfo.isFile() || fileInfo.size <= 0 || fileInfo.size > 25 * 1024 * 1024) return entry;
    const { data, info } = await sharp(file, { limitInputPixels: 40_000_000 })
      .rotate()
      .resize(64, 64, { fit: 'inside', withoutEnlargement: true })
      .toColourspace('srgb')
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return { ...entry, pixels: data, width: info.width, height: info.height };
  } catch {
    return entry;
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args[0] !== '--dry-run' || !args[1]?.trim()) {
    throw new Error('Usage: npx tsx tools/palette-backfill.ts --dry-run <local-manifest.json>');
  }
  const manifest = await realpath(args[1]);
  if ((await stat(manifest)).size > 4 * 1024 * 1024) throw new Error('The manifest is too large.');
  const entries: unknown = JSON.parse(await readFile(manifest, 'utf8'));
  if (!Array.isArray(entries) || entries.length > 500) throw new Error('Expected an array of up to 500 photo records.');

  const records: PaletteBackfillRecord[] = [];
  const seen = new Set<string>();
  for (const entry of entries as ManifestEntry[]) {
    const id = typeof entry?.id === 'string' ? entry.id.trim() : '';
    if (!id || seen.has(id)) {
      records.push({});
      continue;
    }
    seen.add(id);
    records.push(await readPaletteInput(dirname(manifest), { ...entry, id }));
  }
  process.stdout.write(JSON.stringify(backfillWallpaperPalettes(records), null, 2) + '\n');
}

void main().catch((cause: unknown) => {
  console.error(cause instanceof Error ? cause.message : 'Could not read the backfill manifest.');
  process.exitCode = 1;
});
