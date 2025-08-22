import express from "express";
import multer from "multer";
import { v4 as uuidv4 } from "uuid";
import mime from "mime-types";
import supabase from "../config/supabase.js";
import { authMiddleware } from "../middleware/authMiddleware.js";

const router = express.Router();

// Multer config: keep file in memory
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: (parseInt(process.env.MAX_UPLOAD_MB || "50", 10)) * 1024 * 1024 },
});

// Helper: build storage path "userId/folderId/uuid.ext"
const buildPath = (userId, folderId, originalName) => {
    const ext = mime.extension(mime.lookup(originalName) || "") || originalName.split(".").pop() || "";
    const safeBase = originalName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const fileId = uuidv4();
    const fname = ext ? `${fileId}_${safeBase}` : `${fileId}_${safeBase}`;
    const folderPart = folderId ? folderId : "root";
    return { fileId, storagePath: `${userId}/${folderPart}/${fname}` };
};

// ---------------- UPLOAD ----------------
router.post("/upload", authMiddleware, upload.single("file"), async (req, res) => {
    try {
        const userId = req.user.id;
        const folderId = req.body.folderId || null;
        const file = req.file;

        if (!file) return res.status(400).json({ message: "No file uploaded" });

        const { storagePath } = buildPath(userId, folderId, file.originalname);

        // Upload to Supabase Storage
        const { error: uploadError } = await supabase.storage
            .from(process.env.SUPABASE_BUCKET)
            .upload(storagePath, file.buffer, {
                contentType: file.mimetype,
                cacheControl: "3600",
                upsert: false,
            });

        if (uploadError) return res.status(500).json({ message: uploadError.message });

        // Save metadata to DB
        const { data: inserted, error: dbErr } = await supabase
            .from("files")
            .insert([{
                name: file.originalname,
                path: storagePath,
                size: file.size,
                mime_type: file.mimetype,
                folder_id: folderId,
                owner_id: userId,
            }])
            .select()
            .single();

        if (dbErr) return res.status(500).json({ message: dbErr.message });

        res.json({ message: "File uploaded", file: inserted });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// ---------------- LIST FILES ----------------
router.get("/list", authMiddleware, async (req, res) => {
    try {
        const { folderId } = req.query;

        let query = supabase
            .from("files")
            .select("*")
            .eq("owner_id", req.user.id)
            .is("deleted_at", null); // only active files

        if (folderId && folderId !== "root") {
            query = query.eq("folder_id", folderId);
        } else {
            query = query.is("folder_id", null); // root-level files
        }

        const { data: files, error } = await query;
        if (error) throw error;

        // Attach signed URL
        const filesWithUrls = await Promise.all(
            files.map(async (f) => {
                const { data: signed } = await supabase.storage
                    .from(process.env.SUPABASE_BUCKET)
                    .createSignedUrl(f.path, 3600);

                return { ...f, download_url: signed?.signedUrl || null };
            })
        );

        res.json(filesWithUrls);
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

// ---------------- DOWNLOAD (FIXED) ----------------
router.get("/:id/download", authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const fileId = req.params.id;

        // Get file metadata
        const { data: file, error } = await supabase
            .from("files")
            .select("*")
            .eq("id", fileId)
            .eq("owner_id", userId)
            .single();

        if (error || !file) return res.status(404).json({ message: "File not found" });

        // Get the actual file data from Supabase Storage
        const { data: fileData, error: downloadError } = await supabase.storage
            .from(process.env.SUPABASE_BUCKET)
            .download(file.path);

        if (downloadError) return res.status(500).json({ message: downloadError.message });

        // Set proper headers for download
        res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
        res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
        res.setHeader('Content-Length', file.size);

        // Convert blob to buffer and send
        const buffer = Buffer.from(await fileData.arrayBuffer());
        res.send(buffer);

    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// ---------------- RENAME ----------------
router.patch("/:id", authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const fileId = req.params.id;
        const { newName } = req.body;
        if (!newName) return res.status(400).json({ message: "newName required" });

        const { data: file, error } = await supabase
            .from("files")
            .select("*")
            .eq("id", fileId)
            .eq("owner_id", userId)
            .single();

        if (error || !file) return res.status(404).json({ message: "File not found" });

        const parts = file.path.split("/");
        const oldFileName = parts[parts.length - 1];
        const ext = oldFileName.includes(".") ? `.${oldFileName.split(".").pop()}` : "";
        const safeNew = newName.replace(/[^a-zA-Z0-9._-]/g, "_");
        parts[parts.length - 1] = safeNew + ext;
        const newPath = parts.join("/");

        const { error: moveErr } = await supabase.storage
            .from(process.env.SUPABASE_BUCKET)
            .move(file.path, newPath);

        if (moveErr) return res.status(500).json({ message: moveErr.message });

        const { data: updated, error: updErr } = await supabase
            .from("files")
            .update({ name: safeNew + ext, path: newPath, updated_at: new Date().toISOString() })
            .eq("id", fileId)
            .select()
            .single();

        if (updErr) return res.status(500).json({ message: updErr.message });

        res.json({ message: "Renamed", file: updated });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// ---------------- SOFT DELETE (Move to Trash) ----------------
router.put("/:id", authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const fileId = req.params.id;

        const { data, error } = await supabase
            .from("files")
            .update({ deleted_at: new Date().toISOString() })
            .eq("id", fileId)
            .eq("owner_id", userId)
            .select()
            .single();

        if (error) return res.status(500).json({ message: error.message });
        if (!data) return res.status(404).json({ message: "File not found" });

        res.json({ message: "Moved to Trash" });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// ---------------- RESTORE ----------------
router.post("/:id/restore", authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const fileId = req.params.id;

        const { error } = await supabase
            .from("files")
            .update({ deleted_at: null })
            .eq("id", fileId)
            .eq("owner_id", userId);

        if (error) return res.status(500).json({ message: error.message });
        res.json({ message: "Restored" });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// ---------------- LIST TRASH ----------------
router.get("/trash", authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;

        const { data, error } = await supabase
            .from("files")
            .select("*")
            .eq("owner_id", userId)
            .not("deleted_at", "is", null)
            .order("deleted_at", { ascending: false });

        if (error) return res.status(500).json({ message: error.message });

        res.json(data);
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

// ---------------- PERMANENT DELETE ----------------
router.delete("/:id/permanent", authMiddleware, async (req, res) => {
    try {
        const userId = req.user.id;
        const fileId = req.params.id;

        // Get file info
        const { data: file, error: fetchErr } = await supabase
            .from("files")
            .select("*")
            .eq("id", fileId)
            .eq("owner_id", userId)
            .single();

        if (fetchErr || !file) return res.status(404).json({ message: "File not found" });

        // Delete from storage
        const { error: storageErr } = await supabase.storage
            .from(process.env.SUPABASE_BUCKET)
            .remove([file.path]);

        if (storageErr) return res.status(500).json({ message: storageErr.message });

        // Delete from DB
        const { error: dbErr } = await supabase
            .from("files")
            .delete()
            .eq("id", fileId)
            .eq("owner_id", userId);

        if (dbErr) return res.status(500).json({ message: dbErr.message });

        res.json({ message: "File permanently deleted" });
    } catch (e) {
        res.status(500).json({ message: e.message });
    }
});

export default router;