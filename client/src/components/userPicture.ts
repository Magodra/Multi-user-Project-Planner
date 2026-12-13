/** Profile pictures: initials when there is none, and scaling a chosen image down. */

/** Width and height of a stored picture in px (shown at most 4rem wide, also on sharp screens). */
const PICTURE_SIZE = 160;

/** "Priya Nair" → "PN", "admin" → "A". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const ends = words.length > 1 ? [words[0]!, words[words.length - 1]!] : words;
  return ends.map((w) => [...w][0]!.toUpperCase()).join("");
}

export async function readImage(file: File): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("This file could not be read as an image. Use a JPEG, PNG or WebP file.");
  }
}

/** The middle square of an image file, scaled down, as a JPEG data URL. */
export async function pictureFromFile(file: File): Promise<string> {
  const image = await readImage(file);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = PICTURE_SIZE;
  const g = canvas.getContext("2d")!;
  // JPEG has no transparency.
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, PICTURE_SIZE, PICTURE_SIZE);
  g.imageSmoothingQuality = "high";
  const side = Math.min(image.width, image.height);
  g.drawImage(
    image,
    (image.width - side) / 2,
    (image.height - side) / 2,
    side,
    side,
    0,
    0,
    PICTURE_SIZE,
    PICTURE_SIZE,
  );
  image.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}
