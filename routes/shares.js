import express from "express";
import supabase from "../config/supabase.js";

const router = express.Router();

// 🌐 Access shared content via public link
router.get("/public/:shareToken", async (req, res) => {
    try {
        const { shareToken } = req.params;

        // Check if it's a file share
        const { data: fileShare, error: fileError } = await supabase
            .from("file_shares")
            .select(`
                *,
                files!inner(id, name, size, mime_type, path, updated_at),
                shared_by_user:shared_by(email, name)
            `)
            .eq("share_token", shareToken)
            .or("expires_at.is.null,expires_at.gt.now()")
            .single();

        if (!fileError && fileShare) {
            // Generate signed URL for file access
            const { data: signedUrl, error: urlError } = await supabase.storage
                .from(process.env.SUPABASE_BUCKET)
                .createSignedUrl(fileShare.files.path, 3600); // 1 hour

            if (urlError) {
                return res.status(500).json({ message: "Error generating download link" });
            }

            return res.json({
                type: "file",
                permission: fileShare.permission,
                shared_by: fileShare.shared_by_user,
                file: {
                    ...fileShare.files,
                    download_url: signedUrl.signedUrl
                }
            });
        }

        // Check if it's a folder share
        const { data: folderShare, error: folderError } = await supabase
            .from("folder_shares")
            .select(`
                *,
                folders!inner(id, name, updated_at),
                shared_by_user:shared_by(email, name)
            `)
            .eq("share_token", shareToken)
            .or("expires_at.is.null,expires_at.gt.now()")
            .single();

        if (!folderError && folderShare) {
            // Get folder contents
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
                shared_by: folderShare.shared_by_user,
                folder: folderShare.folders,
                contents: {
                    files: files || [],
                    folders: subfolders || []
                }
            });
        }

        res.status(404).json({ message: "Share link not found or expired" });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

export default router;
