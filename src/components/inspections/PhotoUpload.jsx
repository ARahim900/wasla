import React, { useState, useRef } from 'react';
import { UploadFile } from '@/api/integrations';
import { compressImage, UndecodableImageError } from '@/lib/compressImage';
import { UploadCloud, X, Loader2, Camera } from 'lucide-react';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB Supabase bucket limit — checked AFTER compression
const MAX_SOURCE_SIZE = 40 * 1024 * 1024; // refuse to decode anything beyond this

// Common phone/desktop screenshot resolutions
const SCREENSHOT_DIMS = new Set([
  '1170x2532', '1179x2556', '1284x2778', '1290x2796',
  '1080x1920', '1080x2340', '1080x2400', '1440x3120',
  '390x844', '414x896', '375x812', '393x852',
  '1920x1080', '2560x1440', '2880x1800', '1440x900', '3024x1964',
]);

const looksLikeScreenshot = (file) =>
  new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const key = `${w}x${h}`;
      const keySwapped = `${h}x${w}`;
      const ratio = w / h;
      const suspicious =
        SCREENSHOT_DIMS.has(key) ||
        SCREENSHOT_DIMS.has(keySwapped) ||
        ratio > 2.4 ||
        ratio < 0.42 ||
        (w < 400 && h < 400);
      resolve(suspicious);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(false);
    };
    img.src = url;
  });

export default function PhotoUpload({ photos, onUpdate }) {
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef(null);
  const cameraInputRef = useRef(null);

  const handleFileUpload = async (files) => {
    if (!files || files.length === 0) return;

    setUploading(true);
    const uploadedPhotos = [];
    let failCount = 0;
    let skippedSize = 0;
    let skippedType = 0;
    let suspiciousCount = 0;
    let unsupportedCount = 0;

    // Filter into a queue first so the type counts are accurate before we
    // start uploading. Size is checked AFTER compression — a 25 MB phone photo
    // compresses to ~1 MB, so rejecting it up front threw away valid photos.
    // Then process in batches of 3 — sequential uploads on mobile take ~10s
    // for 5 photos and freeze the UI; concurrency 3 keeps peak memory bounded
    // but cuts wall time meaningfully.
    const queue = [];
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) { skippedType++; continue; }
      if (file.size > MAX_SOURCE_SIZE) { skippedSize++; continue; }
      queue.push(file);
    }

    const processOne = async (originalFile) => {
      if (await looksLikeScreenshot(originalFile)) suspiciousCount++;
      let compressed;
      try {
        compressed = await compressImage(originalFile);
      } catch (err) {
        if (err instanceof UndecodableImageError) return { unsupported: true };
        throw err;
      }
      if (compressed.size > MAX_FILE_SIZE) return { tooLarge: true };
      // Keep the storage path alongside the public URL so later deletion
      // doesn't depend on parsing it back out of the URL.
      const { file_url, file_path } = await UploadFile({ file: compressed, bucket: 'inspection-photos' });
      return { photo: { url: file_url, name: compressed.name, path: file_path } };
    };

    const CONCURRENCY = 3;
    for (let i = 0; i < queue.length; i += CONCURRENCY) {
      const batch = queue.slice(i, i + CONCURRENCY);
      const results = await Promise.allSettled(batch.map(processOne));
      results.forEach((r) => {
        if (r.status === 'fulfilled') {
          if (r.value.tooLarge) skippedSize++;
          else if (r.value.unsupported) unsupportedCount++;
          else uploadedPhotos.push(r.value.photo);
        } else {
          failCount++;
          console.error('Error uploading file:', r.reason);
        }
      });
    }

    if (uploadedPhotos.length > 0) {
      onUpdate([...photos, ...uploadedPhotos]);
    }
    if (skippedType > 0) {
      toast.error(`${skippedType} file${skippedType > 1 ? 's' : ''} skipped: only image files are allowed.`);
    }
    if (skippedSize > 0) {
      toast.error(`${skippedSize} file${skippedSize > 1 ? 's' : ''} skipped: still over 10 MB after compression.`);
    }
    if (unsupportedCount > 0) {
      toast.error(
        `${unsupportedCount} file${unsupportedCount > 1 ? 's' : ''} couldn't be processed. If these are iPhone photos (HEIC), set your camera to "Most Compatible" (JPEG) or convert them first.`
      );
    }
    if (failCount > 0) {
      toast.error(`Failed to upload ${failCount} photo${failCount > 1 ? 's' : ''}. Please try again.`);
    }
    if (suspiciousCount > 0) {
      toast.warning(
        suspiciousCount > 1
          ? `${suspiciousCount} images look like screenshots or graphics — make sure they are inspection photos.`
          : 'This image looks like a screenshot or graphic — make sure it is an inspection photo.'
      );
    }
    setUploading(false);
  };

  const handleFileChange = async (event) => {
    const input = event.target;
    const files = Array.from(input.files);
    // Without this, choosing the same photo again after a failed upload does nothing.
    input.value = "";
    await handleFileUpload(files);
  };

  const handleRemove = (index) => {
    const newPhotos = photos.filter((_, i) => i !== index);
    // Only drop it from the form here. The storage file is deleted after the
    // removal is actually persisted (InspectionForm reconciles on successful
    // save), so a failed/abandoned save can never leave the report pointing at
    // a file that's already gone.
    onUpdate(newPhotos);
  };

  const handleUploadFromDevice = () => {
    fileInputRef.current?.click();
  };

  const handleCameraCapture = () => {
    cameraInputRef.current?.click();
  };

  return (
    <div>
      <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2 mb-2">
        {photos.map((photo, index) => (
          <div key={index} className="relative group aspect-square">
            <img
              src={photo.url}
              alt={photo.name}
              loading="lazy"
              className="w-full h-full object-cover rounded-md"
            />
            <button
              type="button"
              onClick={() => handleRemove(index)}
              className="absolute -right-1 -top-1 z-10 flex h-11 w-11 items-start justify-end p-1.5"
              aria-label="Remove photo"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-destructive text-destructive-foreground ring-2 ring-card">
                <X className="w-4 h-4" />
              </span>
            </button>
            <div className="absolute inset-0 bg-black/40 opacity-0 [@media(hover:hover)]:group-hover:opacity-100 transition-opacity rounded-md" />
          </div>
        ))}

        {/* Add Photo Button with Dropdown */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="w-full aspect-square border-2 border-dashed border-muted-foreground/30 rounded-md flex flex-col items-center justify-center text-muted-foreground hover:bg-muted hover:border-primary hover:text-primary transition disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={uploading}
            >
              {uploading ? (
                <>
                  <Loader2 className="w-8 h-8 animate-spin" />
                  <span className="text-xs mt-1">Uploading...</span>
                </>
              ) : (
                <>
                  <UploadCloud className="w-8 h-8" />
                  <span className="text-xs mt-1">Add Photo</span>
                </>
              )}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuItem
              onClick={handleCameraCapture}
              className="cursor-pointer"
            >
              <Camera className="w-4 h-4 mr-2" />
              <span>Take Photo</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={handleUploadFromDevice}
              className="cursor-pointer"
            >
              <UploadCloud className="w-4 h-4 mr-2" />
              <span>Upload from Device</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* Hidden file inputs */}
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        className="hidden"
        multiple
        accept="image/*"
      />
      <input
        type="file"
        ref={cameraInputRef}
        onChange={handleFileChange}
        className="hidden"
        accept="image/*"
        capture="environment"
      />
    </div>
  );
}
