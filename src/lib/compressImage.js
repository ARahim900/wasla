const TARGET_SIZE = 500 * 1024; // step quality down only for photos still above this
const SKIP_SIZE = 50 * 1024; // already small enough to store as is
// Reports show photos about 5 cm wide, so 1280 px still prints sharply. Keep
// JPEG: browsers embed WebP uncompressed when saving a report as PDF.
const MAX_DIM = 1280;
const QUALITY_STEPS = [0.7, 0.6, 0.5];

const canvasToBlob = (canvas, quality) =>
  new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

// Thrown when the browser can't decode the source image (most often an iPhone
// HEIC/HEIF on a browser without HEIC support). Surfaced with a helpful message
// instead of uploading the raw file, which the bucket would reject anyway.
export class UndecodableImageError extends Error {}

export const compressImage = async (file, maxDim = MAX_DIM) => {
  if (file.size < SKIP_SIZE) return file;

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = async () => {
      URL.revokeObjectURL(img.src);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      // Fill white first: JPEG has no alpha channel, so a transparent PNG would
      // otherwise flatten onto black. White matches paper/report backgrounds.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      // Step the JPEG quality down until the result fits the target size, so
      // even huge originals end up small enough to store many photos per report.
      let best = null;
      for (const quality of QUALITY_STEPS) {
        const blob = await canvasToBlob(canvas, quality);
        if (!blob) break;
        if (!best || blob.size < best.size) best = blob;
        if (blob.size <= TARGET_SIZE) break;
      }

      if (!best) {
        resolve(file); // Encoding failed — fall back to original
        return;
      }
      const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
      const compressed = new File([best], name, { type: 'image/jpeg', lastModified: Date.now() });
      resolve(compressed.size < file.size ? compressed : file);
    };
    img.onerror = () => {
      URL.revokeObjectURL(img.src);
      reject(new UndecodableImageError(file.name));
    };
    img.src = URL.createObjectURL(file);
  });
};
