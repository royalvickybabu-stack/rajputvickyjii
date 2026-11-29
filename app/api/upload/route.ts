
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { put } from "@vercel/blob";
import { NextResponse } from "next/server";
import { isAdminAuthenticated } from "@/lib/admin-auth";

const accountId = process.env.R2_ACCOUNT_ID;
const accessKeyId = process.env.R2_ACCESS_KEY_ID;
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
const bucketName = process.env.R2_BUCKET_NAME;
const publicUrl = process.env.R2_PUBLIC_URL;

const r2 =
  accountId && accessKeyId && secretAccessKey
    ? new S3Client({
        region: "auto",
        endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
        credentials: { accessKeyId, secretAccessKey },
      })
    : null;

export async function POST(request: Request) {
  if (!(await isAdminAuthenticated())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const formData = await request.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Image file nahi mili." },
        { status: 400 }
      );
    }

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
      "image/gif",
    ];

    if (!allowedTypes.includes(file.type)) {
      return NextResponse.json(
        { error: "Sirf JPG, PNG, WEBP ya GIF image upload kar sakte hain." },
        { status: 400 }
      );
    }

    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: "Image ka size 5 MB se zyada nahi hona chahiye." },
        { status: 400 }
      );
    }

    const extensions: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/gif": "gif",
    };

    const fileName = `uploads/${crypto.randomUUID()}.${extensions[file.type]}`;

    // Try Cloudflare R2 first
    if (r2 && bucketName && publicUrl) {
      try {
        await r2.send(
          new PutObjectCommand({
            Bucket: bucketName,
            Key: fileName,
            Body: new Uint8Array(await file.arrayBuffer()),
            ContentType: file.type,
            CacheControl: "public, max-age=31536000, immutable",
          })
        );

        const url = `${publicUrl.replace(/\/$/, "")}/${fileName}`;
        console.log("R2 upload successful:", url);

        return NextResponse.json({ success: true, url, storage: "r2" });
      } catch (r2Error) {
        console.error("R2 upload failed; trying Vercel Blob:", r2Error);
      }
    }

    // Fallback to Vercel Blob
    const token = process.env.BLOB_READ_WRITE_TOKEN;

    if (!token) {
      return NextResponse.json(
        { error: "R2 upload unavailable and BLOB_READ_WRITE_TOKEN is missing." },
        { status: 500 }
      );
    }

    const blob = await put(fileName, file, {
      access: "public",
      token,
    });

    console.log("Vercel Blob upload successful:", blob.url);

    return NextResponse.json({
      success: true,
      url: blob.url,
      storage: "vercel-blob",
    });
  } catch (error) {
    console.error("Image upload error:", error);

    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Unknown upload error",
      },
      { status: 500 }
    );
  }
}
