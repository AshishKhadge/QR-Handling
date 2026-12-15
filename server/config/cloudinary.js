import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { v4 as uuidv4 } from 'uuid';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const preferredUploadsDir = path.join(__dirname, '..', 'uploads');
const tmpUploadsDir = path.join(os.tmpdir(), 'tableflow-uploads');

let uploadsDir = preferredUploadsDir;
if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
  uploadsDir = tmpUploadsDir;
}
try {
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
} catch {
  uploadsDir = tmpUploadsDir;
  try {
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
  } catch {
    // Ignore if filesystem is completely locked down; base64/Cloudinary still works
  }
}

const isCloudinaryConfigured = () =>
  Boolean(
    process.env.CLOUDINARY_CLOUD_NAME &&
      process.env.CLOUDINARY_API_KEY &&
      process.env.CLOUDINARY_API_SECRET
  );

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
}

export const uploadImageBuffer = async (file, folder = 'tableflow') => {
  if (!file) return null;

  if (isCloudinaryConfigured()) {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder,
          resource_type: 'image',
        },
        (error, result) => {
          if (error) return reject(error);
          resolve({
            url: result.secure_url,
            publicId: result.public_id,
            provider: 'cloudinary',
          });
        }
      );
      stream.end(file.buffer);
    });
  }

  // On read-only/serverless environments without Cloudinary keys, inline safely as Data URI
  if (process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME) {
    const mime = file.mimetype || 'image/png';
    return {
      url: `data:${mime};base64,${file.buffer.toString('base64')}`,
      publicId: `inline_${uuidv4()}`,
      provider: 'inline',
    };
  }

  // Local fallback storage so uploads work out-of-the-box without external keys
  const ext = path.extname(file.originalname || '.png') || '.png';
  const safeName = `${folder.replace(/[^a-zA-Z0-9_-]/g, '_')}_${uuidv4()}${ext}`;
  const targetPath = path.join(uploadsDir, safeName);
  fs.writeFileSync(targetPath, file.buffer);

  return {
    url: `/uploads/${safeName}`,
    publicId: safeName,
    provider: 'local',
  };
};

export { cloudinary, isCloudinaryConfigured, uploadsDir };
