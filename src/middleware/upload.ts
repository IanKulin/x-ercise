import multer from "multer";
import path from "path";
import fs from "fs";
import crypto from "crypto";
import { httpError } from "../errors.ts";
import { getImagesDir } from "../paths.ts";
import { isValidImageSlug } from "../validation.ts";

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const ALLOWED_MIME_TYPES = [
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
];

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const dir = getImagesDir();
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    // Use temporary filename - will be renamed after upload
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `temp-${Date.now()}-${crypto.randomUUID()}${ext}`);
  },
});

const fileFilter = (
  req: Express.Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
) => {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      httpError(
        400,
        "Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed.",
      ),
    );
  }
};

export const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter,
});

// Multer instance for JSON imports
const jsonFileFilter = (
  req: Express.Request,
  file: Express.Multer.File,
  cb: multer.FileFilterCallback,
) => {
  if (
    file.mimetype === "application/json" ||
    file.originalname.endsWith(".json")
  ) {
    cb(null, true);
  } else {
    cb(httpError(400, "Only JSON files are allowed"));
  }
};

export const jsonUpload = multer({
  storage,
  limits: { fileSize: 1024 * 1024 }, // 1MB for JSON files
  fileFilter: jsonFileFilter,
});

/**
 * Deletes an exercise image file if it exists
 */
export function deleteExerciseImage(imageSlug: string): void {
  if (!isValidImageSlug(imageSlug)) {
    return;
  }

  const extensions = [".jpg", ".jpeg", ".png", ".webp", ".gif"];

  for (const ext of extensions) {
    const filePath = path.join(getImagesDir(), `${imageSlug}${ext}`);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
}
