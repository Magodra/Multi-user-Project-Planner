/** Pictures in reports: an image file as a JPEG of limited size, which the PDF can hold as it is. */
import { MAX_REPORT_PICTURE } from "@planning/shared";
import { readImage } from "../../components/userPicture";

/** The longest side in px: about 150 per inch over the width of an A4 landscape page. */
const MAX_SIDE = 1600;

/** The image as a JPEG data URL, scaled down as far as needed. */
export async function reportPictureFrom(file: File): Promise<string> {
  const image = await readImage(file);
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d")!;
  let scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  for (;;) {
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    // JPEG has no transparency.
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.imageSmoothingQuality = "high";
    g.drawImage(image, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.9);
    if (url.length <= MAX_REPORT_PICTURE) {
      image.close();
      return url;
    }
    scale *= 0.8;
  }
}
