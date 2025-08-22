// routes/public.js
import express from "express";
import supabase from "../config/supabase.js";

const router = express.Router();

// GET /public/:shareToken
router.get("/:shareToken", async (req, res) => {
    const { shareToken } = req.params;

    try {
        // 1️⃣ Try file share first
        const { data: fileShare, error: fileErr } = await supabase
            .from("file_shares")
            .select("file_id, permission, expires_at, files(path, mime_type, name)")
            .eq("share_token", shareToken)
            .or("expires_at.is.null,expires_at.gt.now()")
            .single();

        if (fileShare && !fileErr) {
            // Generate signed URL for file
            const { data: signedUrlData, error: urlError } = supabase.storage
                .from(process.env.SUPABASE_BUCKET)
                .createSignedUrl(fileShare.files.path, 3600); // 1 hour

            if (urlError) return res.status(500).send("Error generating download link");

            // Redirect browser to signed URL (will directly open/download)
            return res.redirect(signedUrlData.signedUrl);
        }

        // 2️⃣ Try folder share
        const { data: folderShare, error: folderErr } = await supabase
            .from("folder_shares")
            .select("folder_id, permission, expires_at, folders(id, name)")
            .eq("share_token", shareToken)
            .or("expires_at.is.null,expires_at.gt.now()")
            .single();

        if (folderShare && !folderErr) {
            // Fetch folder contents
            const { data: files } = await supabase
                .from("files")
                .select("id, name, size, mime_type, updated_at")
                .eq("folder_id", folderShare.folders.id)
                .is("deleted_at", null);

            const { data: subfolders } = await supabase
                .from("folders")
                .select("id, name, updated_at")
                .eq("parent_id", folderShare.folders.id)
                .is("deleted_at", null);

            return res.json({
                type: "folder",
                permission: folderShare.permission,
                folder: folderShare.folders,
                contents: {
                    files: files || [],
                    folders: subfolders || []
                }
            });
        }

        // Not found
        return res.status(404).send("Share link not found or expired");

    } catch (err) {
        console.error(err);
        return res.status(500).send("Server error");
    }
});

export default router;
